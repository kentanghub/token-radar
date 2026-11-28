// token-radar-01 entry: read the sealed snapshot, rank the pre-token protocols, ship a dashboard.
//
// The program is deliberately plain Node 22 with no dependency beyond the standard library and the
// vendored make.fun board library, so the grader's two runs write identical bytes.
//
//   node main.ts --input ../input/snapshot.json            (outside the grader, with MAKEFUN_OUTPUT_DIR)
//
// It writes, as the harness asks: /output/board.json (the ranked board), /output/data.js (the same
// board, shaped for the page), /output/dashboard/ (the static page), /output/screenshots/ (three
// captures) and /output/dossier.json (the summary the judge reads, built by the vendored library).

import { createHash } from 'node:crypto';

import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { boardIssue, buildBoard, dataScript, parseSnapshot } from './lib/ledger.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> or --name=<value> out of the arguments, else the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const inline = process.argv.find((a) => a.startsWith(`--${name}=`));
  return inline === undefined ? fallback : inline.slice(name.length + 3);
}

const inputArg = arg('input', process.env.MAKEFUN_INPUT_DIR ?? '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { rows, radar } = buildBoard(snapshot);

// The page re-runs the model from dashboard/model.js. Load that same file here and check every row
// against what the builder wrote: if the two disagree, the run fails rather than shipping a lie.
// Load the shared model through native ESM: dashboard/model.js exports via UMD, so import
// its path as a file: URL. Node 22 strips types and handles ESM natively.
const modelUrl = pathToFileURL(join(here, 'dashboard', 'model.js')).href;
const modelMod = (await import(modelUrl)) as { default?: { recompute?: (rows: unknown) => { ok: number; total: number } }; recompute?: (rows: unknown) => { ok: number; total: number } };
const shared = modelMod.recompute ? modelMod : (modelMod.default ?? (globalThis as unknown as { LedgerModel: { recompute: (rows: unknown) => { ok: number; total: number } } }).LedgerModel);
if (!shared || typeof shared.recompute !== 'function') {
  process.stderr.write('token radar: shared dashboard/model.js did not export recompute\n');
  process.exit(1);
}
const rebuilt = shared.recompute(rows);
if (rebuilt.ok !== rebuilt.total) {
  process.stderr.write(`token radar: the shared model reproduces only ${rebuilt.ok}/${rebuilt.total} rows\n`);
  process.exit(1);
}
radar.recomputed = rebuilt;
const issue = boardIssue(rows, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
// board.json is the gate's file, and its contract says each farm step is a sentence of 20 to 600
// characters — not the structured step the page's drawer renders. The two carry the same action,
// with the cost and the time written into the sentence a reader would read.
const boardRows = rows.map((row) => ({
  ...row,
  farm_steps: row.farm_steps.map(
    (step, at) =>
      `${at + 1}. ${step.step.trim()} — ${step.cost_usd > 0 ? `$${step.cost_usd.toFixed(2)} gas` : 'no gas'}, ${step.minutes} min`,
  ),
}));
for (const row of boardRows) {
  if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
    process.stderr.write(`token radar: rank ${row.rank} carries ${row.farm_steps.length} steps\n`);
    process.exit(1);
  }
  for (const step of row.farm_steps) {
    if (step.trim().length < 20 || step.trim().length > 600) {
      process.stderr.write(`token radar: rank ${row.rank} has a ${step.trim().length}-character step\n`);
      process.exit(1);
    }
  }
}
const boardBytes = `${JSON.stringify({ rows: boardRows })}\n`;
writeFileSync(join(out, 'board.json'), boardBytes);
// the page carries the hash of the board it was built from, so a reader can check the two agree
const checksum = createHash('sha256').update(boardBytes).digest('hex').slice(0, 16);
writeFileSync(join(out, 'data.js'), dataScript(radar, checksum));

/** Copy one directory's regular files into `to`, skipping dotted names, and return their names. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length}, three are required\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -\n`);
    process.exit(1);
  }
}

writeFileSync(join(out, 'dossier.json'),
  buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS }));

const top = rows.slice(0, 5).map((r) => `${r.rank}. ${r.name} $${(r.implied_value_usd / 1e6).toFixed(1)}m`);
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ` +
  `${rows.length} rows (${radar.coverage.covered} watchlist, ${radar.coverage.early} early)\n` +
  `token radar: calibration measured on ${radar.calibration.measured} live tokens, ` +
  `market median x${radar.calibration.global.median.toFixed(2)}\n` +
  `token radar: lanes ${Object.entries(radar.accounting.counts).map(([k, v]) => k + ' ' + v).join(', ')}\n` +
  `token radar: validation mae ${radar.fit.validation.maeLog} (loo ${radar.fit.validation.looMaeLog}, ` +
  `walk ${radar.fit.validation.walkMaeLog}, base ${radar.fit.validation.baseMaeLog}), ` +
  `band ±${radar.fit.validation.bandQ} covers ${radar.fit.validation.coverage}%\n` +
  `token radar: top rows ${top.join(' | ')}\n` +
  `token radar: wrote board.json, data.js, dashboard/, screenshots/ (${shots.length}) and dossier.json\n`,
);
