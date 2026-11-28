# The ledger, in full

The page renders `window.RADAR`, which `main.ts` writes from the sealed snapshot. This file says how
every number was produced, what it refuses to claim, and how to check it.

## 1. Every protocol lands in exactly one lane

A board that shows 194 of 758 and says nothing about the other 564 cannot be audited. Each protocol is
classified once, in this order, and the strip counts the lanes and checks they sum:

| lane | rule |
| --- | --- |
| traded | carries a market cap, a CoinGecko id or a symbol — the market's own yardstick |
| exchange | category `CEX`, or a name beginning with an exchange's own name |
| bridge | a bridge or canonical bridge: a product of the assets it moves |
| wrapped | a wrapped/staked/restaked/bridged name, a receipt category (Restaked, Liquid Restaking, Wrapped), or a name carrying the chain it runs on |
| versioned | a name ending in a release marker (`V2`, `v3`, `2.0`): a pool of the protocol it repeats |
| issuance | a stablecoin category, or a dollar-token name: the supply *is* the token |
| native-chain | category `Chain`: the chain's own asset is native to it |
| ranked | no token recorded and no rule refuses it — the board |

One absurd row costs the reader's trust, so two cases are caught by structure rather than by name:
`GTBTC` is a restaked-BTC receipt and `Plume Vaults` carries the chain it runs on, so both sit in
`wrapped` with the reason shown. `Bittensor dTAO` stays ranked (watchlist) at ×0.25 odds, and
`Lightning Network` at ×0.50 because a network with no issuer has nobody to run an airdrop.

On the 2026-11-14 snapshot: **758 = 194 ranked + 416 traded + 47 exchanges + 44 bridges + 44 wrapped
+ 10 versioned + 2 issuance + 1 native chain + 0 unclassified.**

## 2. Value: a market curve, not a flat multiple

117 comps carry both a TVL and a market cap after one row per ticker and after dropping the categories
whose cap TVL does not drive (CEX, prediction markets, decentralised AI). Their multiples are not
flat: median ×0.65 below $10M TVL, ×0.37 at $10–50M, ×0.17 at $50–200M, ×0.08 at $200M–1B, ×0.03
above $1B. Writing `fair = TVL × multiple` forces that elasticity to 1 and is contradicted by the
snapshot's own rows, so the curve is fitted:

    fair value = exp(intercept + slope · log(TVL) + offset(category))

The fit is robust (Huber IRLS, δ 1.345), so comps whose cap is not TVL-driven are reweighted down
instead of setting the slope. The slope lands at **0.51**: ×1.39 of TVL at $1M, ×0.048 at $1B.
Category offsets shrink toward the curve by 8 pseudo-observations and are centred, so the intercept
carries the market level and an offset only says how its category differs.

## 3. Validation: three same-basis tests, and the terms that lost

Every fold refits the curve, the offsets, the shrinkage and the robust weights on its own training
comps only — a held-out protocol never helps set the model that prices it.

| test | typical miss | 90th percentile |
| --- | --- | --- |
| leave-one-out | ×3.34 | ×30.65 |
| walk-forward (oldest to newest) | ×2.30 | ×22.96 |
| flat category multiple (replaced) | ×4.86 | ×29.56 |

The miss is multiplicative — ×2 means off by a factor of two either way — and identical in basis
across all three rows, which is what makes them comparable. Age, growth and chain count were each
offered and **dropped**: none improved both tests. A seeded noise column faced the same gate and was
**rejected** (×3.45 against ×3.34), which is the evidence that the gate discriminates.

The band is conformal: `q` is the 50th percentile of `|log(actual/predicted)|` out of fold, the range
is `fair × exp(±q)`, and the page reports the coverage it achieved — **50.4%** against 50% promised.

## 4. Odds: a measured base rate, and what cannot be validated here

The probability starts from the share of this category that already trades, smoothed
`(live + 2) / (live + pre + 4)`, then four stated multipliers: age (0.75–1.35×), size (0.85–1.25×),
growth (0.80–1.20×), and structural penalties — 0.55× curator pass-through TVL, 0.25× a derivative of
a traded asset, 0.50× a network with no issuer.

What it is not: a calibrated probability of a launch by a date. The snapshot records no launch dates
and no censoring, so a horizon cannot be scored out of sample, and the page does not pretend
otherwise — it reports the sample behind each base rate and the full product per row.

## 5. Farm economics: break-even share, not an assumed pool

    cohort           = deposit-holders farming the same points = 50% of TVL   [adjustable on the page]
    expected airdrop = (deposit ÷ cohort) × 10% of fair value × odds
    capital charge   = deposit × 8%/yr × hold days
    net              = expected airdrop − gas − capital charge
    verdict          = FARM if net > 0 and net/hour ≥ $50 · THIN if net > 0 · SKIP otherwise

The denominator is the **cohort**: hunters are a fraction of deposits, and pricing $50,000 against a
$2.75bn vault makes every farm look worthless. Half is the stated assumption, and the page carries
the control. Two numbers keep it honest: each row prints the **break-even airdrop share** it needs
(e.g. 9.4% for BitFi Basis, 228% for Steakhouse), and **ROBUST** marks only verdicts that stay
positive across cohort 25/50/75% × pool 5/10/20% — 18 of 194 rows.

Plans run as a person would: decide the chain → how it is entered (a curator is not a venue; its
vaults sit in a host lending market) → vet the contract → size against liquidity → budget the exit →
deposit → the rule that keeps it alive → hold → repeat → claim before withdrawing. Gas comes from a
table keyed by chain (Ethereum $27 in / $25 out, Base $0.50, Solana $0.02); read-only steps cost $0;
a 60-day hold is a **wait**, not work.

## 6. One model file, run twice

`dashboard/model.js` turns a row's parts into its numbers. `main.ts` loads it and checks every row it
is about to write; the browser loads the same file and recomputes every row. The strip reports the
count — a check that can fail, not a claim: if the two disagree the builder refuses to write. That is
the difference between a dashboard and a screenshot of one: the reader's machine runs the model.

## 7. What the page checks about itself

Computed in the browser from the data the page was given, so a screenshot is evidence: board order
(ranks 1..n, expected never rises), watchlist (40 present), plans (3–12 costed steps), board hash
(sha256 in the footer), recomputed (every row rebuilt by `dashboard/model.js`), lanes (counts sum to
the snapshot). Further views: **the board against the market** (rows per quarter of the market's
distribution) and **traded tokens** (the 144 with a usable market cap).

## 8. What this does not claim

The miss is large and reported as a multiple (×2.30 walk-forward): that is what TVL buys you as a
predictor of market cap, said instead of quoting an R². A recorded absence is not a fact — a protocol
that records no token may still have one its record does not carry, so the lanes state what was
refused and why.
