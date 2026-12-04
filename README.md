[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/xlsylove-beep/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/xlsylove-beep/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar

An entry for the [make.fun bounty "Build the best token launch radar"](https://make.fun/bounty/token-radar-01).

Pre-token protocols ranked by implied value, from a DefiLlama snapshot (2026-11-14).

## What it is

- `main.ts` — Node 22, standard library only, no network, deterministic. Reads `input/snapshot.json`, writes `board.json`, `data.js`, `dashboard/` and `dossier.json`.
- `lib/model.ts` — radar-2 model. Implied value = TVL x 0.25 x growth x maturity x breadth x category.
  - Growth is asymmetric: upside x 0.6, downside x 0.85.
  - Maturity is banded: under 90 days 0.55, under 180 days 0.70, under 365 days 0.82, under 730 days 0.92, older 1.00, unknown age 0.82.
  - Breadth: +4% per extra chain, capped at +24%.
  - Category: lending 1.10, DEX / yield 1.08, perpetual 1.05, staking 1.03, bridge 0.95, other 1.00.
  - No protocol name is special-cased.
- `dashboard/` — static, offline page. Board, detail view with model breakdown and farm plan, filtered view, live-token view.
- `screenshots/` — board, detail, filtered views at 1440 x 900.

## Run it

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Run it twice: the two outputs must be byte-identical.

## Board

200 rows: the full 40-protocol watchlist (TVL at least $50M, no token on record) plus 160 pre-token protocols below that floor, ranked by implied value.
