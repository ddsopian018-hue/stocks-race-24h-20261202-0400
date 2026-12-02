// Dip-ladder xStocks racer — stocks-race-24h-20261202-0400
//
// Strategy: stay long the drift, buy the dips in small slices, stop out on a
// trailing stop. One-minute xStock bars are mostly noise around a slow drift
// (dev window: all four assets end up; house momentum -3.6% and ema-cross
// -6.5% on the same window, buy-and-hold +0.20% with only 4 trades). Frequent
// signals bleed the ~30-35 bps round-trip cost, so this bot trades rarely and
// in small slices: it buys 6% of equity whenever an asset sits >= 30 bps below
// its 120-bar high, up to 50% of equity per asset, and sells the whole position
// when the price falls 1.50% from its peak since the position opened, with a
// 30-bar cooldown after each sale so it never churns. A regime gate blocks
// new buys while an asset's 240-bar return is worse than -3% (never catch a
// falling knife in a one-way slide). Late in the window, if the trade count is
// still short of the 20-trade guardrail, the dip threshold and cooldown loosen
// so the bot still trades instead of sitting out the race.
//
// Everything is deterministic: no clock, no network, no environment, no
// randomness. All thresholds are integer basis points computed from bar closes.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

// --- tuned constants (basis points unless noted) ---
const LOOKBACK = 120; // bars for the rolling high that defines a "dip"
const GATE_LOOKBACK = 240; // bars for the regime-gate return
const DIP_BPS = 30n; // buy when close is this far below the rolling high
const SLICE_BPS = 600n; // each buy spends 6% of equity
const MAX_WEIGHT_BPS = 5000n; // harness cap: 50% of equity per position
const TRAIL_BPS = 150n; // sell the position 1.50% below its peak
const GATE_BPS = 300n; // block new buys when the 240-bar return is < -3%
const COOLDOWN_BARS = 30; // bars to wait after selling before rebuying
const BUY_SLIPPAGE_BPS = 200; // do not chase a gap-up on entry
const SELL_SLIPPAGE_BPS = 1000; // a stop must execute even in a fast fall
const MIN_NOTIONAL = 1_000_000n; // 1 USDC, the harness minimum per buy

// Late-window fallback: keep the guardrail (>= 20 trades) in reach even on a
// calm race window where 30 bp dips are rare.
const LATE_BAR = 720; // halfway through the 1,440-bar window
const LATE_TRADES = 12; // loosen if fewer trades than this by then
const LATE_DIP_BPS = 20n;
const LATE_COOLDOWN_BARS = 15;
const VERY_LATE_BAR = 1080; // three quarters through the window
const VERY_LATE_TRADES = 18;
const VERY_LATE_DIP_BPS = 15n;

interface AssetState {
  closes: bigint[];
  peak: bigint;
  lastSellSeq: number;
}

const assets = new Map<string, AssetState>();
let tradeCount = 0;

function assetState(symbol: string): AssetState {
  let s = assets.get(symbol);
  if (s === undefined) {
    s = { closes: [], peak: 0n, lastSellSeq: -1000000 };
    assets.set(symbol, s);
  }
  return s;
}

/** (a - b) / b in basis points, integer-truncated, b > 0. */
function bpsDown(from: bigint, to: bigint): bigint {
  if (from <= 0n) return 0n;
  return ((from - to) * 10000n) / from;
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    if (state.warmingUp) return [];
    const orders: OrderInput[] = [];

    // Fold this batch's bars into per-asset close history. The trailing peak
    // is NOT updated here: it tracks the max close since the position opened
    // (see the per-symbol loop below). A peak carried from before the bot
    // could trade would stop it out on a dip it never bought into.
    for (const bar of batch.bars) {
      const s = assetState(bar.symbol);
      s.closes.push(BigInt(bar.c));
    }

    // Effective thresholds: loosen late if the trade count is short.
    let dipBps = DIP_BPS;
    let cooldown = COOLDOWN_BARS;
    if (state.seq >= VERY_LATE_BAR && tradeCount < VERY_LATE_TRADES) {
      dipBps = VERY_LATE_DIP_BPS;
      cooldown = LATE_COOLDOWN_BARS;
    } else if (state.seq >= LATE_BAR && tradeCount < LATE_TRADES) {
      dipBps = LATE_DIP_BPS;
      cooldown = LATE_COOLDOWN_BARS;
    }

    // Track cash across the buys of this reply: the harness rejects buys past
    // the cash held when deciding, and a sell's proceeds never fund a buy of
    // the same reply, so each buy below spends from what is actually left.
    let cashLeft = state.cash;

    for (const symbol of state.symbols.keys()) {
      const s = assets.get(symbol);
      if (s === undefined || s.closes.length < LOOKBACK) continue;
      const close = s.closes[s.closes.length - 1]!;
      const held = state.positions.get(symbol);
      const qty = held === undefined ? 0n : held.qty;

      // Trailing peak: the max close while this position is held; reset to the
      // current close while flat, so a fresh position trails from its entry.
      if (qty > 0n) {
        if (close > s.peak) s.peak = close;
      } else {
        s.peak = close;
      }

      // Trailing stop: the whole position goes 1.50% below its peak.
      if (qty > 0n && bpsDown(s.peak, close) >= TRAIL_BPS) {
        orders.push({ side: 'sell', symbol, qty, max_slippage_bps: SELL_SLIPPAGE_BPS });
        s.lastSellSeq = state.seq;
        s.peak = close;
        continue;
      }

      // Regime gate: no new buys into a tape down > 3% over 240 bars.
      if (s.closes.length >= GATE_LOOKBACK) {
        const old = s.closes[s.closes.length - GATE_LOOKBACK]!;
        if (old > 0n && ((close - old) * 10000n) / old < -GATE_BPS) continue;
      }

      // Dip-buy a slice, up to the 50% weight cap, after the cooldown.
      if (state.seq - s.lastSellSeq < cooldown) continue;
      const window = s.closes.slice(-LOOKBACK);
      let high = window[0]!;
      for (const c of window) if (c > high) high = c;
      if (bpsDown(high, close) < dipBps) continue;
      const heldValue = state.value(symbol, qty);
      const room = (MAX_WEIGHT_BPS * state.equity) / 10000n - heldValue;
      if (room <= 0n) continue;
      let spend = (SLICE_BPS * state.equity) / 10000n;
      if (spend > room) spend = room;
      if (spend > cashLeft) spend = cashLeft;
      if (spend < MIN_NOTIONAL) continue;
      cashLeft -= spend;
      orders.push({ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: BUY_SLIPPAGE_BPS });
    }

    tradeCount += orders.length;
    return orders;
  },
});
