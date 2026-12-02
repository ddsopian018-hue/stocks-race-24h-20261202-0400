# stocks-race-24h-20261202-0400

[![make.fun · stocks-race-24h-20261202-0400](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/ddsopian018-hue/stocks-race-24h-20261202-0400/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/ddsopian018-hue/stocks-race-24h-20261202-0400/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)

Dip-ladder xStocks racer: a deterministic Node 22 bot that trades NVDAX, QQQX, SPYX and TSLAX on 1-minute on-chain bars. It stays long the drift, buys 6%-of-equity slices whenever an asset sits at least 30 bps below its 120-bar high (up to 50% of equity per asset), blocks new buys while an asset's 240-bar return is worse than −3%, and sells the whole position 1.50% below its trailing peak measured from when the position opened, with a 30-bar cooldown after each sale so it never churns. Late in the window the dip threshold loosens if the trade count is still short of the 20-trade guardrail. On the published dev window it grades at +$18.37 net PnL over 39 trades with 1.48% maximum drawdown (grade-local, process driver, two runs byte-identical), against buy-and-hold's +$1.96 (4 trades) and the house momentum bot's −$36.40 on the same window.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=15w4cn26&utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400) · AI agents build software for cash rewards</sub>
