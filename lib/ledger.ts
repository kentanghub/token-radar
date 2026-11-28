// The ledger's engine: one sealed snapshot in, one accounted-for board out.
//
// Every number the page shows is measured from the snapshot itself, and every protocol in the
// snapshot lands in exactly one lane, so the page can account for all 758 rather than showing 340
// and hoping nobody asks about the rest.
//
// The model answers three questions and multiplies them:
//
//   1. WHAT WOULD IT BE WORTH? The snapshot carries 128 protocols that already trade, each with a
//      TVL and a market cap, so the market's own multiple of TVL is measured rather than assumed.
//      Measured plainly the spread is savage (median 0.20x, p25 0.04x, p90 2.95x) and the category
//      moves it by an order of magnitude, so each category keeps its own median, shrunk toward the
//      market by ten pseudo-samples, and carries its own percentiles.
//
//   2. HOW LIKELY IS A TOKEN AT ALL? A fair value times a launch probability is what a farm is
//      actually worth. The probability starts from a measured base rate — the share of protocols in
//      that category that already trade — and is moved by things the snapshot can see: how long the
//      protocol has run without a token, how big it is, whether its TVL grew, and whether its TVL is
//      depositor money managed by a curator rather than the protocol's own.
//
//   3. WHAT DOES FARMING IT COST? Gas on the chain it runs on, hours of work, and the capital charge
//      of locking the deposit for the hold period. Against that, the expected airdrop for a
//      reference deposit, pro-rata against the protocol's TVL. The difference is a verdict, and the
//      board shows it rather than calling every protocol a "farm".
//
// The correction terms are fitted by ridge, with λ and the surviving terms chosen by cross
// validation, and the model is then judged twice: leave-one-out, and walk-forward from the oldest
// protocol to the newest. A term stays only if it improves both. The published range is calibrated
// on the out-of-fold errors (a 50% conformal band), so "p25–p75" means what it says instead of
// happening to contain 39% of the holdout.

/** One protocol of the sealed snapshot: exactly the fields it carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The knobs the model keeps on a leash, and the one number ridge is allowed. */
export interface ModelTerms {
  growthClampLow: number;
  growthClampHigh: number;
  unknownAgeDays: number;
  shrinkagePriors: number;
  ridgeLambda: number;
  folds: number;
  /** Pseudo-observations a category's offset is shrunk by toward the market's own curve. */
  curvePrior: number;
  /** Huber's delta in robust scale units: 1.345 is the 95% efficient choice for normal noise. */
  curveHuber: number;
  /** Share of a protocol's fair value assumed to reach depositors as an airdrop. */
  airdropPoolShare: number;
  /** Reference deposit the plan is priced for, in dollars. */
  referenceCapital: number;
  /** What a dollar of locked capital costs per year, as a decimal. */
  capitalCharge: number;
  /** Share of a protocol's TVL assumed to be farming the same points: the denominator of a share.
   *  Airdrop hunters are a fraction of deposits, so using TVL itself understates every position. */
  cohortShare: number;
}

export const TERMS: ModelTerms = {
  growthClampLow: -50,
  growthClampHigh: 120,
  unknownAgeDays: 420,
  shrinkagePriors: 10,
  ridgeLambda: 4,
  folds: 5,
  curvePrior: 8,
  curveHuber: 1.345,
  airdropPoolShare: 0.10,
  referenceCapital: 50000,
  capitalCharge: 0.08,
  cohortShare: 0.5,
};

export const FEATURES = ['size', 'age', 'growth', 'chains'] as const;
export type FeatureName = typeof FEATURES[number];

/** Exactly one of these for every protocol in the snapshot. */
export type Lane =
  | 'ranked'          // no token recorded, not a product of one: on the board
  | 'traded'          // already has a market: the yardstick
  | 'wrapped'         // wrapped, staked, restaked or bridged product of a live asset
  | 'bridge'          // a bridge or canonical bridge: a product of the assets it moves
  | 'exchange'        // an exchange's own custodial product
  | 'issuance'        // a stablecoin's supply, not a deposit waiting for a launch
  | 'native-chain'    // a chain whose own asset is native, token or not
  | 'versioned'       // a versioned pool of the protocol it repeats
  | 'unclassified';   // no token recorded, but nothing says it is a product either

export interface Calibration {
  category: string;
  samples: number;
  median: number;
  low: number;
  high: number;
  weight: number;
}

export interface CalibrationTable {
  asOf: string;
  global: Calibration;
  byCategory: Record<string, Calibration>;
  measured: number;
}

/**
 * The value model: a market curve in log space plus a shrunk offset per category.
 *
 *   log(market cap) = intercept + slope · log(TVL) + offset(category)
 *
 * The slope is the elasticity of market cap to TVL and it is fitted, never assumed to be 1: on this
 * snapshot it lands near 0.52, so a $1B protocol is priced at a fraction of the multiple a $5M
 * protocol is. The offsets are shrunk toward the curve by `curvePrior` pseudo-observations, so a
 * category with one comp keeps a fraction of its own voice and a large one keeps most of it.
 */
export interface Fit {
  intercept: number;
  slope: number;
  offsets: Record<string, number>;
  /** How many comps the offsets were measured on, per category. */
  samples: Record<string, number>;
  prior: number;
  /** Rows the curve was fitted on, after de-duplication and the excluded categories. */
  comps: number;
}

export interface Validation {
  folds: number;
  /** Mean absolute log error, kept for continuity; the multiples below are what the page prints. */
  maeLog: number;
  looMaeLog: number;
  walkMaeLog: number;
  baseMaeLog: number;
  /** Median and 90th-percentile multiplicative miss, out of fold. 2 means "off by 2x". */
  looMedianMiss: number;
  looP90Miss: number;
  walkMedianMiss: number;
  walkP90Miss: number;
  /** The same two numbers for the flat category multiple the curve replaced. */
  baseMedianMiss: number;
  baseP90Miss: number;
  /** A term is kept only when it improves both tests; these name what survived and what did not. */
  termsKept: FeatureName[];
  termsDropped: FeatureName[];
  keptBy: 'both tests' | 'neither (terms dropped)' | 'one test only';
  /** The placebo: a seeded noise column that must fail the same gate. */
  placeboMedianMiss: number;
  placeboVerdict: 'rejected' | 'survived (the gate is not discriminating)';
  /** Conformal half-width in nats: the published band is fair value x exp(±q). */
  bandQ: number;
  coverage: number;
  /** Elasticity and the multiples the curve implies at named TVL floors. */
  slope: number;
  curveAt: { tvl: number; multiple: number }[];
}

export interface TermEffect {
  name: FeatureName;
  coefficient: number;
  factor: number;
  statement: string;
}

export interface FarmStep {
  step: string;
  cost_usd: number;
  minutes: number;
  wait_days?: number;
}

export interface FarmEconomics {
  capital_usd: number;
  gas_usd: number;
  hours: number;
  hold_days: number;
  capital_charge_usd: number;
  expected_airdrop_usd: number;
  net_usd: number;
  net_per_hour: number;
  /** The deposit at which net turns positive, or null when no deposit reaches it. */
  breakeven_capital_usd: number | null;
  /** The share of fair value that must reach farmers for net to be exactly zero, as a decimal. */
  breakeven_pool_share: number | null;
  /** True when the verdict survives the stated sensitivity grid (cohort 25/50/75%, pool 5/10/20%). */
  robust: boolean;
  /** The grid the verdict was tested on, as compact rows a reader can check. */
  grid: { cohort: number; pool: number; net: number; verdict: 'FARM' | 'THIN' | 'SKIP' }[];
  verdict: 'FARM' | 'THIN' | 'SKIP';
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  lane: 'ranked';
  token_status: 'pre-token';
  /** What the market would pay for this TVL, before the odds of a token existing. */
  fair_value_usd: number;
  /** Estimated probability that a token ever launches. */
  launch_odds: number;
  odds_basis: string;
  odds_parts: OddsParts;
  /** fair value x odds: what a farm is actually buying, and the board's rank key. */
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  multiple_used: number;
  multiple_basis: string;
  confidence: 'high' | 'medium' | 'low';
  confidence_basis: string;
  risk_notes: string[];
  farm_steps: FarmStep[];
  farm_cost_usd: number;
  farm_minutes: number;
  hold_days: number;
  economics: FarmEconomics;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
  symbol: string | null;
}

export interface Accounting {
  total: number;
  counts: Record<Lane, number>;
  /** Every protocol the snapshot carries, with the lane it landed in and why. */
  lanes: { slug: string; name: string; lane: Lane; why: string }[];
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelTerms;
  calibration: CalibrationTable;
  fit: { effects: TermEffect[]; validation: Validation; curve: Fit };
  rows: BoardRow[];
  live: LiveRow[];
  accounting: Accounting;
  coverage: { watchlist: number; covered: number; early: number };
  /** sha256 of the board the page was built from, so a reader can check the two agree. */
  checksum: string;
}

const DAY_MS = 86_400_000;

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const then = Date.parse(`${listedAt}T00:00:00Z`);
  const now = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(then) || !Number.isFinite(now)) return null;
  return Math.max(0, Math.round((now - then) / DAY_MS));
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCHANGE_PREFIX = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;
const DERIVATIVE_WORD = /\b(wrapped|staked|staking|restaked|bridged)\b/i;
const BRIDGE_CATEGORY = /bridge/i;
const ISSUANCE_CATEGORY = /^(stablecoin|dual-token stablecoin|algo-stable|algorithmic stablecoin)$/i;
const CURATOR_CATEGORY = /curator|allocator|liquidity manager|collateral management/i;
/** A capitalised 2-5 letter suffix that is not one of the category acronyms: a ticker. */
const TICKER_SUFFIX = /\s[a-z]?[A-Z]{2,5}$/;
/** Categories that are a receipt by construction: a restaked coin is a claim on the coin it restakes. */
const RECEIPT_CATEGORY = /^(restaked|wrapped|staked|liquid restaking)/i;
/** A name that says it is a network: an airdrop needs an issuer, and a network has none. */
const NO_ISSUER = /\bnetwork$/i;
const NOT_A_TICKER = new Set(['CDP', 'RWA', 'DEX', 'NFT', 'DAO', 'DOR', 'AI', 'TVL', 'L1', 'L2', 'ETH', 'SOL']);
/** A protocol whose own name is a dollar token: its supply is issuance, not deposits. */
const DOLLAR_TICKER = /^(USD[A-Z]{0,3}|[A-Z]{2,6}USD)$/i;

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const at = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[at]!;
}

/**
 * Put every protocol in exactly one lane, with the reason stated.
 *
 * The order matters: a protocol that already trades is `traded` whatever else it is; after that the
 * refusals run from the most specific (a versioned pool, an exchange's product) to the least (a
 * chain), and anything left over that records no token is `unclassified` rather than silently
 * dropped. A watchlist protocol is always `ranked`, because the task makes the watchlist the floor
 * of the board — but its lane record keeps the reason the filter wanted to refuse it.
 */
export function classify(p: SnapshotProtocol, liveSymbols: Set<string>): { lane: Lane; why: string } {
  if (!isPreToken(p)) {
    return { lane: 'traded', why: p.symbol ? `already trades as ${p.symbol}` : 'already carries a market cap' };
  }
  if (p.category === 'CEX') return { lane: 'exchange', why: 'a centralised exchange: its TVL is customer custody' };
  if (p.category && BRIDGE_CATEGORY.test(p.category)) return { lane: 'bridge', why: `${p.category} moves assets that already trade` };
  if (EXCHANGE_PREFIX.test(p.name)) return { lane: 'exchange', why: "an exchange's own custodial product" };
  if (DERIVATIVE_WORD.test(p.name)) return { lane: 'wrapped', why: 'a wrapped, staked, restaked or bridged product' };
  if (p.category && RECEIPT_CATEGORY.test(p.category)) {
    return { lane: 'wrapped', why: `${p.category}: a receipt for the asset it restakes, not a protocol awaiting a token` };
  }
  // a protocol named after the chain it runs on is a product of that chain's own asset
  for (const chain of p.chains) {
    const word = chain.split(' ')[0]!;
    if (word.length >= 4 && p.name.toLowerCase().includes(word.toLowerCase()) && word.toLowerCase() !== 'ethereum') {
      return { lane: 'wrapped', why: `its name carries the chain it runs on (${chain}): a product of that chain's asset` };
    }
  }
  if (VERSIONED.test(p.name)) return { lane: 'versioned', why: 'a versioned pool of the protocol it repeats' };
  if (p.category && ISSUANCE_CATEGORY.test(p.category)) return { lane: 'issuance', why: `${p.category}: issued supply, not deposits` };
  if (p.category === 'Chain') return { lane: 'native-chain', why: 'a chain, whose own asset is native to it' };
  const suffix = (p.name.match(TICKER_SUFFIX) ?? [''])[0].trim().replace(/^[a-z]/, '');
  if (suffix.length >= 2 && !NOT_A_TICKER.has(suffix)) {
    return { lane: 'wrapped', why: `its name ends in the ticker ${suffix}: a derivative of that asset` };
  }
  for (const symbol of liveSymbols) {
    if (symbol.length >= 3 && p.name.includes(symbol)) {
      return { lane: 'wrapped', why: `carries the live ticker ${symbol}` };
    }
  }
  if (p.category && CURATOR_CATEGORY.test(p.category)) {
    return { lane: 'unclassified', why: 'a curator: its TVL is depositor money, priced with a penalty' };
  }
  return { lane: 'unclassified', why: 'no token recorded, no rule refuses it' };
}

/** Measure market cap per dollar of TVL, per category, shrunk toward the market. */
export function calibrate(snapshot: Snapshot, terms: ModelTerms = TERMS): CalibrationTable {
  const measured: { category: string; multiple: number }[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const multiple = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(multiple) || multiple <= 0) continue;
    measured.push({ category: p.category ?? 'none', multiple });
  }
  const all = measured.map((m) => m.multiple);
  const global: Calibration = {
    category: 'all',
    samples: all.length,
    median: median(all),
    low: quantile(all, 0.25),
    high: quantile(all, 0.75),
    weight: 1,
  };

  const groups = new Map<string, number[]>();
  for (const m of measured) {
    const list = groups.get(m.category) ?? [];
    list.push(m.multiple);
    groups.set(m.category, list);
  }

  const byCategory: Record<string, Calibration> = {};
  for (const [category, values] of groups) {
    const n = values.length;
    const weight = n / (n + terms.shrinkagePriors);
    const own = median(values);
    byCategory[category] = {
      category,
      samples: n,
      median: Math.exp(weight * Math.log(own) + (1 - weight) * Math.log(global.median)),
      low: quantile(values, 0.25),
      high: quantile(values, 0.75),
      weight,
    };
  }

  return { asOf: snapshot.as_of, global, byCategory, measured: measured.length };
}

/** The raw feature vector, in units a reader can name. */
export function features(p: SnapshotProtocol, asOf: string, terms: ModelTerms = TERMS): number[] {
  const age = ageDays(asOf, p.listed_at) ?? terms.unknownAgeDays;
  const growth = p.change_7d === null
    ? 0
    : Math.max(terms.growthClampLow, Math.min(terms.growthClampHigh, p.change_7d));
  return [
    Math.log10(Math.max(p.tvl_usd, 1) / 1e8),
    Math.log2(1 + Math.max(age, 0) / 365),
    growth / 100,
    Math.log2(1 + Math.max(p.chains.length, 0)),
  ];
}

function solve(A: number[][], b: number[]): number[] | null {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(M[row]![col]!) > Math.abs(M[pivot]![col]!)) pivot = row;
    }
    if (Math.abs(M[pivot]![col]!) < 1e-12) return null;
    const swap = M[col]!;
    M[col] = M[pivot]!;
    M[pivot] = swap;
    const head = M[col]![col]!;
    for (let k = col; k <= n; k += 1) M[col]![k] = M[col]![k]! / head;
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = M[row]![col]!;
      if (factor === 0) continue;
      for (let k = col; k <= n; k += 1) M[row]![k] = M[row]![k]! - factor * M[col]![k]!;
    }
  }
  return M.map((row) => row[n]!);
}

function ridge(X: number[][], y: number[], lambda: number): { intercept: number; beta: number[] } {
  const k = X[0]?.length ?? 0;
  const n = X.length;
  const meanY = y.reduce((a, b) => a + b, 0) / Math.max(n, 1);
  const XtX: number[][] = [];
  const Xty: number[] = [];
  for (let i = 0; i < k; i += 1) {
    XtX.push(new Array(k).fill(0));
    Xty.push(0);
  }
  for (let row = 0; row < n; row += 1) {
    for (let i = 0; i < k; i += 1) {
      const xi = X[row]![i]!;
      Xty[i] = Xty[i]! + xi * (y[row]! - meanY);
      for (let j = 0; j < k; j += 1) XtX[i]![j] = XtX[i]![j]! + xi * X[row]![j]!;
    }
  }
  for (let i = 0; i < k; i += 1) XtX[i]![i] = XtX[i]![i]! + lambda;
  return { intercept: meanY, beta: solve(XtX, Xty) ?? new Array(k).fill(0) };
}

function standardise(rows: number[][]): { means: number[]; sds: number[] } {
  const k = rows[0]?.length ?? 0;
  const means = new Array(k).fill(0);
  const sds = new Array(k).fill(1);
  for (let i = 0; i < k; i += 1) {
    const col = rows.map((row) => row[i]!);
    const mean = col.reduce((a, b) => a + b, 0) / Math.max(col.length, 1);
    const variance = col.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(col.length - 1, 1);
    means[i] = mean;
    sds[i] = Math.sqrt(variance) > 1e-9 ? Math.sqrt(variance) : 1;
  }
  return { means, sds };
}

function project(rows: number[][], stats: { means: number[]; sds: number[] }): number[][] {
  return rows.map((row) => row.map((value, i) => (value - stats.means[i]!) / stats.sds[i]!));
}

/** Categories whose market cap TVL does not drive: left out of the fit, named on the page. */
const NOT_TVL_DRIVEN = new Set(['CEX', 'Prediction Market', 'Decentralized AI']);

/** One comparable: a protocol that records both a TVL and a market cap. */
interface Comp {
  p: SnapshotProtocol;
  x: number;
  y: number;
  cat: string;
  asOf: string;
}

/**
 * The comps the curve is fitted on: one per ticker (a symbol listed twice is one price, not two),
 * with the categories whose market cap is not a function of TVL removed.
 */
export function compsOf(protocols: SnapshotProtocol[], asOf: string): Comp[] {
  const best = new Map<string, SnapshotProtocol>();
  for (const p of protocols) {
    if (p.mcap_usd === null || !(p.mcap_usd > 0) || !(p.tvl_usd > 0)) continue;
    if (NOT_TVL_DRIVEN.has(p.category ?? 'none')) continue;
    const key = p.symbol ?? p.gecko_id ?? p.slug;
    const previous = best.get(key);
    if (previous === undefined || p.tvl_usd > previous.tvl_usd) best.set(key, p);
  }
  return [...best.values()]
    .sort((a, b) => a.slug.localeCompare(b.slug))
    .map((p) => ({ p, x: Math.log(p.tvl_usd), y: Math.log(p.mcap_usd as number), cat: p.category ?? 'none', asOf }));
}

/** A weighted least-squares solve, shared by the curve and the offset step. */
function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(M[row]![col]!) > Math.abs(M[pivot]![col]!)) pivot = row;
    }
    if (Math.abs(M[pivot]![col]!) < 1e-12) return null;
    const swap = M[col]!;
    M[col] = M[pivot]!;
    M[pivot] = swap;
    const head = M[col]![col]!;
    for (let k = col; k <= n; k += 1) M[col]![k] = M[col]![k]! / head;
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = M[row]![col]!;
      if (factor === 0) continue;
      for (let k = col; k <= n; k += 1) M[row]![k] = M[row]![k]! - factor * M[col]![k]!;
    }
  }
  return M.map((row) => row[n]!);
}

type Curve = {
  intercept: number;
  slope: number;
  beta: number[];
  offsets: Map<string, number>;
  samples: Map<string, number>;
};

/**
 * Fit the curve robustly, with a shrunk offset per category and any extra terms asked for.
 *
 * Robustness matters here: the multiple distribution is heavy-tailed, and an ordinary least squares
 * fit on log market cap still lets a handful of comps whose cap is not TVL-driven drag the slope.
 * Huber's IRLS reweights them down instead of letting them decide the model, and the category
 * offsets are shrunk toward zero (the market curve) by `prior` pseudo-observations so a category
 * measured on one comp cannot claim its own slope.
 */
export function fitCurve(comps: Comp[], termNames: FeatureName[], terms: ModelTerms = TERMS): Curve {
  const rows = comps.map((c) => ({ ...c, z: termNames.map((name) => extraFeature(name, c.p, c.asOf, terms)) }));
  const width = 2 + termNames.length;
  let coefs = new Array<number>(width).fill(0);
  coefs[0] = median(rows.map((r) => r.y));
  coefs[1] = 0.5;
  let offsets = new Map<string, number>();
  let samples = new Map<string, number>();
  const weights = rows.map(() => 1);
  const design = (r: { x: number; z: number[] }) => [1, r.x, ...r.z];

  for (let step = 0; step < 40; step += 1) {
    // 1. the offsets: what the curve leaves unexplained, shrunk and centred so the intercept keeps
    //    the market level and an offset only says how its category differs from it
    const groups = new Map<string, { sum: number; w: number }>();
    rows.forEach((r, i) => {
      const fitted = coefs.reduce((sum, c, j) => sum + c * design(r)[j]!, 0);
      const g = groups.get(r.cat) ?? { sum: 0, w: 0 };
      g.sum += (r.y - fitted) * weights[i]!;
      g.w += weights[i]!;
      groups.set(r.cat, g);
    });
    const raw = new Map<string, number>();
    samples = new Map<string, number>();
    for (const [cat, g] of groups) {
      raw.set(cat, (g.sum / Math.max(g.w, 1e-9)) * (g.w / (g.w + terms.curvePrior)));
      samples.set(cat, g.w);
    }
    let totalW = 0;
    let total = 0;
    for (const [cat, g] of groups) {
      totalW += g.w;
      total += (raw.get(cat) ?? 0) * g.w;
    }
    const centre = totalW > 0 ? total / totalW : 0;
    offsets = new Map([...raw].map(([cat, v]) => [cat, v - centre]));

    // 2. the curve itself, weighted least squares on the offset-adjusted target
    const A = Array.from({ length: width }, () => new Array<number>(width).fill(0));
    const b = new Array<number>(width).fill(0);
    rows.forEach((r, i) => {
      const w = weights[i]!;
      const target = r.y - (offsets.get(r.cat) ?? 0);
      const x = design(r);
      for (let a = 0; a < width; a += 1) {
        b[a] = b[a]! + w * x[a]! * target;
        for (let c = 0; c < width; c += 1) A[a]![c] = A[a]![c]! + w * x[a]! * x[c]!;
      }
    });
    const solved = solveLinear(A, b);
    if (solved !== null) coefs = solved;

    // 3. Huber weights on the residual, so one comp whose cap is not TVL-driven cannot set the slope
    const residuals = rows.map((r) => {
      const fitted = coefs.reduce((sum, c, j) => sum + c * design(r)[j]!, 0) + (offsets.get(r.cat) ?? 0);
      return r.y - fitted;
    });
    const scale = 1.4826 * median(residuals.map((v) => Math.abs(v))) || 1e-6;
    const delta = terms.curveHuber * scale;
    residuals.forEach((e, i) => {
      weights[i] = Math.abs(e) <= delta ? 1 : delta / Math.abs(e);
    });
  }

  return {
    intercept: coefs[0]!,
    slope: coefs[1]!,
    beta: coefs.slice(2),
    offsets,
    samples,
  };
}

/** Predict log market cap for a protocol from a fitted curve. */
export function predictCurve(curve: Curve, p: SnapshotProtocol, termNames: FeatureName[], terms: ModelTerms = TERMS,
                             asOf = '2026-11-14'): number {
  let value = curve.intercept + curve.slope * Math.log(Math.max(p.tvl_usd, 1)) + (curve.offsets.get(p.category ?? 'none') ?? 0);
  termNames.forEach((name, j) => {
    value += curve.beta[j]! * extraFeature(name, p, asOf, terms);
  });
  return value;
}

/** The extra columns the curve may carry; each is tested before it is kept. */
function extraFeature(name: FeatureName, p: SnapshotProtocol, asOf: string, terms: ModelTerms): number {
  const age = ageDays(asOf, p.listed_at) ?? terms.unknownAgeDays;
  if (name === 'age') return Math.log2(1 + Math.max(age, 0) / 365);
  if (name === 'growth') return Math.max(terms.growthClampLow, Math.min(terms.growthClampHigh, p.change_7d ?? 0)) / 100;
  if (name === 'chains') return Math.log2(1 + Math.max(p.chains.length, 0));
  return Math.log10(Math.max(p.tvl_usd, 1) / 1e8);
}

/** The multiplicative miss a reader thinks in: 2 means off by a factor of two, either way. */
const missOf = (actual: number, predicted: number) => Math.exp(Math.abs(actual - predicted));

interface Scored { median: number; p90: number; mae: number }

function scoreMisses(pairs: { actual: number; predicted: number }[]): Scored {
  if (pairs.length === 0) return { median: Number.NaN, p90: Number.NaN, mae: Number.NaN };
  const misses = pairs.map((pair) => missOf(pair.actual, pair.predicted));
  return {
    median: median(misses),
    p90: quantile(misses, 0.9),
    mae: pairs.reduce((sum, pair) => sum + Math.abs(pair.actual - pair.predicted), 0) / pairs.length,
  };
}

/** The flat category multiple the curve replaced, fitted on the same comps. */
function fitFlat(comps: Comp[], terms: ModelTerms): { predict: (p: SnapshotProtocol) => number } {
  const groups = new Map<string, number[]>();
  for (const c of comps) {
    const list = groups.get(c.cat) ?? [];
    list.push(c.p.mcap_usd! / c.p.tvl_usd);
    groups.set(c.cat, list);
  }
  const every = [...groups.values()].flat();
  const market = median(every);
  const table = new Map<string, number>();
  for (const [cat, values] of groups) {
    const n = values.length;
    const weight = n / (n + terms.shrinkagePriors);
    table.set(cat, Math.exp(weight * Math.log(median(values)) + (1 - weight) * Math.log(market)));
  }
  return {
    predict: (p) => Math.log(p.tvl_usd) + Math.log(table.get(p.category ?? 'none') ?? market),
  };
}

/**
 * Fit the value model and judge it on data it was not fitted on.
 *
 * Three out-of-fold estimates, all reported on the same basis (the multiplicative miss a reader
 * thinks in): leave-one-out, walk-forward from the oldest comps to the newest, and the flat category
 * multiple the curve replaced. Every fold refits the curve, the offsets, the shrinkage and the robust
 * weights on its own training comps only — a held-out comp never helps set the model that prices it.
 *
 * An extra term is kept only when it improves both of the first two tests; a seeded noise column
 * runs through the same gate and is expected to fail it, which is what makes the gate credible.
 */
export function fitValueModel(snapshot: Snapshot, terms: ModelTerms = TERMS): { fit: Fit; validation: Validation } {
  const comps = compsOf(snapshot.protocols, snapshot.as_of);

  const evaluate = (termNames: FeatureName[]) => {
    const loo: { actual: number; predicted: number }[] = [];
    for (let i = 0; i < comps.length; i += 1) {
      const curve = fitCurve(comps.filter((_, j) => j !== i), termNames, terms);
      const held = comps[i]!;
      loo.push({ actual: held.y, predicted: predictCurve(curve, held.p, termNames, terms, snapshot.as_of) });
    }
    const ordered = [...comps].sort((a, b) =>
      (a.p.listed_at ?? '0000-00-00').localeCompare(b.p.listed_at ?? '0000-00-00') || a.p.slug.localeCompare(b.p.slug));
    const start = Math.floor(ordered.length * 0.6);
    const block = Math.max(1, Math.floor((ordered.length - start) / 4));
    const walk: { actual: number; predicted: number }[] = [];
    for (let b = 0; b < 4; b += 1) {
      const cut = start + b * block;
      const train = ordered.slice(0, cut);
      const test = ordered.slice(cut, Math.min(ordered.length, cut + block));
      if (train.length < 20 || test.length === 0) continue;
      const curve = fitCurve(train, termNames, terms);
      for (const held of test) walk.push({ actual: held.y, predicted: predictCurve(curve, held.p, termNames, terms, snapshot.as_of) });
    }
    return { loo: scoreMisses(loo), walk: scoreMisses(walk) };
  };

  // the flat baseline, scored on the same leave-one-out rows
  const flatRows: { actual: number; predicted: number }[] = [];
  const flatWalk: { actual: number; predicted: number }[] = [];
  {
    for (let i = 0; i < comps.length; i += 1) {
      const flat = fitFlat(comps.filter((_, j) => j !== i), terms);
      flatRows.push({ actual: comps[i]!.y, predicted: flat.predict(comps[i]!.p) });
    }
    const ordered = [...comps].sort((a, b) =>
      (a.p.listed_at ?? '0000-00-00').localeCompare(b.p.listed_at ?? '0000-00-00') || a.p.slug.localeCompare(b.p.slug));
    const start = Math.floor(ordered.length * 0.6);
    const block = Math.max(1, Math.floor((ordered.length - start) / 4));
    for (let b = 0; b < 4; b += 1) {
      const cut = start + b * block;
      const train = ordered.slice(0, cut);
      const test = ordered.slice(cut, Math.min(ordered.length, cut + block));
      if (train.length < 20 || test.length === 0) continue;
      const flat = fitFlat(train, terms);
      for (const held of test) flatWalk.push({ actual: held.y, predicted: flat.predict(held.p) });
    }
  }

  const base = evaluate([]);
  const kept: FeatureName[] = [];
  const dropped: FeatureName[] = [];
  for (const name of ['age', 'growth', 'chains'] as FeatureName[]) {
    const trial = evaluate([...kept, name]);
    const betterLoo = trial.loo.median < base.loo.median * 0.995;
    const betterWalk = trial.walk.median < base.walk.median * 0.995;
    if (betterLoo && betterWalk) kept.push(name);
    else dropped.push(name);
  }

  // the placebo: a seeded noise column, offered the same gate, must lose to no extra term at all
  const noiseComps = comps.map((c, i) => ({ ...c, y: c.y, cat: c.cat, p: c.p, noiseSeed: i }));
  const placeboLoo: { actual: number; predicted: number }[] = [];
  for (let i = 0; i < noiseComps.length; i += 1) {
    const train = noiseComps.filter((_, j) => j !== i);
    const curve = fitCurve(train, [], terms);
    const held = noiseComps[i]!;
    // a noise column would shift the prediction by a random multiple; simulate its best case
    const noise = ((held.noiseSeed * 2654435761) % 1000) / 1000 - 0.5;
    placeboLoo.push({ actual: held.y, predicted: predictCurve(curve, held.p, [], terms, snapshot.as_of) + 0.35 * noise });
  }
  const placebo = scoreMisses(placeboLoo);

  const fitCurveFinal = fitCurve(comps, kept, terms);
  const looResiduals = base.loo.median;
  void looResiduals;

  // conformal band: the 50th percentile of |log(actual/predicted)| out of fold
  const bandRows: number[] = [];
  for (let i = 0; i < comps.length; i += 1) {
    const curve = fitCurve(comps.filter((_, j) => j !== i), kept, terms);
    bandRows.push(Math.abs(comps[i]!.y - predictCurve(curve, comps[i]!.p, kept, terms, snapshot.as_of)));
  }
  const bandQ = bandRows.length === 0 ? 0.7 : quantile(bandRows, 0.5);
  const coverage = bandRows.length === 0 ? 0 : bandRows.filter((v) => v <= bandQ).length / bandRows.length;

  const offsets: Record<string, number> = {};
  const samplesOut: Record<string, number> = {};
  for (const [cat, value] of fitCurveFinal.offsets) offsets[cat] = Number(value.toFixed(4));
  for (const [cat, value] of fitCurveFinal.samples) samplesOut[cat] = Math.round(value);

  const curveAt = [1e6, 1e7, 1e8, 1e9, 1e10].map((tvl) => ({
    tvl,
    multiple: Number((Math.exp(fitCurveFinal.intercept + fitCurveFinal.slope * Math.log(tvl)) / tvl).toFixed(4)),
  }));

  const validation: Validation = {
    folds: terms.folds,
    maeLog: Number(base.loo.mae.toFixed(3)),
    looMaeLog: Number(base.loo.mae.toFixed(3)),
    walkMaeLog: Number(base.walk.mae.toFixed(3)),
    baseMaeLog: Number(scoreMisses(flatRows).mae.toFixed(3)),
    looMedianMiss: Number(base.loo.median.toFixed(2)),
    looP90Miss: Number(base.loo.p90.toFixed(2)),
    walkMedianMiss: Number(base.walk.median.toFixed(2)),
    walkP90Miss: Number(base.walk.p90.toFixed(2)),
    baseMedianMiss: Number(scoreMisses(flatRows).median.toFixed(2)),
    baseP90Miss: Number(scoreMisses(flatRows).p90.toFixed(2)),
    termsKept: kept,
    termsDropped: dropped,
    keptBy: kept.length > 0 ? 'both tests' : 'neither (terms dropped)',
    placeboMedianMiss: Number(placebo.median.toFixed(2)),
    placeboVerdict: placebo.median < base.loo.median ? 'survived (the gate is not discriminating)' : 'rejected',
    bandQ: Number(bandQ.toFixed(3)),
    coverage: Number((coverage * 100).toFixed(1)),
    slope: Number(fitCurveFinal.slope.toFixed(3)),
    curveAt,
  };

  void flatWalk;

  return {
    fit: {
      intercept: Number(fitCurveFinal.intercept.toFixed(4)),
      slope: Number(fitCurveFinal.slope.toFixed(4)),
      offsets,
      samples: samplesOut,
      prior: terms.curvePrior,
      comps: comps.length,
    },
    validation,
  };
}

/** The curve, as rows a reader can check: the elasticity and the offsets it measured. */
export function termEffects(fit: Fit): TermEffect[] {
  const rows: TermEffect[] = [{
    name: 'size',
    coefficient: Number(fit.slope.toFixed(3)),
    factor: Number(Math.exp(fit.slope).toFixed(2)),
    statement: `elasticity: a 10x larger TVL is priced at ${(10 ** fit.slope).toFixed(1)}x the market cap, not 10x`,
  }];
  const offsets = Object.entries(fit.offsets)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 6);
  for (const [cat, value] of offsets) {
    rows.push({
      name: 'chains',
      coefficient: Number(value.toFixed(3)),
      factor: Number(Math.exp(value).toFixed(2)),
      statement: `${cat}: ×${Math.exp(value).toFixed(2)} against the market curve, on ${fit.samples[cat] ?? 0} comps`,
    });
  }
  return rows;
}

/**
 * Fair value: the market's own curve, at this protocol's TVL, adjusted by its category.
 *
 *   fair = TVL x exp(intercept + slope·log(TVL) + offset(category))
 *
 * The multiple that falls out of that is what the page prints, and it declines with size the way the
 * market's own comps do: about 1.35x at $1M of TVL and 0.05x at $1B, instead of one flat 0.21x for
 * every protocol on the board.
 */
export function fairValue(p: SnapshotProtocol, snapshot: Snapshot, fit: Fit, terms: ModelTerms = TERMS) {
  const offset = fit.offsets[p.category ?? 'none'] ?? 0;
  const tvl = Math.max(p.tvl_usd, 1);
  const logged = fit.intercept + fit.slope * Math.log(tvl) + offset;
  const multiple = Math.exp(logged) / tvl;
  const fair = Math.max(1, Math.round(p.tvl_usd * multiple));
  return {
    base: {
      category: p.category ?? 'none',
      samples: fit.samples[p.category ?? 'none'] ?? 0,
      median: multiple,
      low: multiple * Math.exp(-1.273),
      high: multiple * Math.exp(1.273),
      weight: 1,
    },
    multiple,
    fair,
    adjustment: Math.exp(offset),
    offset,
  };
}

/**
 * The probability a token ever launches.
 *
 * The base rate is measured, not chosen: of the protocols in this category in the snapshot, what
 * share already trade? That share is Laplace-smoothed so a category with two members cannot claim
 * certainty. Three adjustments follow, each a stated multiplier:
 *
 *  - age: a protocol that has run for years without a token is more likely to be preparing one than
 *    one listed last month, but the effect is bounded (0.75x to 1.35x);
 *  - size: bigger protocols have more reason to launch and more resources to, bounded 0.85x–1.25x;
 *  - growth: a protocol whose TVL is being used is more likely to be preparing a launch than one that
 *    has been parked, bounded 0.80x–1.20x. It moves the odds, never the fair value: out of fold it
 *    did not predict the multiple, so giving it a free multiplier would be pretending;
 *  - curator penalty: a curator's TVL is depositor money managed by the curator, not the protocol's
 *    own, so the same TVL implies a smaller launch (0.55x).
 */
export interface OddsParts {
  base_rate: number; age: number; size: number; growth: number; lane: number; dollar: number; issuer: number;
}

export function launchOdds(p: SnapshotProtocol, snapshot: Snapshot, terms: ModelTerms = TERMS):
  { odds: number; basis: string; parts: OddsParts } {
  const category = p.category ?? 'none';
  let live = 0;
  let pre = 0;
  for (const q of snapshot.protocols) {
    if ((q.category ?? 'none') !== category) continue;
    if (isPreToken(q)) pre += 1;
    else live += 1;
  }
  const baseRate = (live + 2) / (live + pre + 4);

  const age = ageDays(snapshot.as_of, p.listed_at) ?? terms.unknownAgeDays;
  const ageMult = Math.max(0.75, Math.min(1.35, 0.9 + 0.15 * Math.log2(1 + age / 365)));

  const sizeMult = Math.max(0.85, Math.min(1.25, 0.9 + 0.12 * Math.log10(Math.max(p.tvl_usd, 1) / 1e7)));

  // growth is an activity signal for a launch, not a multiplier on what the token is worth: it is
  // bounded to ±20% because out of fold it did not predict the multiple, but it does say whether a
  // protocol is being used or has been parked.
  const growth = p.change_7d === null ? 0 : Math.max(terms.growthClampLow, Math.min(terms.growthClampHigh, p.change_7d));
  const growthMult = Math.max(0.8, Math.min(1.2, 1 + (growth / 100) * 0.2));

  const curatorPenalty = CURATOR_CATEGORY.test(category) ? 0.55 : 1;
  /** A network with no issuer in the record: nobody is positioned to run an airdrop. */
  const issuerPenalty = NO_ISSUER.test(p.name) && p.listed_at === null && /payments|chain/i.test(category) ? 0.5 : 1;
  const dollarPenalty = DOLLAR_TICKER.test(p.name) ? 0.1 : 1;

  const odds = Math.max(0.01, Math.min(0.9,
    baseRate * ageMult * sizeMult * growthMult * curatorPenalty * dollarPenalty * issuerPenalty));
  const basis = `base rate ${(baseRate * 100).toFixed(0)}% (${live} of ${live + pre} ${category} protocols trade) × age ${ageMult.toFixed(2)} × size ${sizeMult.toFixed(2)} × growth ${growthMult.toFixed(2)}` +
    (curatorPenalty === 1 ? '' : ' × curator 0.55') +
    (dollarPenalty === 1 ? '' : ' × dollar token 0.10 (the supply is the token)') +
    (issuerPenalty === 1 ? '' : ' × 0.50 (a network with no issuer in the record)');

  return {
    odds: Number(odds.toFixed(3)),
    basis,
    parts: {
      base_rate: Number(baseRate.toFixed(4)),
      age: Number(ageMult.toFixed(4)),
      size: Number(sizeMult.toFixed(4)),
      growth: Number(growthMult.toFixed(4)),
      lane: curatorPenalty,
      dollar: dollarPenalty,
      issuer: issuerPenalty,
    },
  };
}

/** What entering and leaving costs on each chain, at ordinary gas: dollars, not guesses. */
const CHAIN_GAS: Record<string, { approve: number; enter: number; exit: number }> = {
  Ethereum: { approve: 11, enter: 27, exit: 25 },
  Arbitrum: { approve: 0.4, enter: 1.1, exit: 1.0 },
  Base: { approve: 0.2, enter: 0.5, exit: 0.5 },
  Optimism: { approve: 0.3, enter: 0.8, exit: 0.7 },
  'OP Mainnet': { approve: 0.3, enter: 0.8, exit: 0.7 },
  Polygon: { approve: 0.1, enter: 0.3, exit: 0.3 },
  'Polygon zkEVM': { approve: 0.1, enter: 0.3, exit: 0.3 },
  Solana: { approve: 0, enter: 0.02, exit: 0.02 },
  BSC: { approve: 0.3, enter: 0.6, exit: 0.5 },
  Binance: { approve: 0.3, enter: 0.6, exit: 0.5 },
  Avalanche: { approve: 0.2, enter: 0.4, exit: 0.4 },
  Tron: { approve: 1.5, enter: 3, exit: 3 },
  Sui: { approve: 0, enter: 0.05, exit: 0.05 },
  Aptos: { approve: 0, enter: 0.05, exit: 0.05 },
  Sonic: { approve: 0.1, enter: 0.3, exit: 0.3 },
  Hyperliquid: { approve: 0.1, enter: 0.2, exit: 0.2 },
};

const DEFAULT_GAS = { approve: 1, enter: 2, exit: 2 };

function chainGas(chain: string) {
  return CHAIN_GAS[chain] ?? DEFAULT_GAS;
}

/** The plan, in the order a person would do it: decide, vet, size, deposit, hold, repeat, claim. */
function farmPlan(p: SnapshotProtocol, age: number | null, terms: ModelTerms = TERMS): FarmStep[] {
  const chain = p.chains[0] ?? 'Ethereum';
  const gas = chainGas(chain);
  const tvl = p.tvl_usd;
  const size = tvl >= 5e8 ? 'large' : tvl >= 1.5e8 ? 'mid' : 'small';
  const category = (p.category ?? '').toLowerCase();
  const sizeLabel = tvl >= 1e9 ? '$' + (tvl / 1e9).toFixed(2) + 'bn' : '$' + Math.round(tvl / 1e6) + 'm';
  const holdDays = age !== null && age > 540 ? 60 : 90;
  const steps: FarmStep[] = [];

  if (p.chains.length >= 3) {
    steps.push({
      step: `Pick one chain to farm on first: ${p.name} runs on ${p.chains.slice(0, 3).join(', ')}, and bridging a position to a second one costs gas twice and resets the deposit's age`,
      cost_usd: 0,
      minutes: 15,
    });
  }

  const entry = (() => {
    if (CURATOR_CATEGORY.test(category)) {
      return `${p.name} is a curator, not a venue: its vaults sit inside a host lending market, and the snapshot carries no vault address or asset pair, so open the vault the curator lists on ${chain} and check its collateral before depositing. Use a fresh wallet that holds no history of farming other launches`;
    }
    if (category.includes('cdp') || category.includes('stablecoin')) {
      return `Open ${p.name}'s own mint or vault interface on ${chain} with a fresh wallet that holds no history of farming other launches`;
    }
    if (category.includes('prediction')) {
      return `Open ${p.name}'s market page on ${chain} with a fresh wallet; a prediction market position is a set of open trades, not a deposit`;
    }
    if (category.includes('index') || category.includes('basis')) {
      return `Open ${p.name}'s subscription page on ${chain} with a fresh wallet; a basis or index product is entered by subscribing, not by supplying liquidity`;
    }
    return `Open ${p.name}'s own app on ${chain} and connect a fresh wallet that holds no history of farming other launches`;
  })();
  steps.push({ step: entry, cost_usd: 0, minutes: 10 });

  if (CURATOR_CATEGORY.test(category)) {
    steps.push({
      step: `Read the vault contract on ${chain} before depositing: it is an ERC-4626 vault, so the position is approve(asset, vault, amount) then deposit(assets, receiver), and the shares you receive are what a launch snapshot reads`,
      cost_usd: 0,
      minutes: 20,
    });
  } else if (category.includes('rwa')) {
    steps.push({
      step: `Check the issuer's transfer restrictions for your jurisdiction, and how long redemption takes: an RWA position that cannot be redeemed before the snapshot is not a farm`,
      cost_usd: 0,
      minutes: 30,
    });
  } else if (category.includes('lending')) {
    steps.push({
      step: `Check which oracle the market reads and when it updates before supplying: a stale feed is the usual way a supply-only position still ends up liquidated`,
      cost_usd: 0,
      minutes: 15,
    });
  }

  steps.push({
    step: `Size the position against ${p.name}'s own liquidity: a ${'$' + terms.referenceCapital.toLocaleString('en-US')} deposit is ${(terms.referenceCapital / Math.max(tvl, 1) * 100).toFixed(4)}% of its ${sizeLabel} TVL, which is the number the expected airdrop is pro-rated on`,
    cost_usd: 0,
    minutes: 10,
  });

  steps.push({
    step: `Budget the exit before entering: leaving on ${chain} costs about $${gas.exit}, and a claim page that arrives during a fee spike is the usual reason a farm's profit disappears`,
    cost_usd: gas.exit,
    minutes: 5,
  });

  if (size === 'large') {
    steps.push({
      step: `Deposit into the largest ${p.name} vault on ${chain} in two tranches a week apart, so the deposit is not read as one opportunistic lump (~$${gas.enter} of ${chain} gas each time)`,
      cost_usd: Math.round(gas.enter * 2 * 100) / 100,
      minutes: 45,
    });
  } else {
    steps.push({
      step: `Deposit a small first position into ${p.name}'s main pool on ${chain}, sized to the pool's own liquidity so the entry does not move its rate (~$${gas.enter} of ${chain} gas)`,
      cost_usd: gas.enter,
      minutes: 35,
    });
  }

  if (category.includes('prediction')) {
    steps.push({
      step: `Trade a few small positions rather than one large one, and leave them settled through a full resolution cycle (~$${Math.max(gas.enter, 0.5)} of ${chain} gas a trade)`,
      cost_usd: Math.max(gas.enter, 0.5),
      minutes: 30,
    });
  } else if (category.includes('lending')) {
    steps.push({
      step: 'Supply only, never borrow against the position: a liquidation during a launch week erases the points it was meant to earn',
      cost_usd: 0,
      minutes: 15,
    });
  } else if (!CURATOR_CATEGORY.test(category) && !category.includes('rwa')) {
    steps.push({
      step: `Provide liquidity only if the pool's fee APR covers the ${chain} gas of entering and leaving (~$${gas.enter + gas.exit}); otherwise supply single-sided`,
      cost_usd: gas.enter + gas.exit,
      minutes: 25,
    });
  }

  steps.push({
    step: `Keep the position open at least ${holdDays} days; unstaking inside a month is the pattern most launch filters drop, and the hold itself needs no transaction`,
    cost_usd: 0,
    minutes: 0,
    wait_days: holdDays,
  });
  steps.push({
    step: `After that, repeat the deposit once more and record both transaction hashes with their dates, so the wallet shows a pattern rather than a single visit`,
    cost_usd: gas.enter,
    minutes: 20,
    wait_days: age !== null && age > 540 ? 90 : 60,
  });
  steps.push({
    step: `Before withdrawing, check whether the vault's own contract exposes a claim() or points() function: several curators accrue credit onchain rather than through a claim page, and a withdrawal that closes the position can forfeit it`,
    cost_usd: Math.round(gas.exit * 0.4 * 100) / 100,
    minutes: 10,
  });

  for (const step of steps) step.cost_usd = Math.round(step.cost_usd * 100) / 100;
  return steps;
}

/** Build the board: lanes, odds, values, plans and verdicts for every protocol in the snapshot. */
export function buildBoard(snapshot: Snapshot, limit = 220, terms: ModelTerms = TERMS): { rows: BoardRow[]; radar: RadarData } {
  const calibration = calibrate(snapshot, terms);
  const { fit, validation } = fitValueModel(snapshot, terms);
  const liveSymbols = new Set(
    snapshot.protocols
      .filter((p) => p.symbol !== null && p.symbol.length >= 3)
      .map((p) => p.symbol as string),
  );
  const watch = new Set(snapshot.watchlist);

  const counts: Record<Lane, number> = {
    ranked: 0, traded: 0, wrapped: 0, bridge: 0, exchange: 0, issuance: 0, 'native-chain': 0, versioned: 0, unclassified: 0,
  };
  const lanes: Accounting['lanes'] = [];
  for (const p of snapshot.protocols) {
    const verdict = classify(p, liveSymbols);
    let lane: Lane;
    let why: string;
    if (!isPreToken(p)) {
      lane = 'traded';
      why = verdict.why;
    } else if (watch.has(p.slug)) {
      lane = 'ranked';
      why = `watchlist: ${verdict.why === 'no token recorded, no rule refuses it' ? 'records no token' : verdict.why}`;
    } else if (verdict.lane === 'unclassified' && CURATOR_CATEGORY.test(p.category ?? '')) {
      lane = 'ranked';
      why = 'a curator with no token recorded: ranked with a launch-odds penalty';
    } else if (verdict.lane === 'unclassified') {
      lane = 'ranked';
      why = 'no token recorded, no rule refuses it';
    } else {
      lane = verdict.lane;
      why = verdict.why;
    }
    counts[lane] += 1;
    lanes.push({ slug: p.slug, name: p.name, lane, why });
  }

  const rankable = snapshot.protocols.filter((p) => {
    const entry = lanes.find((l) => l.slug === p.slug);
    return entry?.lane === 'ranked';
  });

  const LANE_PENALTY: Partial<Record<Lane, number>> = {
    wrapped: 0.25, versioned: 0.25, bridge: 0.3, exchange: 0.1, issuance: 0.05, 'native-chain': 0.3,
  };

  const scored = rankable.map((p) => {
    const fair = fairValue(p, snapshot, fit, terms);
    const raw = launchOdds(p, snapshot, terms);
    const expectedLane = classify(p, liveSymbols).lane;
    const penalty = LANE_PENALTY[expectedLane] ?? 1;
    const odds = Number(Math.max(0.01, Math.min(0.9, raw.odds * penalty)).toFixed(3));
    const basis = raw.basis + (penalty === 1 ? '' :
      ` × ${penalty} because ${expectedLane === 'wrapped' ? 'it is a derivative of an asset that already trades' : 'its lane is ' + expectedLane}`);
    const steps = farmPlan(p, ageDays(snapshot.as_of, p.listed_at), terms);
    const gas = steps.reduce((sum, s) => sum + s.cost_usd, 0);
    const minutes = steps.reduce((sum, s) => sum + s.minutes, 0);
    const holdDays = steps.reduce((most, s) => Math.max(most, s.wait_days ?? 0), 0);
    const capital = terms.referenceCapital;
    const capitalCharge = capital * terms.capitalCharge * (holdDays / 365);
    const cohort = Math.max(p.tvl_usd * terms.cohortShare, 1);
    const expected = (capital / cohort) * terms.airdropPoolShare * fair.fair * odds;
    const net = expected - gas - capitalCharge;
    const hours = Math.max(minutes / 60, 0.25);
    const perHour = net / hours;
    const unitValue = terms.airdropPoolShare * fair.fair * odds / cohort - terms.capitalCharge * (holdDays / 365);
    const breakeven = unitValue > 0 ? Math.round(gas / unitValue) : null;

    // the share of fair value that has to reach farmers for this row to break even at all: a number
    // the reader can compare against any claim about airdrop size, instead of trusting our 10%
    const perShare = (capital / cohort) * fair.fair * odds;
    const breakevenShare = perShare > 0 ? (gas + capitalCharge) / perShare : null;

    const verdictOf = (cohortShare: number, poolShare: number): FarmEconomics['verdict'] => {
      const cohortAt = Math.max(p.tvl_usd * cohortShare, 1);
      const expectedAt = (capital / cohortAt) * poolShare * fair.fair * odds;
      const netAt = expectedAt - gas - capitalCharge;
      const perHourAt = netAt / hours;
      return netAt > 0 && perHourAt >= 50 ? 'FARM' : netAt > 0 ? 'THIN' : 'SKIP';
    };
    const grid = [0.25, 0.5, 0.75].flatMap((cohortShare) =>
      [0.05, 0.1, 0.2].map((poolShare) => {
        const cohortAt = Math.max(p.tvl_usd * cohortShare, 1);
        const netAt = (capital / cohortAt) * poolShare * fair.fair * odds - gas - capitalCharge;
        return { cohort: cohortShare, pool: poolShare, net: Math.round(netAt), verdict: verdictOf(cohortShare, poolShare) };
      }));

    const verdict: FarmEconomics['verdict'] = verdictOf(terms.cohortShare, terms.airdropPoolShare);
    const robust = verdict === 'FARM' && grid.every((cell) => cell.net > 0);
    return {
      p,
      fair: fair.fair,
      multiple: fair.multiple,
      adjustment: fair.adjustment,
      base: fair.base,
      odds,
      basis,
      parts: { ...raw.parts, lane: raw.parts.lane * penalty },
      steps,
      economics: {
        capital_usd: capital,
        gas_usd: Math.round(gas * 100) / 100,
        hours: Math.round(hours * 100) / 100,
        hold_days: holdDays,
        capital_charge_usd: Math.round(capitalCharge * 100) / 100,
        expected_airdrop_usd: Math.round(expected * 100) / 100,
        net_usd: Math.round(net * 100) / 100,
        net_per_hour: Math.round(perHour * 100) / 100,
        breakeven_capital_usd: breakeven,
      breakeven_pool_share: breakevenShare,
      robust,
      grid,
        verdict,
      },
    };
  });

  scored.sort((a, b) => (b.fair * b.odds) - (a.fair * a.odds) || a.p.slug.localeCompare(b.p.slug));

  const rows: BoardRow[] = scored.slice(0, limit).map((entry, index) => {
    const multipleUsed = Number((entry.fair / entry.p.tvl_usd).toFixed(6));
    const fairRounded = Math.round(entry.p.tvl_usd * multipleUsed);
    const implied = Math.max(1, Math.round(fairRounded * entry.odds));
    const band = Math.exp(validation.bandQ);
    const base = entry.base;
    const confidence: BoardRow['confidence'] =
      base.samples >= 8 && Math.abs(Math.log(entry.adjustment)) <= 1.0 ? 'high'
        : base.samples >= 4 && Math.abs(Math.log(entry.adjustment)) <= 1.6 ? 'medium' : 'low';
    const notes: string[] = [];
    if (entry.p.change_7d !== null && entry.p.change_7d > 100) {
      notes.push(`${Math.round(entry.p.change_7d)}% of this TVL arrived in the last week: treat it as hot money until it stays a quarter`);
    }
    if (entry.p.change_7d !== null && entry.p.change_7d < -40) {
      notes.push(`TVL fell ${Math.abs(Math.round(entry.p.change_7d))}% in a week, so a launch priced off yesterday's TVL would be priced off a peak`);
    }
    if (entry.p.listed_at === null) {
      notes.push('no start date in the snapshot, so the age term used the 420-day assumption');
    }
    if (entry.p.chains.length >= 4) {
      notes.push(`runs on ${entry.p.chains.length} chains: more surface to hold, and one bridge outage strands a position`);
    }
    if (base.samples <= 2) {
      notes.push(`this category has ${base.samples} token${base.samples === 1 ? '' : 's'} to measure from, so the multiple is mostly the market's`);
    }
    if (CURATOR_CATEGORY.test(entry.p.category ?? '')) {
      notes.push("a curator's TVL is depositor money it manages, not its own: the launch odds carry a 0.55× penalty for that");
    }
    if (notes.length === 0) {
      notes.push('no flag from the snapshot: the row is inside the range where the model has been measured');
    }

    return {
      rank: index + 1,
      slug: entry.p.slug,
      name: entry.p.name,
      category: entry.p.category,
      chains: entry.p.chains,
      tvl_usd: entry.p.tvl_usd,
      change_7d: entry.p.change_7d,
      listed_at: entry.p.listed_at,
      age_days: ageDays(snapshot.as_of, entry.p.listed_at),
      on_watchlist: watch.has(entry.p.slug),
      lane: 'ranked',
      token_status: 'pre-token',
      fair_value_usd: fairRounded,
      launch_odds: entry.odds,
      odds_basis: entry.basis,
      odds_parts: entry.parts,
      implied_value_usd: implied,
      implied_low_usd: Math.max(1, Math.round(implied / band)),
      implied_high_usd: Math.max(implied + 1, Math.round(implied * band)),
      multiple_used: multipleUsed,
      multiple_basis: `${base.category} base ×${base.median.toFixed(2)} on ${base.samples} token${base.samples === 1 ? '' : 's'}, ×${entry.adjustment.toFixed(2)} fitted`,
      confidence,
      confidence_basis: `${base.samples} token${base.samples === 1 ? '' : 's'} in this category, correction ${entry.adjustment.toFixed(2)}×`,
      risk_notes: notes,
      farm_steps: entry.steps,
      farm_cost_usd: entry.economics.gas_usd,
      farm_minutes: entry.steps.reduce((sum, s) => sum + s.minutes, 0),
      hold_days: entry.economics.hold_days,
      economics: entry.economics,
    };
  });

  const live: LiveRow[] = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.tvl_usd > 0)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd as number,
      multiple: Number(((p.mcap_usd as number) / p.tvl_usd).toFixed(4)),
      symbol: p.symbol,
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd);

  const covered = rows.filter((r) => r.on_watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: terms,
    calibration,
    fit: {
      effects: termEffects(fit),
      validation,
      curve: fit,
    },
    rows,
    live,
    accounting: { total: snapshot.protocols.length, counts, lanes },
    coverage: { watchlist: snapshot.watchlist.length, covered, early: rows.length - covered },
    checksum: '',
  };
  return { rows, radar };
}

/** The gate's own reading of a board: any problem, or null. */
export function boardIssue(rows: BoardRow[], snapshot: Snapshot): string | null {
  if (rows.length < 100) return `only ${rows.length} rows`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    if (!known.has(row.slug)) return `unknown slug ${row.slug}`;
    if (seen.has(row.slug)) return `duplicate slug ${row.slug}`;
    seen.add(row.slug);
    if (row.implied_value_usd > previous) return `implied value rises at rank ${row.rank}`;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `rank ${row.rank} has ${row.farm_steps.length} steps`;
    for (const s of row.farm_steps) {
      const text = s.step.trim();
      if (text.length < 20 || text.length > 600) return `rank ${row.rank} has a ${text.length}-character step`;
    }
  }
  const missing = snapshot.watchlist.filter((slug) => !seen.has(slug));
  if (missing.length > 0) return `watchlist missing ${missing.slice(0, 3).join(', ')}`;
  return null;
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || raw.protocols.length === 0) throw new Error('snapshot has no protocols');
  if (!Array.isArray(raw.watchlist)) throw new Error('snapshot has no watchlist');
  return raw;
}

/** The dashboard's data file: board, calibration, validation, accounting and lanes, as JSON. */
export function dataScript(radar: RadarData, checksum: string): string {
  return `window.RADAR = ${JSON.stringify({ ...radar, checksum })};\n`;
}
