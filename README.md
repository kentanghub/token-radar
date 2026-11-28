# Pre-Token Ledger

A token radar for the make.fun `token-radar-01` bounty. It reads the sealed snapshot of 758 DeFi
protocols and ranks the 198 that record no token by what a token would plausibly be worth, with a
costed farm plan for each.

## What the model does

1. **Base multiple per category, measured not assumed.** 128 protocols in the snapshot already
   trade, so market cap per dollar of TVL is read off them. The spread is wide — median ≈ 0.21×,
   25th percentile 0.04×, 90th 2.97× — so each category keeps its own median, shrunk toward the
   whole market by ten pseudo-samples, and carries its p25–p75 as the row's range.
2. **Adjustment terms fitted by ridge, λ chosen by 5-fold cross-validation.** Size, age without a
   token, weekly growth and chain count correct the base. If the terms do not beat the base by more
   than 2% out of fold, they are dropped and the model says so.
3. **A holdout, reported honestly.** The dashboard prints the out-of-fold error, the gain over the
   base model, and how often the published range held.

## Run

```bash
node main.ts --input ../input/snapshot.json        # writes board.json, data.js, dashboard/, dossier.json
```

Node 22.18+ (runs TypeScript directly through type stripping). No dependencies beyond the vendored
board library.

## The board

`board.json` holds 198 rows: all 40 watchlist protocols plus every other rankable protocol below
the floor. Each row carries its implied value, its range, the multiple applied and its basis, and a
3–12 step farm plan with a cost and a duration per step.

Protocols that record no token but are a derivative of one that trades — wrapped, staked, restaked
or bridged assets, an exchange's own custodial product, versioned pools — are excluded, because the
watchlist rule that names them is this board's floor, not its ceiling.

## Dashboard

`dashboard/` is a static page: no network, no framework. It reads `../data.js`, renders the board
with search, category, chain and watchlist filters, sorts by any column, and opens a detail drawer
per protocol with the value waterfall and the farm plan.

Query parameters make a view reproducible: `?slug=<slug>`, `?category=RWA`, `?watch=1`, `?q=<text>`.
