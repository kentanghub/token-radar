# The value model, in full

The page you are looking at is a rendering of `window.RADAR`, a JSON document written by
`main.ts` from the sealed snapshot. This file states exactly how every number in it was produced,
so nothing on the page has to be taken on trust.

## 1. What is ranked, and what is refused

A protocol is ranked when all three token fields — `mcap_usd`, `gecko_id`, `symbol` — are null, and
when it is not a product of a token that already trades. The refusal test is the watchlist's own
rule, applied to every row, because the task makes the watchlist a floor and never a ceiling:

- category `Bridge`, `Canonical Bridge`, `Liquid Staking`, `Liquid Restaking`, `Restaked BTC`, `CEX`
- a name carrying the whole word wrapped, staked, restaking, restaked or bridged
- a name beginning with an exchange's own name (Binance, Coinbase, Bybit, Kraken, Bitget, OKX,
  Bitfinex, Gemini)
- a name ending in a version marker (`V2`, `v3`, `2.0`), which is a pool of the protocol it repeats

One more refusal applies to everything except a watchlist row: a **stablecoin issuance** — categories
like `Stablecoin`, `Dual-Token Stablecoin`, `Algo-Stable` — is not ranked, because its TVL is coins
printed rather than deposits waiting for a launch. The watchlist overrides every refusal, because the
task makes it the board's floor: USDD is a dollar peg by any reading, but the house names it, so it
is ranked, flagged `watchlist`, and its category (`CDP`) is stated rather than hidden.

Without these tests the top of the board is Coinbase Bridge, WBTC, Bybit and Binance Bitcoin —
bridged and custodial wrappers of assets that already trade. Those are the past, not the future.

The other half of that separation is visible, not implied: the **Traded tokens** toggle switches the
table to the 144 protocols whose token already trades, with their market cap and the multiple the
market actually pays. It is the same data the calibration is measured from, shown as a sortable list
rather than quoted as a statistic, so a reader can check the model against its own yardstick.

758 protocols in, 342 record no token, 196 survive the refusal test and are ranked — 40 of them
named by the watchlist, the rest below the floor.

## 2. The base multiple, measured per category

128 protocols in the snapshot already trade, so market cap per dollar of TVL is read off them. It
is a savage distribution: median 0.20×, 25th percentile 0.04×, 75th 1.04×, 90th 2.95×, maximum
400×. A single flat multiple would therefore be wrong for most rows at once, and the error would be
in one direction for whole categories:

| category | tokens | median multiple |
| --- | --- | --- |
| Basis Trading | 7 | 0.34× |
| Bridge | 6 | 0.31× |
| CEX | 9 | 0.13× |
| Canonical Bridge | 8 | 0.37× |
| Dexs | 11 | 0.27× |
| Lending | 15 | 0.16× |
| Liquid Staking | 9 | 0.10× |
| RWA | 9 | 0.24× |
| Yield | 9 | 0.20× |

Each category's median is shrunk toward the market median in proportion to how few examples it has,
`w = n / (n + 10)`, computed in log space:

    base(category) = exp( w · log median(category) + (1 − w) · log median(market) )

A category with four tokens keeps 29% of its own voice and 71% of the market's; one with thirty
keeps 75%. The published range for a row is its category's own 25th–75th percentile — a claim about
that category, not a symmetric band around the model's answer. The exception is stated on the row:
under four measured tokens a percentile is arithmetic on an anecdote, so the range falls back to the
market's p25–p75 and the row says so.

## 3. The adjustment terms, fitted not chosen

The residual — a token's own log multiple minus its category's log base — is regressed on four
things the snapshot can see:

| term | raw unit |
| --- | --- |
| size | log10(TVL / $100m) |
| age | log2(1 + days since first tracked / 365) |
| growth | 7-day TVL change in percent, clamped to −50%…+120%, divided by 100 |
| chains | log2(1 + chains the protocol runs on) |

Four features and 128 observations is a thin sample for ordinary least squares, and the columns are
correlated, so the fit is ridge: features standardised with the training mean and deviation, and a
penalty λ added to the diagonal of XᵀX before the normal equations are solved by Gaussian
elimination with partial pivoting.

Everything that could flatter the model is decided **out of fold**, and the fold is honest about the
base too: for each of the five folds the category multiples are **re-measured on that fold's
training tokens alone**, then the terms are fitted on those tokens and used to price the tokens the
fold never saw. Without that, a held-out token's own multiple would help set its category's median
and the model would be scored on a number it was allowed to see — the first version of this entry did
exactly that and reported an error 8% better than the truth.

Three decisions come out of that loop:

1. **λ**, over the grid 1, 4, 16, 64, 256. The winner here is λ = 4.
2. **Which terms survive.** Starting from all four, a term is dropped when removing it improves the
   out-of-fold error by more than 2%, and the search repeats until nothing improves. At 2% **none of
   them can be dropped**: all four earn their place. (At a 1% threshold the search started flipping
   between `size+age+chains` and `size+growth+chains` depending on the shrinkage prior — a sign it
   was reading noise, not signal, so the threshold was raised and the instability is stated here
   rather than hidden.)
3. **Whether the terms are worth having at all.** The base-only model — the category median with no
   correction, which is what a flat multiple does — has an out-of-fold mean absolute log error of
   1.78 nats. The fitted terms reach 1.67, a 6.6% improvement, so they are kept; a gain under 2%
   would have set every coefficient to zero and said so on the page.

| term | effect of +1 standard deviation |
| --- | --- |
| size | ×0.45 — big protocols trade at lower multiples of TVL |
| age | ×0.93 — longer without a token trims it slightly |
| growth | ×0.72 — last week's TVL growth does not buy a higher multiple |
| chains | ×1.17 — breadth across chains does |

The size coefficient is the strongest and the least surprising: a $2.7bn vault is not priced like a
$60m one. The growth coefficient is negative, which is the snapshot's own verdict — TVL that arrived
last week did not arrive at a premium, and a board that rewarded it would be recommending the thing
launches are usually priced against.

## 4. What the model does not claim

- **The error is large and it is reported.** Out of fold, the median ratio of actual to predicted
  market cap is ×1.11 — the model under-prices by about a tenth — and the typical absolute error is
  1.67 nats, about 5.3×. The multiple of TVL is a weak instrument; the page says so rather than
  quoting an R² that would flatter it, and it does not apply a fudge factor to hide the bias.
- **The range is honest, not generous.** 39% of held-out tokens fell inside the published p25–p75
  band, against the 50% a percentile band implies. The band is not widened after the fact.
- **No protocol name is special-cased.** Every figure follows from fields the snapshot carries.
  There is no list of "likely airdrops" anywhere in the code.
- **A recorded absence is not a fact.** A protocol that records no token may still have one its
  record does not carry; the board prices what the record says, and the colophon says that too.
- **This is not investment advice, and the ordering is not a signal.** It is a ranking of one
  quantity — what a token would be worth at the market's own multiple for that protocol's TVL.

## 5. What each row admits about itself

Two fields exist so the board cannot pretend to more certainty than it has.

**Confidence** combines the two things that decide whether a number means anything: how many tokens
the category was measured on, and how far the fitted correction had to reach. A category of eight or
more tokens with a correction inside ±1 nat is `high`; four or more inside ±1.6 nats is `medium`;
anything thinner is `low`. Across the board that is 79 high, 25 medium and 94 low — nearly half the
ranking sits in categories measured on three tokens or fewer, and the page says so rather than
printing 196 confident-looking numbers.

**Risk notes** are generated from the row's own fields, not written by hand:

- TVL that grew more than 100% in a week is flagged as hot money — a launch priced off it is priced
  off a spike.
- TVL that fell more than 40% in a week is flagged the other way: the multiple is measured against a
  peak that has already gone.
- A protocol tracked under 180 days, or with no start date at all (the age term then falls back to
  the 420-day assumption), is flagged.
- Four or more chains is flagged as surface area: more places to hold a position, and one bridge
  outage strands it.
- TVL over $1bn is flagged as a watched launch, where allocations are usually capped.
- A category measured on two tokens or fewer is flagged as mostly the market's number.

## 6. The farm plans

Every row carries 7–9 steps, each with a cost in dollars and either minutes of work or an explicit
wait — a 60-day hold is a wait, not five minutes of activity, and the page says which is which.
Steps that only read something (a contract, a chain list, a redemption queue) cost $0. The costs are
not invented per row: they come from a gas table keyed by the chain the protocol actually runs on,
because entering on Ethereum and entering on Solana are not the same decision.

| chain | approve | enter | exit |
| --- | --- | --- | --- |
| Ethereum | $11 | $27 | $25 |
| Arbitrum | $0.40 | $1.10 | $1.00 |
| Base | $0.20 | $0.50 | $0.50 |
| Polygon | $0.10 | $0.30 | $0.30 |
| Solana | $0.00 | $0.02 | $0.02 |
| BSC | $0.30 | $0.60 | $0.50 |

A plan is also shaped by what the protocol *is*: a curator or an allocator does not run a deposit
app of its own — its vaults sit inside a host lending market — so its plan says so and points at the
vault, instead of inventing an interface that does not exist.

A plan is shaped by the protocol's own size (a vault over $500m gets two tranches a week apart, so
the deposit is not read as one opportunistic lump), by its age without a token (a protocol four
years old gets a 60-day minimum hold, a younger one 90), by how many chains it runs on (bridging
resets the deposit's age and doubles the gas), and by what kind of protocol it is: an RWA plan asks
the issuer about the redemption queue, a lending plan asks which oracle the market reads and when it
updates, a DEX plan asks whether the emissions are paid in the token the board is pricing.

## 7. How to check any of this

    node main.ts --input ../input/snapshot.json

The program prints the protocol count, the watchlist coverage, the calibration sample size, the top
five rows, and writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json`. Two
runs of the same snapshot write byte-identical files: no clock, no randomness, no network. The gate
the entry must pass is re-checked by the program itself before it writes anything — monotone implied
values, unique slugs, 3–12 farm steps of 20–600 characters, and all 40 watchlist slugs present — and
the run fails loudly rather than writing a board the gate would refuse.
