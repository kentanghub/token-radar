# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/kentanghub/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/kentanghub/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

The Pre-Token Ledger: a radar for protocols that record no token, ranked by what a token would be
worth and how likely one is. Every protocol in the sealed snapshot is accounted for in a lane, the
value model is measured from the snapshot's own traded tokens and validated three ways, and the
dashboard recomputes every row in the browser from the same model file the builder ran.

## Run it

```sh
node main.ts --input ../input/snapshot.json
```

Node 22.18 or later, no dependencies beyond the vendored board library. It writes `board.json`,
`data.js`, `dashboard/`, `screenshots/` and `dossier.json` into `MAKEFUN_OUTPUT_DIR` (or `/output`),
and refuses to write if the shared model cannot reproduce every row it is about to publish.

## What is in here

- `main.ts` — reads the snapshot, builds the board, checks it against the gate and the shared model.
- `lib/ledger.ts` — lanes, calibration, odds, ridge terms, validation, farm plans, accounting.
- `dashboard/` — the static page: `index.html`, `app.js`, `app.css`, `model.js` (shared with
  `main.ts`), and `MODEL.md`, which states every method and assumption the page relies on.
- `screenshots/` — board, detail, filtered and traded views.

Read `dashboard/MODEL.md` for the model, the lanes, the three validation tests, the conformal band
and the farm economics.
