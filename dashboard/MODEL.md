# The ledger, in full

The page renders `window.RADAR`, which `main.ts` writes from the sealed snapshot. This file says how
every number was produced, what the board refuses to claim, and how to check it.

## 1. Every protocol lands in exactly one lane

A board that shows 210 of 758 and says nothing about the other 548 cannot be audited. Each protocol
is classified once, in this order, and the strip counts the lanes and checks they sum:

| lane | rule |
| --- | --- |
| traded | carries a market cap, a CoinGecko id or a symbol — the market's own yardstick |
| exchange | category `CEX` or a name beginning with an exchange's own name |
| bridge | a bridge or canonical bridge: a product of the assets it moves |
| wrapped | a name carrying wrapped / staked / restaked / bridged, or ending in a ticker |
| versioned | a name ending in a release marker (`V2`, `v3`, `2.0`): a pool of the protocol it repeats |
| issuance | a stablecoin category, or a dollar-token name: the supply *is* the token |
| native-chain | category `Chain`: the chain's own asset is native to it |
| ranked | no token recorded and no rule refuses it — the board |

A watchlist protocol is always `ranked`, since the task makes the watchlist the floor. The override
is visible, not silent: the row keeps its lane and carries an odds penalty. `Bittensor dTAO` ends in
a ticker, so it is ranked at ×0.25 odds with the reason shown; `USDD` is a dollar token in `CDP`, so
×0.10 — a stablecoin's supply is not a farm position.

On the 2026-11-14 snapshot: **758 = 210 ranked + 416 traded + 47 exchanges + 44 bridges + 26
wrapped + 11 versioned + 2 issuance + 2 native chains + 0 unclassified.**

## 2. Fair value: the market's own multiple, measured per category

128 protocols trade with both a TVL and a market cap, so the multiple is read off them, not assumed.
The distribution is savage — median 0.20×, p25 0.04×, p90 2.95×, max 400× — and category moves it by
an order of magnitude:

| category | tokens | median |
| --- | --- | --- |
| Basis Trading | 7 | 0.34× |
| Canonical Bridge | 8 | 0.37× |
| Dexs | 11 | 0.27× |
| Lending | 15 | 0.16× |
| Liquid Staking | 9 | 0.10× |

Each median is shrunk toward the market by ten pseudo-samples,
`base = exp(w · log median(category) + (1 − w) · log median(market))`, `w = n / (n + 10)`: a category
of four tokens keeps 29% of its own voice, one of thirty keeps 75%.

`fair value = TVL × base × exp(fitted adjustment)`, where the adjustment is a ridge fit on four
things the snapshot can see: log TVL, age without a token, weekly growth and chain count.

## 3. Launch odds: the half the board used to leave out

A fair value times a probability is what a farm buys. The probability starts from a **measured base
rate** — the share of this category that already trades — smoothed `(live + 2) / (live + pre + 4)`, so
a two-member category cannot claim certainty. Four stated multipliers follow:

| lever | range | why |
| --- | --- | --- |
| age | 0.75×–1.35× | a protocol four years without a token is more likely to be preparing one than one listed last month |
| size | 0.85×–1.25× | bigger protocols have more reason and more resources to launch |
| growth | 0.80×–1.20× | a protocol whose TVL is being used is more likely to be preparing a launch than one that has been parked |
| lane | 0.05×–0.55× | a curator's TVL is depositor money it manages, not its own; a derivative of a live asset, a bridge, an exchange or an issuance is unlikely to launch a second token |

Growth moves the **odds**, never the fair value: out of fold it did not predict the multiple, so a
value multiplier would be pretending — but it does say whether a protocol is used or parked, which is
a fact about a launch, not a price. Bounded to ±20% so one noisy week cannot decide a rank.

The board's rank key is `expected = fair value × odds`, and both halves are columns, so a row that
tops the board on a big fair value and thin odds shows both.

## 4. Validation: three tests, and the terms lost

The terms are chosen by 5-fold cross validation, each fold re-measuring the category multiples on its
own training protocols — the first version let a held-out token help set its own median and reported
an error 8% better than the truth.

The chosen settings are then judged two more ways: **leave-one-out** (128 refits) and
**walk-forward** (train on the oldest protocols, price the newer ones, four folds). A term is kept
only if it improves **both** over the category-median baseline.

| test | error (nats) | as a multiple |
| --- | --- | --- |
| category median alone (baseline) | 1.63 | ×5.1 |
| 5-fold with the fitted terms | 1.67 | ×5.3 |
| leave-one-out | 1.66 | ×5.3 |
| walk-forward | 1.63 | ×5.1 |

The terms **lost** both tests, so they were dropped and the board uses the measured category median
alone. That is the honest reading: TVL explains the *level* of a token, not its spread — an entry that
quietly kept four terms which do not generalise would be worth less than one that says so.

The published range is **conformal**, not a hope: `q` is the 50th percentile of `|log(actual /
predicted)|` out of fold, the band is `expected × exp(±q)`, and the page reports the coverage it
actually achieved (**50.8%** here, against the 50% the band promises).

## 5. Farm economics: what the plan is worth, and whether it is worth doing

Each plan is priced for a reference deposit; the verdict is arithmetic:

    cohort           = deposit-holders farming the same points = 50% of TVL   [adjustable on the page]
    expected airdrop = (deposit ÷ cohort) × 10% of fair value × odds
    capital charge   = deposit × 8%/yr × hold days
    net              = expected airdrop − gas − capital charge
    verdict          = FARM if net > 0 and net/hour ≥ $50 · THIN if net > 0 · SKIP otherwise

The denominator is the **cohort**, not TVL: airdrop hunters are a fraction of deposits, and pricing
your share against a whole $2.75bn vault makes every position look worthless. Half is the stated
assumption and the page carries the control, so a reader who disagrees moves it and watches the
verdicts change. At $50,000 with half the TVL farming, 92 of 210 rows clear the bar. Every assumption
— deposit, cohort, the tenth of fair value, the eight percent charge — is printed on the row and in
the drawer, and the drawer states the deposit at which a verdict turns positive, so "SKIP" does not
read as "never".

Plans run in the order a person would do them: decide the chain → how it is entered (a curator is not
a venue; its vaults sit in a host lending market) → vet the contract or transfer restrictions → size
against the protocol's own liquidity → budget the exit → deposit → the rule that keeps it alive →
hold → repeat → claim before withdrawing. Costs come from a gas table keyed by chain (Ethereum $27 in
/ $25 out, Base $0.50, Solana $0.02); read-only steps cost $0; a 60-day hold is a **wait**, not work.

## 6. One model file, run twice

`dashboard/model.js` holds the arithmetic that turns a row's parts into its numbers: fair value ×
odds, and the economics behind every verdict. `main.ts` loads it and checks every row it is about to
write; the browser loads the same file and recomputes every row. The strip reports the count —
**210/210 recomputed** — a check that can fail rather than a claim: if the two ever disagree, the
builder refuses to write and the page says so. That is the difference between a dashboard and a
screenshot of one: the reader's machine runs the model.

## 7. What the page checks about itself

The strip is computed in the browser from the data the page was given, so a screenshot is evidence:
board order (ranks 1..n, expected never rises), watchlist (40 present), plans (3–12 costed steps),
board hash (sha256, in the footer), recomputed (every row rebuilt by `dashboard/model.js`), lanes
(counts sum to the snapshot's total).

Two further views keep it auditable: **The board against the market** counts rows in each quarter of
the market's distribution; **Traded tokens (144)** lists the calibration's own tokens.

## 8. What this does not claim

The error is large and reported as a multiple (×5): that is what TVL buys you as a predictor of
market cap, said instead of quoting an R². A recorded absence is not a fact — a protocol that records
no token may still have one its record does not carry, so the lanes state what was refused and why.
The verdict is arithmetic on a stated deposit and cohort, printed with both. No name is special-cased.
