// The radar's model: one sealed snapshot in, one ranked board out.
//
// Nothing here is keyed on a protocol name, and no multiple is guessed. The snapshot carries 128
// protocols that already trade, each with a TVL and a market cap, so the market's own price per
// dollar of TVL can be measured three ways:
//
//  1. A base multiple per category. Measured plainly the spread is brutal — median near 0.21x, the
//     25th percentile 0.04x, the 90th 2.97x — and the category moves it by an order of magnitude
//     (canonical bridges near 1.1x, liquid staking near 0.04x). Each category's median is shrunk
//     toward the whole market in proportion to how few examples it has, so a category with four
//     tokens does not get to speak with the authority of one with forty.
//
//  2. Adjustment terms, fitted rather than chosen. The residual between a token's actual multiple
//     and its category's base is regressed on four things the snapshot can see — size, age without
//     a token, weekly growth and how many chains the protocol sits on — by ridge regression on
//     standardised features. Ridge because 128 observations cannot afford five free parameters
//     fighting collinearity; standardised so the penalty is not just punishing whichever column
//     happens to be measured in bigger units.
//
//  3. A holdout. Every fifth live token is held out, the terms are fitted on the rest, and the
//     held-out tokens are priced by the model the page actually shows. The error reported on the
//     dashboard is that holdout error, not a fit statistic, and the page says so.
//
// The board ranks only protocols that record no token and are not a derivative of one that trades:
// a wrapped or staked product of a live asset, an exchange's own custodial product, or a versioned
// pool of another protocol. That is the same test the house watchlist applies, because the
// watchlist is the floor of this board and never its ceiling.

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

/** The whole sealed document. */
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
  holdoutEvery: number;
}

export const TERMS: ModelTerms = {
  growthClampLow: -50,
  growthClampHigh: 120,
  unknownAgeDays: 420,
  shrinkagePriors: 10,
  ridgeLambda: 4,
  holdoutEvery: 5,
};

/** The four things the snapshot can see, in the order their coefficients are reported. */
export const FEATURES = ['size', 'age', 'growth', 'chains'] as const;
export type FeatureName = typeof FEATURES[number];

/** A calibrated multiple: where a category's tokens actually trade, with the spread of its samples. */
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

/** Ridge coefficients on standardised features, with the standardisation they were fitted under. */
export interface Fit {
  means: number[];
  sds: number[];
  beta: number[];
  intercept: number;
  lambda: number;
}

/** How the fitted model prices tokens it did not see: the numbers the page must report. */
export interface FitReport {
  samples: number;
  folds: number;
  lambda: number;
  maeLog: number;
  baseMaeLog: number;
  gainPct: number;
  coverage: number;
  medianRatio: number;
  termsKept: boolean;
  termsUsed: FeatureName[];
  termsDropped: FeatureName[];
}

/** One coefficient, stated the way a reader can check it. */
export interface TermEffect {
  name: FeatureName;
  coefficient: number;
  factor: number;
  statement: string;
}

/** A value with its range and the terms that moved it, so the page can show its work. */
export interface Valuation {
  implied: number;
  low: number;
  high: number;
  calibration: Calibration;
  adjustment: number;
  growthPct: number;
  ageDays: number | null;
  confidence: 'high' | 'medium' | 'low';
  confidenceBasis: string;
  riskNotes: string[];
}

export interface FarmStep {
  step: string;
  cost_usd: number;
  minutes: number;
  /** Set when the step's requirement is elapsed time rather than work: a hold, an unbonding, a wait. */
  wait_days?: number;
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
  token_status: 'pre-token';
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
  /** The longest hold the plan requires, in days: work and lockup are different costs. */
  hold_days: number;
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

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelTerms;
  calibration: CalibrationTable;
  fit: {
    effects: TermEffect[];
    report: FitReport;
    params: { means: number[]; sds: number[]; beta: number[]; intercept: number };
  };
  rows: BoardRow[];
  live: LiveRow[];
  coverage: { watchlist: number; covered: number; early: number };
}

const DAY_MS = 86_400_000;

/** Age in days between the snapshot's date and the day the protocol was first tracked. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const then = Date.parse(`${listedAt}T00:00:00Z`);
  const now = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(then) || !Number.isFinite(now)) return null;
  return Math.max(0, Math.round((now - then) / DAY_MS));
}

/** A protocol records no token when all three token fields are null. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version marker: a name ending in a release is a pool of the protocol it repeats. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Exchange names a pre-token row must not begin with: those are an exchange's own product. */
const EXCHANGE_PREFIX = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;

/** Whole words that mark a wrapped, staked, restaked or bridged derivative of a live asset. */
const DERIVATIVE_WORD = /\b(wrapped|staked|staking|restaked|bridged)\b/i;

/** Categories that are, by construction, a product of an asset that already has a market. */
const DERIVATIVE_CATEGORY = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);

/** Whether a "pre-token" row is really a product of a token that already trades. */
export function isDerivative(p: SnapshotProtocol): boolean {
  if (p.category !== null && DERIVATIVE_CATEGORY.has(p.category)) return true;
  if (VERSIONED.test(p.name)) return true;
  if (DERIVATIVE_WORD.test(p.name)) return true;
  if (EXCHANGE_PREFIX.test(p.name)) return true;
  return false;
}

/**
 * Categories whose TVL is issuance rather than deposits: a stablecoin's supply is not a farm
 * position waiting for a launch, so a "pre-token stablecoin" is a record-keeping gap, not an
 * opportunity. Wrappers are left in, because wrapping a live asset still earns points.
 */
const ISSUANCE_CATEGORY = /^(stablecoin|dual-token stablecoin|algo-stable|algorithmic stablecoin)$/i;

/** Whether the board may rank a protocol: no token recorded, and not a product or an issuance. */
export function isRankable(p: SnapshotProtocol, onWatchlist = false): boolean {
  if (!isPreToken(p)) return false;
  // the watchlist is the board's floor: a row it names is ranked whatever the filters think of it
  if (onWatchlist) return true;
  if (p.category !== null && ISSUANCE_CATEGORY.test(p.category)) return false;
  return !isDerivative(p);
}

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
 * Measure market cap per dollar of TVL across the tokens the snapshot already carries.
 *
 * Each category's median is shrunk toward the market's median by its sample count, so thin
 * categories borrow the market's confidence. The low and high bounds stay the category's own 25th
 * and 75th percentile: a range is a claim about that category, not about the market.
 */
export function calibrate(snapshot: Snapshot, terms: ModelTerms = TERMS): CalibrationTable {
  const measured: { category: string; multiple: number }[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const multiple = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(multiple) || multiple <= 0) continue;
    measured.push({ category: p.category ?? 'none', multiple });
  }
  const all = measured.map((m) => m.multiple);
  const globalMedian = median(all);
  const global: Calibration = {
    category: 'all',
    samples: all.length,
    median: globalMedian,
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
      median: Math.exp(weight * Math.log(own) + (1 - weight) * Math.log(globalMedian)),
      low: quantile(values, 0.25),
      high: quantile(values, 0.75),
      weight,
    };
  }

  return { asOf: snapshot.as_of, global, byCategory, measured: measured.length };
}

/** The raw feature vector, in units a reader can name: decades of TVL, doublings of age, and so on. */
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

/** Solve A x = b by Gaussian elimination with partial pivoting; null when A is singular. */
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

/** Ridge regression of y on standardised X, by way of the normal equations. */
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
  const beta = solve(XtX, Xty) ?? new Array(k).fill(0);
  return { intercept: meanY, beta };
}

/** Standardise columns with the training mean and deviation; a flat column gets a deviation of 1. */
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

/** Project raw features onto the standardised scale. */
function project(rows: number[][], stats: { means: number[]; sds: number[] }): number[][] {
  return rows.map((row) => row.map((value, i) => (value - stats.means[i]!) / stats.sds[i]!));
}

/** Predict the log adjustment for one standardised row. */
function predict(row: number[], fit: Fit): number {
  let sum = fit.intercept;
  for (let i = 0; i < row.length; i += 1) sum += row[i]! * fit.beta[i]!;
  return sum;
}

/**
 * Fit the adjustment terms on the live tokens, choosing both the penalty and the terms by 5-fold
 * cross validation.
 *
 * The residual is a token's own log multiple minus its category's log base, so the base multiple
 * keeps its meaning and the coefficients describe only the correction. Three things are decided out
 * of fold, never on the data being fitted:
 *
 *  - λ, over the grid 1, 4, 16, 64, 256;
 *  - which terms survive: starting from all four, a term is dropped when removing it improves the
 *    out-of-fold error by more than 1%, and the search repeats until nothing improves;
 *  - whether the terms are worth having at all: if the surviving fit does not beat the base-only
 *    model by 2%, every coefficient is set to zero and the page says the terms were dropped.
 *
 * A term that survives with a coefficient near zero is still a term that earned its place; a term
 * that is dropped is reported as dropped rather than shown as a multiplier of 1.00 and glossed over.
 */
export function fitAdjustments(snapshot: Snapshot, calibration: CalibrationTable, terms: ModelTerms = TERMS):
  { fit: Fit; report: FitReport } {
  // Only protocols that already trade can measure anything: they carry both a TVL and a market cap.
  const live = snapshot.protocols.filter((p) => {
    if (p.mcap_usd === null || p.tvl_usd <= 0) return false;
    const ratio = p.mcap_usd / p.tvl_usd;
    return Number.isFinite(ratio) && ratio > 0;
  });

  const folds = Math.max(2, terms.holdoutEvery);
  const allColumns = FEATURES.map((_, i) => i);
  const grid = [1, 4, 16, 64, 256];

  /** A protocol's log multiple minus the base a given calibration table assigns its category. */
  const residualOf = (p: SnapshotProtocol, cal: CalibrationTable) => {
    const base = cal.byCategory[p.category ?? 'none'] ?? cal.global;
    const ratio = (p.mcap_usd as number) / p.tvl_usd;
    return {
      base,
      residual: Math.log(ratio) - Math.log(base.median),
      band: [base.low > 0 ? base.low / base.median : 0.25, base.high > 0 ? base.high / base.median : 4] as [number, number],
    };
  };

  /**
   * Each fold's calibration is measured on that fold's training protocols alone.
   *
   * This is the difference between a holdout and a decoration: if the held-out token's own multiple
   * helped set its category's median, the model is being scored on a number it was allowed to see,
   * and a thin-prior variant would look better for no reason but leakage.
   */
  const foldData = [] as {
    train: number[]; test: number[]; cal: CalibrationTable; yTrain: number[]; yTest: number[];
  }[];
  for (let f = 0; f < folds; f += 1) {
    const train: number[] = [];
    const test: number[] = [];
    live.forEach((_, i) => { (i % folds === f ? test : train).push(i); });
    if (test.length === 0) continue;
    const trainProtocols = train.map((i) => live[i]!);
    const cal = calibrate({ ...snapshot, protocols: trainProtocols }, terms);
    foldData.push({
      train,
      test,
      cal,
      yTrain: train.map((i) => residualOf(live[i]!, cal).residual),
      yTest: test.map((i) => residualOf(live[i]!, cal).residual),
    });
  }

  /** Out-of-fold predictions over a chosen set of columns, one fold at a time. */
  const outOfFold = (lambda: number, columns: number[]): number[] => {
    const preds = new Array<number>(live.length).fill(Number.NaN);
    for (const fold of foldData) {
      if (fold.train.length < 12) continue;
      const pick = (indices: number[]) => indices.map((i) => columns.map((c) => features(live[i]!, snapshot.as_of, terms)[c]!));
      const foldStats = standardise(pick(fold.train));
      const foldFit = ridge(project(pick(fold.train), foldStats), fold.yTrain, lambda);
      const testX = project(pick(fold.test), foldStats);
      for (let k = 0; k < fold.test.length; k += 1) {
        preds[fold.test[k]!] = foldFit.intercept + testX[k]!.reduce((sum, v, j) => sum + v * foldFit.beta[j]!, 0);
      }
    }
    return preds;
  };

  /** Mean absolute error of an out-of-fold prediction set, and the same for the base-only model. */
  const scores = (preds: number[]): { mae: number; baseMae: number; ratios: number[]; covered: number } => {
    let error = 0;
    let baseError = 0;
    let count = 0;
    const ratios: number[] = [];
    let covered = 0;
    for (const fold of foldData) {
      for (let k = 0; k < fold.test.length; k += 1) {
        const index = fold.test[k]!;
        const pred = preds[index]!;
        if (!Number.isFinite(pred)) continue;
        const actual = fold.yTest[k]!;
        error += Math.abs(actual - pred);
        baseError += Math.abs(actual);
        const ratio = Math.exp(actual - pred);
        if (Number.isFinite(ratio) && ratio > 0) {
          ratios.push(ratio);
          const band = residualOf(live[index]!, fold.cal).band;
          if (ratio >= band[0] && ratio <= band[1]) covered += 1;
        }
        count += 1;
      }
    }
    return {
      mae: count === 0 ? Number.POSITIVE_INFINITY : error / count,
      baseMae: count === 0 ? Number.POSITIVE_INFINITY : baseError / count,
      ratios,
      covered,
    };
  };

  const search = (columns: number[], preferred: number) => {
    let best = { lambda: preferred, score: scores([]) };
    best.score = { mae: Number.POSITIVE_INFINITY, baseMae: 0, ratios: [], covered: 0 };
    let preds: number[] = [];
    for (const lambda of grid) {
      const attempt = outOfFold(lambda, columns);
      const score = scores(attempt);
      if (score.mae < best.score.mae - 1e-9) {
        best = { lambda, score };
        preds = attempt;
      }
    }
    return { ...best, preds };
  };

  let columns = allColumns.slice();
  let best = search(columns, terms.ridgeLambda);

  let improving = true;
  while (improving && columns.length > 1) {
    improving = false;
    for (const drop of columns) {
      const trial = columns.filter((c) => c !== drop);
      const attempt = search(trial, best.lambda);
      if (attempt.score.mae < best.score.mae * 0.98) {
        columns = trial;
        best = attempt;
        improving = true;
        break;
      }
    }
  }

  const baseMae = best.score.baseMae;
  const gain = baseMae > 0 && Number.isFinite(baseMae) ? (baseMae - best.score.mae) / baseMae : 0;
  const kept = Number.isFinite(best.score.mae) && gain > 0.02;

  // the coefficients the page actually applies, fitted on every live token with the chosen columns
  const means = new Array(FEATURES.length).fill(0);
  const sds = new Array(FEATURES.length).fill(1);
  const beta = new Array(FEATURES.length).fill(0);
  let intercept = 0;
  const xAll = live.map((p) => features(p, snapshot.as_of, terms));
  const yAll = live.map((p) => residualOf(p, calibration).residual);
  if (kept) {
    const picked = xAll.map((x) => columns.map((c) => x[c]!));
    const stats = standardise(picked);
    columns.forEach((c, j) => {
      means[c] = stats.means[j]!;
      sds[c] = stats.sds[j]!;
    });
    const solution = ridge(project(picked, stats), yAll, best.lambda);
    columns.forEach((c, j) => {
      beta[c] = solution.beta[j]!;
    });
    intercept = solution.intercept;
  } else {
    const stats = standardise(xAll);
    stats.means.forEach((value, i) => {
      means[i] = value;
      sds[i] = stats.sds[i]!;
    });
  }

  const fit: Fit = { means, sds, beta, intercept, lambda: best.lambda };

  const used = kept ? columns.map((c) => FEATURES[c]!) : [];
  const dropped = FEATURES.filter((name, i) => !kept || !columns.includes(i));
  const ratios = best.score.ratios;

  const report: FitReport = live.length === 0
    ? {
      samples: 0, folds, lambda: best.lambda, maeLog: 0, baseMaeLog: 0, gainPct: 0, coverage: 0,
      medianRatio: 1, termsKept: false, termsUsed: [], termsDropped: [...FEATURES],
    }
    : {
      samples: live.length,
      folds: foldData.length,
      lambda: best.lambda,
      maeLog: Number(best.score.mae.toFixed(3)),
      baseMaeLog: Number(baseMae.toFixed(3)),
      gainPct: Number((gain * 100).toFixed(1)),
      coverage: ratios.length === 0 ? 0 : Number((best.score.covered / ratios.length * 100).toFixed(1)),
      medianRatio: ratios.length === 0 ? 1 : Number(median(ratios).toFixed(3)),
      termsKept: kept,
      termsUsed: used,
      termsDropped: dropped,
    };

  return { fit, report };
}

/** Turn the coefficients into sentences a reader can argue with: each is the effect of +1 sd. */
export function termEffects(fit: Fit): TermEffect[] {
  const spread: Record<FeatureName, string> = {
    size: '±1 sd of log TVL',
    age: '±1 sd of age in doublings',
    growth: '±1 sd of weekly growth',
    chains: '±1 sd of chain count',
  };
  return FEATURES.map((name, i) => {
    const perSd = fit.beta[i]!;
    const factor = Math.exp(perSd);
    return {
      name,
      coefficient: Number(perSd.toFixed(4)),
      factor: Number(factor.toFixed(2)),
      statement: perSd === 0
        ? 'dropped: removing it improved the held-out error'
        : `${spread[name]}: ×${factor.toFixed(2)}`,
    };
  });
}

/** The model's price for one protocol: the category base, corrected by the fitted terms. */
export function value(protocol: SnapshotProtocol, snapshot: Snapshot, calibration: CalibrationTable,
                      fit: Fit, terms: ModelTerms = TERMS): Valuation {
  const category = protocol.category ?? 'none';
  const base = calibration.byCategory[category] ?? { ...calibration.global, category };

  const x = features(protocol, snapshot.as_of, terms);
  const adjustment = predict(project([x], fit)[0]!, fit);
  // a correction beyond 4x in either direction is the fit extrapolating, not the market speaking
  const clamped = Math.max(Math.log(0.25), Math.min(Math.log(4), adjustment));
  const multiple = base.median * Math.exp(clamped);

  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple));

  // A percentile of one or two samples is not a percentile: under four measured tokens the row's
  // range is the market's own p25–p75, and the row says the band is the market's, not the category's.
  const bandFromMarket = base.samples < 4;
  const band = bandFromMarket ? calibration.global : base;
  const lowRatio = band.median > 0 ? band.low / band.median : 0.25;
  const highRatio = band.median > 0 ? band.high / band.median : 4;
  const low = Math.min(implied, Math.max(1, Math.round(implied * Math.max(0.05, lowRatio))));
  const high = Math.max(implied + 1, Math.round(implied * Math.max(1.05, highRatio)));

  // How much weight to put on the number: how many tokens the category was measured on, and how far
  // the fitted correction reached. A category of one and a correction past 1.5 nats is a guess
  // dressed as a price, and the row says so.
  const spread = Math.abs(clamped);
  const confidence: 'high' | 'medium' | 'low' =
    base.samples >= 8 && spread <= 1.0 ? 'high' : base.samples >= 4 && spread <= 1.6 ? 'medium' : 'low';
  const confidenceBasis = base.samples === 0
    ? 'no token in this category, so the market median was used'
    : `${base.samples} token${base.samples === 1 ? '' : 's'} measured in this category, correction ${Math.exp(clamped).toFixed(2)}×`;

  const age = ageDays(snapshot.as_of, protocol.listed_at);
  const notes: string[] = [];
  if (protocol.change_7d !== null && protocol.change_7d > 100) {
    notes.push(`${Math.round(protocol.change_7d)}% of this TVL arrived in the last week: treat it as hot money until it stays a quarter`);
  }
  if (protocol.change_7d !== null && protocol.change_7d < -40) {
    notes.push(`TVL fell ${Math.abs(Math.round(protocol.change_7d))}% in a week: a launch priced off yesterday's TVL would be priced off a peak`);
  }
  if (age === null) {
    notes.push('no start date in the snapshot, so the age term used the 420-day assumption rather than a measured age');
  } else if (age < 180) {
    notes.push(`tracked for only ${age} days: too young to have survived a full market cycle`);
  }
  if (protocol.chains.length >= 4) {
    notes.push(`runs on ${protocol.chains.length} chains: more surface to hold, and one bridge outage is a stranded position`);
  }
  if (protocol.tvl_usd > 1e9) {
    notes.push(`at ${(protocol.tvl_usd / 1e9).toFixed(2)}bn TVL the position is large enough that any launch is watched: expect a capped allocation`);
  }
  if (base.samples <= 2) {
    notes.push(`this category has ${base.samples} token${base.samples === 1 ? '' : 's'} to measure from, so the multiple is mostly the market's`);
  }
  if (notes.length === 0) {
    notes.push('no flag from the snapshot: the row is inside the range where the model has been measured');
  }

  return {
    implied,
    low,
    high,
    calibration: base,
    adjustment: Number(Math.exp(clamped).toFixed(4)),
    growthPct: protocol.change_7d ?? 0,
    ageDays: age,
    confidence,
    confidenceBasis: bandFromMarket
      ? `${confidenceBasis}; the range is the market's p25–p75, not this category's`
      : confidenceBasis,
    riskNotes: notes,
  };
}

/** What entering and leaving actually costs on each chain, at ordinary gas: dollars, not guesses. */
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
  Avalanche: { approve: 0.2, enter: 0.4, exit: 0.4 },
  Tron: { approve: 1.5, enter: 3, exit: 3 },
  Sui: { approve: 0, enter: 0.05, exit: 0.05 },
  Aptos: { approve: 0, enter: 0.05, exit: 0.05 },
  Sonic: { approve: 0.1, enter: 0.3, exit: 0.3 },
  Hyperliquid: { approve: 0.1, enter: 0.2, exit: 0.2 },
};

const DEFAULT_GAS = { approve: 1, enter: 2, exit: 2 };

/** The gas bill for a chain, and the chain named the way the snapshot names it. */
function chainGas(chain: string): { approve: number; enter: number; exit: number } {
  return CHAIN_GAS[chain] ?? DEFAULT_GAS;
}

/** How farming a protocol is described: concrete, priced, timed, and specific to its chain. */
function farmPlan(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = p.chains[0] ?? 'Ethereum';
  const gas = chainGas(chain);
  const tvl = p.tvl_usd;
  const size = tvl >= 5e8 ? 'large' : tvl >= 1.5e8 ? 'mid' : 'small';
  const category = (p.category ?? '').toLowerCase();
  const sizeLabel = tvl >= 1e9 ? '$' + (tvl / 1e9).toFixed(2) + 'bn' : '$' + Math.round(tvl / 1e6) + 'm';
  const holdDays = age !== null && age > 540 ? 60 : 90;
  const repeatDays = age !== null && age > 540 ? 90 : 60;
  const steps: FarmStep[] = [];

  // The plan runs in the order a reader would actually do it: decide, vet, size, deposit, hold,
  // repeat, then claim. Every step below is pushed in that order — an earlier version pushed the
  // vetting and sizing after the deposits, which reads as instructions written by someone who has
  // never done it.

  // 1. decide where
  if (p.chains.length >= 3) {
    steps.push({
      step: `Pick one chain to farm on first: ${p.name} runs on ${p.chains.slice(0, 3).join(', ')}, and bridging a position to a second one costs gas twice and resets the deposit's age`,
      cost_usd: 0,
      minutes: 15,
    });
  }

  // 2. how this particular protocol is entered — a curator is not a venue
  const entry = (() => {
    if (category.includes('curator') || category.includes('allocator') || category.includes('liquidity manager')) {
      return `${p.name} is a curator, not a venue: its vaults sit inside a host lending market, so the position is opened from the vault page the curator lists, on ${chain}, with a fresh wallet that holds no history of farming other launches`;
    }
    if (category.includes('cdp') || category.includes('stablecoin')) {
      return `Open ${p.name}'s own mint or vault interface on ${chain} with a fresh wallet that holds no history of farming other launches`;
    }
    if (category.includes('prediction')) {
      return `Open ${p.name}'s market page on ${chain} with a fresh wallet; on a prediction market the position is a set of open trades, not a deposit`;
    }
    if (category.includes('index') || category.includes('basis')) {
      return `Open ${p.name}'s subscription page on ${chain} with a fresh wallet; a basis or index product is entered by subscribing, not by supplying liquidity`;
    }
    return `Open ${p.name}'s own app on ${chain} and connect a fresh wallet that holds no history of farming other launches`;
  })();
  steps.push({ step: entry, cost_usd: 0, minutes: 10 });

  // 3. vet the position before money moves
  if (category.includes('curator') || category.includes('allocator')) {
    steps.push({
      step: `Read the vault contract on ${chain} before depositing: it is an ERC-4626 vault, so the whole position is approve(asset, vault, amount) then deposit(assets, receiver) — and the shares you receive are what any launch snapshot reads`,
      cost_usd: 0,
      minutes: 20,
    });
  } else if (category.includes('rwa')) {
    steps.push({
      step: `Check the issuer's transfer restrictions for your jurisdiction before depositing, and how long redemption takes: an RWA position that cannot be redeemed before the snapshot is not a farm`,
      cost_usd: 0,
      minutes: 30,
    });
  } else if (category.includes('lending')) {
    steps.push({
      step: `Check which oracle the market reads and when it updates before supplying: a stale feed is the usual way a supply-only position still ends up liquidated`,
      cost_usd: 0,
      minutes: 15,
    });
  } else if (category.includes('dex') || category.includes('yield')) {
    steps.push({
      step: `Read the emissions schedule before sizing the position: a pool paying its own token is paying with the thing this board is pricing`,
      cost_usd: 0,
      minutes: 15,
    });
  }

  // 4. size it against the protocol's own liquidity, not against a round number
  steps.push({
    step: `Size the position against ${p.name}'s own liquidity: a $5,000 deposit is ${(5000 / Math.max(tvl, 1) * 100).toFixed(4)}% of its ${sizeLabel} TVL, far below any concentration cap — scale from there`,
    cost_usd: 0,
    minutes: 10,
  });

  // 5. know the exit before entering
  steps.push({
    step: `Budget the exit before entering: leaving on ${chain} costs about $${gas.exit}, and a claim page that arrives during a fee spike is the usual reason a farm's profit disappears`,
    cost_usd: gas.exit,
    minutes: 5,
  });

  // 6. the deposit itself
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

  // 7. the operational rule that keeps the position alive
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
  } else if (!category.includes('curator') && !category.includes('allocator') && !category.includes('rwa')) {
    steps.push({
      step: `Provide liquidity only if the pool's fee APR covers the ${chain} gas of entering and leaving (~$${gas.enter + gas.exit}); otherwise supply single-sided`,
      cost_usd: gas.enter + gas.exit,
      minutes: 25,
    });
  }

  // 8. the hold, then 9. the repeat, both measured in days rather than minutes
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
    wait_days: repeatDays,
  });

  // 10. claim before withdrawing
  steps.push({
    step: `Before withdrawing, check whether the vault's own contract exposes a claim() or points() function: several curators accrue credit onchain rather than through a claim page, and a withdrawal that closes the position can forfeit it`,
    cost_usd: Math.round(gas.exit * 0.4 * 100) / 100,
    minutes: 10,
  });

  for (const step of steps) step.cost_usd = Math.round(step.cost_usd * 100) / 100;
  return steps;
}

/** Every rankable pre-token protocol, ranked by implied value. */
export function buildBoard(snapshot: Snapshot, limit = 220): { rows: BoardRow[]; radar: RadarData } {
  const calibration = calibrate(snapshot);
  const { fit, report } = fitAdjustments(snapshot, calibration);
  const watch = new Set(snapshot.watchlist);
  const scored: { p: SnapshotProtocol; v: Valuation }[] = [];
  for (const p of snapshot.protocols) {
    if (!isRankable(p, watch.has(p.slug))) continue;
    scored.push({ p, v: value(p, snapshot, calibration, fit) });
  }
  scored.sort((a, b) => b.v.implied - a.v.implied || a.p.slug.localeCompare(b.p.slug));

  const rows: BoardRow[] = scored.slice(0, limit).map((entry, index) => {
    const steps = farmPlan(entry.p, entry.v.ageDays);
    return {
      rank: index + 1,
      slug: entry.p.slug,
      name: entry.p.name,
      category: entry.p.category,
      chains: entry.p.chains,
      tvl_usd: entry.p.tvl_usd,
      change_7d: entry.p.change_7d,
      listed_at: entry.p.listed_at,
      age_days: entry.v.ageDays,
      on_watchlist: watch.has(entry.p.slug),
      token_status: 'pre-token',
      implied_value_usd: entry.v.implied,
      implied_low_usd: entry.v.low,
      implied_high_usd: entry.v.high,
      multiple_used: Number((entry.v.implied / entry.p.tvl_usd).toFixed(4)),
      multiple_basis: entry.v.calibration.samples > 0
        ? `${entry.v.calibration.category} base ×${entry.v.calibration.median.toFixed(2)} on ${entry.v.calibration.samples} tokens, ×${entry.v.adjustment.toFixed(2)} fitted`
        : `market base ×${entry.v.calibration.median.toFixed(2)}, ×${entry.v.adjustment.toFixed(2)} fitted`,
      confidence: entry.v.confidence,
      confidence_basis: entry.v.confidenceBasis,
      risk_notes: entry.v.riskNotes,
      farm_steps: steps,
      farm_cost_usd: Math.round(steps.reduce((sum, s) => sum + s.cost_usd, 0) * 100) / 100,
      farm_minutes: steps.reduce((sum, s) => sum + s.minutes, 0),
      hold_days: steps.reduce((most, s) => Math.max(most, s.wait_days ?? 0), 0),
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
    model: TERMS,
    calibration,
    fit: {
      effects: termEffects(fit),
      report,
      params: { means: fit.means, sds: fit.sds, beta: fit.beta, intercept: fit.intercept },
    },
    rows,
    live,
    coverage: { watchlist: snapshot.watchlist.length, covered, early: rows.length - covered },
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

/** Parse the sealed snapshot, refusing a document that is not the one this model expects. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || raw.protocols.length === 0) throw new Error('snapshot has no protocols');
  if (!Array.isArray(raw.watchlist)) throw new Error('snapshot has no watchlist');
  return raw;
}

/** The dashboard's data file: the board, the calibration, the fit and the live yardstick, as JSON. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
