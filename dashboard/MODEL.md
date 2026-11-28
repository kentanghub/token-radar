# The ledger, in full

The page you are looking at renders `window.RADAR`, a JSON document `main.ts` writes from the sealed
snapshot. This file states how every number on it was produced, what it refuses to claim, and how a
reader can check it without trusting the page.

## 1. Every protocol lands in exactly one lane

A board that shows 210 of 758 protocols and stays quiet about the other 548 is a board nobody can
audit. Each protocol is classified once, in this order, and the header strip counts the lanes and
checks that they sum to the snapshot:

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

A watchlist protocol is always `ranked`, because the task makes the watchlist the floor of the board.
That override is visible rather than silent: the row keeps the lane its filters wanted and carries a
launch-odds penalty for it. `Bittensor dTAO` is on the watchlist and ends in a ticker, so it is
ranked with its odds multiplied by 0.25 and the reason shown. `USDD` is a dollar token in `CDP`, so
it is ranked with its odds multiplied by 0.10 — a stablecoin's supply is not a farm position.

On the 2026-11-14 snapshot: **758 = 210 ranked + 416 traded + 47 exchanges + 44 bridges + 26
wrapped + 11 versioned + 2 issuance + 2 native chains + 0 unclassified.**

## 2. Fair value: the market's own multiple, measured per category

128 protocols in the snapshot trade with both a TVL and a market cap, so the multiple is read off
them rather than assumed. The distribution is savage — median 0.20×, 25th percentile 0.04×, 90th
2.95×, maximum 400× — and category moves it by an order of magnitude:

| category | tokens | median |
| --- | --- | --- |
| Basis Trading | 7 | 0.34× |
| Canonical Bridge | 8 | 0.37× |
| Dexs | 11 | 0.27× |
| Lending | 15 | 0.16× |
| Liquid Staking | 9 | 0.10× |

Each category's median is shrunk toward the market by ten pseudo-samples,
`base = exp(w · log median(category) + (1 − w) · log median(market))` with `w = n / (n + 10)`, so a
category of four tokens keeps 29% of its own voice and one of thirty keeps 75%.

`fair value = TVL × base × exp(fitted adjustment)`, where the adjustment is a ridge fit on four
things the snapshot can see: log TVL, age without a token, weekly growth and chain count.

## 3. Launch odds: the half the board used to leave out

A fair value times a probability is what a farm is actually buying. The probability starts from a
**measured base rate** — of the protocols in this category in the snapshot, what share already trade
— smoothed as `(live + 2) / (live + pre + 4)` so a category with two members cannot claim certainty.
Three stated multipliers follow:

| lever | range | why |
| --- | --- | --- |
| age | 0.75×–1.35× | a protocol four years without a token is more likely to be preparing one than one listed last month |
| size | 0.85×–1.25× | bigger protocols have more reason and more resources to launch |
| growth | 0.80×–1.20× | a protocol whose TVL is being used is more likely to be preparing a launch than one that has been parked |
| lane | 0.05×–0.55× | a curator's TVL is depositor money it manages, not its own; a derivative of a live asset, a bridge, an exchange or an issuance is unlikely to launch a second token |

Growth moves the **odds**, never the fair value. Out of fold it did not predict the multiple, so
giving it a multiplier on value would be pretending; but it does say whether a protocol is being used
or has been parked, and that is a fact about a launch rather than about a price. It is bounded to
±20% so one noisy week cannot decide a rank.

The board's rank key is `expected = fair value × odds`, and both halves are columns, so a row that
tops the board on a big fair value and thin odds shows both.

## 4. Validation: three tests, and the terms lost

The correction terms are chosen by 5-fold cross validation, with each fold re-measuring the category
multiples on its own training protocols — the first version of this entry let a held-out token help
set its own category median and reported an error 8% better than the truth.

The chosen settings are then judged two more ways: **leave-one-out** (128 refits) and
**walk-forward** (train on the oldest protocols, price the newer ones, four folds). A term is kept
only if it improves **both** over the category-median baseline.

| test | error (nats) | as a multiple |
| --- | --- | --- |
| category median alone (baseline) | 1.63 | ×5.1 |
| 5-fold with the fitted terms | 1.67 | ×5.3 |
| leave-one-out | 1.66 | ×5.3 |
| walk-forward | 1.63 | ×5.1 |

The terms **lost**, in both tests, so they were dropped and the board uses the measured category
median alone. That is the honest reading of this snapshot: TVL explains the *level* of a token, not
its spread — and an entry that quietly kept four terms which do not generalise would be worth less
than one that says so.

The published range is **conformal**, not a hope: `q` is the 50th percentile of `|log(actual /
predicted)|` out of fold, the band is `expected × exp(±q)`, and the page reports the coverage it
actually achieved (**50.8%** here, against the 50% the band promises).

## 5. Farm economics: what the plan is worth, and whether it is worth doing

Each plan is priced for a reference deposit, and the verdict is arithmetic rather than opinion:

    expected airdrop = (deposit ÷ TVL) × 10% of fair value × odds   [deposit is adjustable on the page]
    capital charge   = deposit × 8%/yr × hold days
    net              = expected airdrop − gas − capital charge
    verdict          = FARM if net > 0 and net/hour ≥ $50 · THIN if net > 0 · SKIP otherwise

The three assumptions — a $50,000 reference deposit, a tenth of fair value assumed to reach depositors
pro-rata, an eight percent annual charge on locked capital — are printed on the row and in the
drawer, because they decide the verdict. At $50,000 most large vaults still come out **SKIP**: a fifty
thousand dollar position in a $2.75bn vault is 0.002% of it, and the pro-rata airdrop does not cover
the capital charge. The drawer also states the deposit at which the verdict turns **positive**, so
"SKIP at $50,000" does not read as "never".

Plans run in the order a person would do them: decide the chain → how this protocol is entered (a
curator is not a venue; its vaults sit in a host lending market) → vet the contract or the transfer
restrictions → size the position against the protocol's own liquidity → budget the exit → deposit →
the operational rule that keeps it alive → hold → repeat → claim before withdrawing. Costs come from
a gas table keyed by the chain the protocol runs on (Ethereum $27 in / $25 out, Base $0.50, Solana
$0.02), steps that only read something cost $0, and a 60-day hold is a **wait**, not five minutes of
work.

## 6. One model file, run twice

`dashboard/model.js` holds the arithmetic that turns a row's parts into its numbers: fair value ×
odds, and the farm economics behind every verdict. `main.ts` loads that file and checks every row it
is about to write; the browser loads the same file and recomputes every row again. The integrity
strip reports the count — **210/210 recomputed** — and it is a check that can fail rather than a
claim: if the page and the builder ever disagree, the builder refuses to write and the page says so.

That is the difference between a dashboard and a screenshot of one: the reader's own machine is
running the model.

## 7. What the page checks about itself

The integrity strip is computed in the browser from the data the page was given, so a screenshot is
evidence rather than a claim:

- board order (ranks 1..n, expected value never rises), watchlist (all 40 present), plans (3–12
  costed steps each), board hash (sha256 of the board, printed in the footer), recomputed (every row
  rebuilt by `dashboard/model.js`), and lanes (the counts sum to the snapshot's total).

Two further views keep it auditable: **The board against the market** counts the rows in each
quarter of the market's own distribution, and **Traded tokens (144)** lists the tokens the
calibration is measured from, with their real market caps and multiples.

## 8. What this does not claim

The error is large and reported as a multiple (×5): that is what TVL buys you as a predictor of
market cap, and the page says so instead of quoting an R². A recorded absence is not a fact — a
protocol that records no token may still have one its record does not carry, so the lanes state what
was refused and why. The verdict is not advice: it is the arithmetic of one deposit size and one
allocation assumption, printed with both. No protocol name is special-cased.
