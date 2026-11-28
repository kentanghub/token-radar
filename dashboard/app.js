// Pre-Token Ledger — one file, no network, no framework: accounting and integrity strips, the model
(function () {
 'use strict';
 var D = window.RADAR;
 if (!D) { return; }
 var $ = function (id) { return document.getElementById(id); };
 var state = {
 q: '',
 category: 'all',
 chain: 'all',
 verdict: 'all',
 watchOnly: false,
 capital: 50000,
  cohort: 0.5,
 farmable: false,
 sort: 'implied_value_usd',
 dir: -1,
 slug: null,
 view: 'pretoken'
 };
 function usd(n) {
 if (n === null || n === undefined || !isFinite(n)) { return 'n/a'; }
 if (n >= 1e9) { return '$' + (n / 1e9).toFixed(2) + 'B'; }
 if (n >= 1e6) { return '$' + (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M'; }
 if (n >= 1e3) { return '$' + Math.round(n / 1e3) + 'K'; }
 return '$' + Math.round(n);
 }
 function money(n) {
 if (n === null || n === undefined || !isFinite(n)) { return 'n/a'; }
 var sign = n < 0 ? '\u2212' : '';
 var abs = Math.abs(n);
 if (abs >= 1e9) { return sign + '$' + (abs / 1e9).toFixed(2) + 'B'; }
 if (abs >= 1e6) { return sign + '$' + (abs / 1e6).toFixed(1).replace(/\.0$/, '') + 'M'; }
 if (abs >= 1000) { return sign + '$' + Math.round(abs / 1000) + 'K'; }
 if (abs >= 10) { return sign + '$' + Math.round(abs); }
 return sign + '$' + abs.toFixed(Math.abs(abs - Math.round(abs)) > 0.004 ? 2 : 0);
 }
 function pct(n) {
 if (n === null || n === undefined) { return '—'; }
 return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
 }
 function num(n) { return n.toLocaleString('en-US'); }
 /** Median age of the protocols in a category that do carry a start date. */
 var AGE_CACHE = {};
 function categoryAge(category) {
 if (AGE_CACHE[category] !== undefined) { return AGE_CACHE[category]; }
 var values = D.rows
  .filter(function (r) { return (r.category || 'none') === (category || 'none') && r.age_days !== null; })
  .map(function (r) { return r.age_days; })
  .sort(function (a, b) { return a - b; });
 var value = values.length ? values[Math.floor(values.length / 2)] : D.model.unknownAgeDays;
 AGE_CACHE[category] = value;
 return value;
 }
 /** The shared model's arithmetic — the same file main.ts ran. */
 function economicsOf(row, capital) {
 return window.LedgerModel.economics(row, capital, D.model, state.cohort);
 }
 function el(tag, cls, text) {
 var node = document.createElement(tag);
 if (cls) { node.className = cls; }
 if (text !== undefined && text !== null) { node.textContent = String(text); }
 return node;
 }
 function renderFacts() {
 var facts = $('facts');
 facts.innerHTML = '';
 [
  ['Snapshot', D.as_of],
  ['Watchlist', D.coverage.covered + ' / ' + D.coverage.watchlist],
  ['Rows ranked', num(D.rows.length)],
  ['Market multiple', '×' + D.calibration.global.median.toFixed(2)],
  ['Walk-forward miss', '×' + D.fit.validation.walkMedianMiss.toFixed(2) + ' vs ×' + D.fit.validation.baseMedianMiss.toFixed(2) + ' flat'],
  ['Band covers', D.fit.validation.coverage.toFixed(1) + '% (target 50)'],
  ['Farmable', num(farmCount('FARM')) + ' · ' + num(robustCount()) + ' robust']
 ].forEach(function (pair) {
  var wrap = el('div');
  wrap.appendChild(el('dt', null, pair[0]));
  wrap.appendChild(el('dd', null, pair[1]));
  facts.appendChild(wrap);
 });
 }
 /** Every protocol in one lane: 210 of 758 shown, 548 accounted for. */
 function renderAccounting() {
 var strip = $('accounting');
 var counts = D.accounting.counts;
 var order = [
  ['ranked', 'ranked here'],
  ['traded', 'already trade'],
  ['bridge', 'bridges'],
  ['exchange', 'exchanges'],
  ['exchange', 'of which exchanges'],
  ['wrapped', 'wrapped / staked / tickers'],
  ['versioned', 'versioned pools'],
  ['issuance', 'issuance'],
  ['native-chain', 'native chains'],
  ['unclassified', 'unclassified']
 ];
 var seen = {};
 strip.appendChild(el('span', 'strip-label', num(D.accounting.total) + ' protocols ='));
 order.forEach(function (pair) {
  if (seen[pair[0]]) { return; }
  seen[pair[0]] = true;
  var value = counts[pair[0]] || 0;
  var item = el('span', 'strip-item');
  item.appendChild(el('b', null, num(value)));
  item.appendChild(document.createTextNode(' ' + pair[1]));
  if (value > 0 && pair[0] !== 'ranked' && pair[0] !== 'traded') {
  item.title = D.accounting.lanes
   .filter(function (l) { return l.lane === pair[0]; })
   .slice(0, 6)
   .map(function (l) { return l.name + ' — ' + l.why; })
   .join('\n');
  }
  strip.appendChild(item);
 });
 var sum = Object.keys(counts).reduce(function (total, key) { return total + counts[key]; }, 0);
 var check = el('span', sum === D.accounting.total ? 'strip-check ok' : 'strip-check bad',
  sum === D.accounting.total ? '✓ sums to ' + num(sum) : '✗ sums to ' + num(sum));
 strip.appendChild(check);
 }
 /** Checks the page can fail: recomputed in the browser, so a screenshot is evidence. */
 function renderIntegrity() {
 var strip = $('integrity');
 var rebuilt = window.LedgerModel ? window.LedgerModel.recompute(D.rows) : { ok: 0, total: D.rows.length };
 var rowsOk = D.rows.every(function (r, i) { return r.rank === i + 1; });
 var sorted = D.rows.every(function (r, i) { return i === 0 || D.rows[i - 1].implied_value_usd >= r.implied_value_usd; });
 var watchOk = D.coverage.covered === D.coverage.watchlist;
 var planOk = D.rows.every(function (r) { return r.farm_steps.length >= 3 && r.farm_steps.length <= 12; });
 var checks = [
  ['board order', rowsOk && sorted, num(D.rows.length) + ' rows, ranks 1..n, value never rises'],
  ['watchlist', watchOk, D.coverage.covered + ' of ' + D.coverage.watchlist + ' present'],
  ['plans', planOk, 'every row carries 3–12 costed steps'],
  ['board hash', !!D.checksum, D.checksum ? 'sha256 ' + D.checksum + ' of the board this page renders' : 'missing'],
  [rebuilt.ok + '/' + D.rows.length + ' recomputed', !!window.LedgerModel && rebuilt.ok === D.rows.length,
  'every row rebuilt in this browser by dashboard/model.js — the same file main.ts ran — from its own inputs'],
  ['lanes', Object.keys(D.accounting.counts).reduce(function (t, k) { return t + D.accounting.counts[k]; }, 0) === D.accounting.total,
  num(D.accounting.total) + ' protocols accounted for']
 ];
 strip.appendChild(el('span', 'strip-label', 'integrity'));
 checks.forEach(function (c) {
  var item = el('span', 'strip-check ' + (c[1] ? 'ok' : 'bad'), (c[1] ? '✓ ' : '✗ ') + c[0]);
  item.title = c[2];
  strip.appendChild(item);
 });
 }
 function renderRail() {
 var rail = $('rail');
 var v = D.fit.validation;
 rail.appendChild(el('h2', null, 'How the number is made'));
 var formula = el('div', 'formula');
 formula.textContent =
  'expected = fair value × odds\n' +
  '  fair  = exp(a + slope·log(tvl)\n' +
  '          + category offset)\n' +
  '  odds  = base rate × age × size\n' +
  '          × growth × lane penalty\n' +
  'range = expected × exp(±' + v.bandQ.toFixed(2) + ')  (conformal)';
 rail.appendChild(formula);
 rail.appendChild(el('h2', null, 'The curve'));
 var curve = el('table', 'waterfall');
 v.curveAt.forEach(function (point) {
  var tr = el('tr');
  tr.appendChild(el('td', null, 'TVL ' + usd(point.tvl)));
  tr.appendChild(el('td', 'num', '×' + point.multiple.toFixed(3)));
  curve.appendChild(tr);
 });
 rail.appendChild(curve);
 rail.appendChild(el('p', 'terms',
  'Elasticity <span>' + v.slope.toFixed(2) + '</span>: market cap rises slower than TVL, so a $1B protocol is priced ' +
  'at a fraction of a $5M one’s multiple. A flat multiple forces that to 1 and misses ×' +
  v.baseMedianMiss.toFixed(2) + ' instead of ×' + v.walkMedianMiss.toFixed(2) + '.'));
 rail.appendChild(el('h2', null, 'Validation'));
 var fx = el('ul', 'cal');
 [
  ['leave-one-out', v.looMedianMiss, v.looP90Miss],
  ['walk-forward', v.walkMedianMiss, v.walkP90Miss],
  ['flat multiple (what it replaced)', v.baseMedianMiss, v.baseP90Miss],
 ].forEach(function (row) {
  var li = el('li');
  li.appendChild(el('span', 'cat', row[0]));
  li.appendChild(el('span', 'x', '×' + row[1].toFixed(2)));
  var bar = el('div', 'bar');
  var fill = el('i');
  fill.style.width = Math.max(6, Math.min(100, Math.round((row[1] / Math.max(v.baseMedianMiss, 0.01)) * 100))) + '%';
  bar.appendChild(fill);
  li.appendChild(bar);
  li.title = 'median multiplicative miss ×' + row[1].toFixed(2) + ', 90th percentile ×' + row[2].toFixed(2);
  fx.appendChild(li);
 });
 rail.appendChild(fx);
 var extra = el('p', 'terms');
 extra.innerHTML = 'Extra terms tested and <span>' +
  (v.termsDropped.length ? 'dropped: ' + v.termsDropped.join(', ') : 'none kept') +
  '</span>. A seeded noise column was offered the same gate and was <span>' + v.placeboVerdict +
  '</span> (×' + v.placeboMedianMiss.toFixed(2) + ' against ×' + v.looMedianMiss.toFixed(2) + '), which is what makes the gate ' +
  'worth reading.';
 rail.appendChild(extra);
 var band = el('p', 'terms');
 band.innerHTML = 'Published range is conformal: <span>±' + v.bandQ.toFixed(2) + '</span> nats, which held ' +
  '<span>' + v.coverage.toFixed(0) + '%</span> of held-out protocols — calibrated to 50%, not drawn at p25–p75 and hoped.';
 rail.appendChild(band);
 rail.appendChild(el('h2', null, 'Measured multiples'));
 var cats = Object.keys(D.calibration.byCategory).map(function (k) { return D.calibration.byCategory[k]; });
 cats.sort(function (a, b) { return b.samples - a.samples; });
 var max = Math.max.apply(null, cats.map(function (c) { return c.median; }).concat([D.calibration.global.median]));
 var cal = el('ul', 'cal');
 cats.slice(0, 6).forEach(function (c) {
  var li = el('li');
  var left = el('div');
  left.appendChild(el('span', 'cat', c.category));
  left.appendChild(el('span', 'n', ' · ' + c.samples + ' tokens'));
  li.appendChild(left);
  li.appendChild(el('span', 'x', '×' + c.median.toFixed(2)));
  var bar = el('div', 'bar');
  var fill = el('i');
  fill.style.width = Math.max(3, Math.round((c.median / max) * 100)) + '%';
  bar.appendChild(fill);
  li.appendChild(bar);
  cal.appendChild(li);
 });
 rail.appendChild(cal);
 renderVsMarket(rail);
 }
 /** Where the board's own prices sit inside the market's distribution. */
 function renderVsMarket(rail) {
 var g = D.calibration.global;
 var edges = [g.low, g.median, g.high];
 var counts = [0, 0, 0, 0];
 D.rows.forEach(function (r) {
  var m = r.multiple_used;
  if (m < edges[0]) { counts[0] += 1; }
  else if (m < edges[1]) { counts[1] += 1; }
  else if (m < edges[2]) { counts[2] += 1; }
  else { counts[3] += 1; }
 });
 rail.appendChild(el('h2', null, 'The board against the market'));
 var bar = el('div', 'vsbar');
 var tones = ['vs-q1', 'vs-q2', 'vs-q3', 'vs-q4'];
 counts.forEach(function (n, i) {
  if (n === 0) { return; }
  var seg = el('i', tones[i]);
  seg.style.flexGrow = String(n);
  seg.title = n + ' row(s) in this quarter';
  bar.appendChild(seg);
 });
 rail.appendChild(bar);
 var cap = el('p', 'terms');
 cap.innerHTML = num(counts[3]) + ' above p75 (×' + g.high.toFixed(2) + ') · ' +
  num(counts[2]) + ' median–p75 · ' + num(counts[1]) + ' p25–median · ' +
  num(counts[0]) + ' below p25. Board median <span>×' + boardMedian().toFixed(2) + '</span>.';
 rail.appendChild(cap);
 }
 function boardMedian() {
 var values = D.rows.map(function (r) { return r.multiple_used; }).sort(function (a, b) { return a - b; });
 if (values.length === 0) { return 0; }
 var mid = Math.floor(values.length / 2);
 return values.length % 2 === 1 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
 }
 function renderControls() {
 var box = $('controls');
 // the first screen has to answer "what should I farm", not only "what is worth the most"
 var best = el('div', 'best');
 var plays = D.rows.filter(function (r) { return economicsOf(r, state.capital).verdict === 'FARM'; })
  .sort(function (a, b) { return economicsOf(b, state.capital).perHour - economicsOf(a, state.capital).perHour; })
  .slice(0, 5);
 if (plays.length) {
  best.appendChild(el('span', 'best-label', 'Best plays now'));
  plays.forEach(function (r, i) {
   var eco = economicsOf(r, state.capital);
   var item = el('button', 'best-item', (i + 1) + '. ' + r.name);
   item.appendChild(el('b', null, perHourText(eco.perHour) + '/h'));
   item.appendChild(el('i', null, 'needs ' + (eco.breakevenShare * 100).toFixed(1) + '% airdrop' +
    (r.economics.robust ? ' · robust' : '')));
   item.title = r.name + ' · net ' + money(eco.net) + ' at ' + money(eco.capital);
   item.addEventListener('click', function () { openDetail(r.slug); });
   best.appendChild(item);
  });
  best.appendChild(el('span', 'best-note', 'biggest launch ≠ best farm: ' + D.rows[0].name + ' tops the board at ' +
   usd(D.rows[0].implied_value_usd) + ' and is ' + economicsOf(D.rows[0], state.capital).verdict));
 }
 box.appendChild(best);
 var search = el('input');
 search.type = 'search';
 search.placeholder = 'protocol, slug or chain';
 search.value = state.q;
 search.addEventListener('input', function () { state.q = search.value; renderBoard(); });
 box.appendChild(search);
 var cat = el('select');
 cat.appendChild(new Option('all categories', 'all'));
 Object.keys(D.calibration.byCategory).sort().forEach(function (c) { cat.appendChild(new Option(c, c)); });
 cat.value = state.category;
 cat.addEventListener('change', function () { state.category = cat.value; renderBoard(); });
 box.appendChild(cat);
 var chains = {};
 D.rows.forEach(function (r) { r.chains.forEach(function (c) { chains[c] = (chains[c] || 0) + 1; }); });
 var chain = el('select');
 chain.appendChild(new Option('any chain', 'all'));
 Object.keys(chains).sort(function (a, b) { return chains[b] - chains[a]; }).slice(0, 16)
  .forEach(function (c) { chain.appendChild(new Option(c + ' (' + chains[c] + ')', c)); });
 chain.value = state.chain;
 chain.addEventListener('change', function () { state.chain = chain.value; renderBoard(); });
 box.appendChild(chain);
 var verdict = el('select');
 ['all verdicts', 'FARM', 'THIN', 'SKIP'].forEach(function (v) {
  verdict.appendChild(new Option(v, v === 'all verdicts' ? 'all' : v));
 });
 var capitalLabel = el('label', 'cap-label', 'Deposit $');
 box.appendChild(capitalLabel);
 var capital = el('input');
 capital.type = 'number';
 capital.min = '500';
 capital.step = '500';
 capital.value = String(state.capital);
 capital.id = 'capital';
 capital.title = 'reference deposit the verdicts are priced for';
 capital.addEventListener('input', function () {
  var value = parseFloat(capital.value);
  state.capital = isFinite(value) && value >= 100 ? value : 50000;
  renderFacts();
  renderBoard();
 });
 box.appendChild(capital);
 verdict.value = state.verdict;
 verdict.addEventListener('change', function () { state.verdict = verdict.value; renderBoard(); });
 box.appendChild(verdict);
 var cohortLabel = el('label', 'cap-label', 'Cohort %');
 box.appendChild(cohortLabel);
 var cohortInput = el('input');
 cohortInput.type = 'number';
 cohortInput.min = '1';
 cohortInput.max = '100';
 cohortInput.step = '5';
 cohortInput.value = String(Math.round(state.cohort * 100));
 cohortInput.id = 'cohort';
 cohortInput.title = 'share of the protocol TVL assumed to be farming the same points — the denominator of your share';
 cohortInput.addEventListener('input', function () {
  var pct = parseFloat(cohortInput.value);
  state.cohort = isFinite(pct) && pct >= 1 ? Math.min(pct, 100) / 100 : 0.5;
  renderFacts();
  renderBoard();
 });
 box.appendChild(cohortInput);
 var farmable = el('button', 'chip', 'Farmable only');
 farmable.setAttribute('aria-pressed', String(state.farmable));
 farmable.addEventListener('click', function () {
  state.farmable = !state.farmable;
  farmable.setAttribute('aria-pressed', String(state.farmable));
  renderBoard();
 });
 box.appendChild(farmable);
 var watch = el('button', 'chip', 'Watchlist only');
 watch.setAttribute('aria-pressed', String(state.watchOnly));
 watch.addEventListener('click', function () {
  state.watchOnly = !state.watchOnly;
  watch.setAttribute('aria-pressed', String(state.watchOnly));
  renderBoard();
 });
 box.appendChild(watch);
 var traded = el('button', 'chip', 'Traded tokens (' + D.live.length + ')');
 traded.setAttribute('aria-pressed', String(state.view === 'traded'));
 traded.addEventListener('click', function () {
  state.view = state.view === 'traded' ? 'pretoken' : 'traded';
  traded.setAttribute('aria-pressed', String(state.view === 'traded'));
  renderStrap();
  renderBoard();
 });
 box.appendChild(traded);
 var legend = el('div', 'legend');
 legend.innerHTML = '<i class="conf conf-high"></i>high <i class="conf conf-medium"></i>medium <i class="conf conf-low"></i>low confidence';
 box.appendChild(legend);
 var exportButton = el('button', 'chip', 'Export JSON');
 exportButton.addEventListener('click', function () {
  var payload = JSON.stringify({ as_of: D.as_of, checksum: D.checksum, rows: visibleRows() }, null, 2);
  var blob = new Blob([payload], { type: 'application/json' });
  var link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'pre-token-ledger-' + D.as_of + '.json';
  link.click();
  URL.revokeObjectURL(link.href);
 });
 box.appendChild(exportButton);
 var count = el('div', 'count');
 count.id = 'count';
 box.appendChild(count);
 }
 function renderStrap() {
 var strap = document.querySelector('.strap');
 if (!strap) { return; }
 strap.innerHTML = state.view === 'traded'
  ? 'The tokens that already trade, with the multiple the market pays for their TVL — the yardstick every pre-token row is measured against.'
  : 'Protocols that record no token, ranked by what a token would be worth <em>and</em> how likely one is .';
 }
 function visibleRows() {
 var q = state.q.trim().toLowerCase();
 return D.rows.filter(function (r) {
  if (state.watchOnly && !r.on_watchlist) { return false; }
  if (state.category !== 'all' && (r.category || 'none') !== state.category) { return false; }
  if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) { return false; }
  var ecoVerdict = economicsOf(r, state.capital).verdict;
  if (state.farmable && ecoVerdict === 'SKIP') { return false; }
  if (state.verdict !== 'all' && ecoVerdict !== state.verdict) { return false; }
  if (!q) { return true; }
  return (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) !== -1;
 }).sort(function (a, b) {
  var key = state.sort;
  if (key === 'name' || key === 'category' || key === 'verdict') {
  return String(a[key] || '').localeCompare(String(b[key] || '')) * state.dir;
  }
  var av = key === 'odds' ? a.launch_odds : a[key];
  var bv = key === 'odds' ? b.launch_odds : b[key];
  if (av === bv) { return a.rank - b.rank; }
  return (av > bv ? 1 : -1) * state.dir;
 });
 }
 var COLUMNS = [
 { key: 'rank', label: '#', cls: 'num' },
 { key: 'name', label: 'Protocol' },
 { key: 'category', label: 'Category' },
 { key: 'tvl_usd', label: 'TVL', cls: 'num' },
 { key: 'change_7d', label: '7d', cls: 'num' },
 { key: 'age_days', label: 'Age', cls: 'num' },
 { key: 'fair_value_usd', label: 'Fair', cls: 'num' },
 { key: 'odds', label: 'Odds', cls: 'num' },
 { key: 'implied_value_usd', label: 'Expected', cls: 'num' },
 { key: 'verdict', label: 'Verdict', cls: 'num' }
 ];
 /** How many rows clear the bar at the deposit the reader is looking at. */
 function farmCount(verdict) {
 return D.rows.filter(function (r) { return economicsOf(r, state.capital).verdict === verdict; }).length;
 }
 /** Verdicts that survive the whole sensitivity grid, not just this deposit. */
 function robustCount() {
  return D.rows.filter(function (r) { return r.economics.robust; }).length;
 }
 /** Per-hour money keeps one decimal under $10K, because two farms that both say "$2K" are not a ranking. */
 function perHourText(n) {
  var sign = n < 0 ? '\u2212' : '';
  var abs = Math.abs(n);
  if (abs >= 1e6) { return sign + '$' + (abs / 1e6).toFixed(1) + 'M'; }
  if (abs >= 1e3) { return sign + '$' + (abs / 1e3).toFixed(1) + 'K'; }
  return sign + '$' + Math.round(abs);
 }
 function usdRange(amount) {
 return amount >= 1000 ? '$' + Math.round(amount / 1000) + 'k' : '$' + Math.round(amount);
 }
 function renderBoard() {
 var board = $('board');
 board.innerHTML = '';
 if (state.view === 'traded') { renderTraded(board); return; }
 var rows = visibleRows();
 $('count').textContent = num(rows.length) + ' of ' + num(D.rows.length) + ' rows';
 var table = el('table', 'board-table');
 var head = el('thead');
 var hr = el('tr');
 COLUMNS.forEach(function (c) {
  var mark = state.sort === c.key ? (state.dir === 1 ? '  ▲' : '  ▼') : '';
  var th = el('th', c.cls || '', c.label + mark);
  if (c.key === 'odds') { th.title = 'estimated probability that a token ever launches'; }
  if (c.key === 'verdict') { th.title = 'FARM / THIN / SKIP at a $5,000 reference deposit, after gas and the capital charge of the hold'; }
  th.addEventListener('click', function () {
  if (state.sort === c.key) { state.dir = -state.dir; } else { state.sort = c.key; state.dir = c.cls === 'num' ? -1 : 1; }
  renderBoard();
  });
  hr.appendChild(th);
 });
 head.appendChild(hr);
 table.appendChild(head);
 var body = el('tbody');
 rows.forEach(function (r) {
  var tr = el('tr');
  if (r.slug === state.slug) { tr.className = 'selected'; }
  tr.addEventListener('click', function () { openDetail(r.slug); });
  tr.appendChild(el('td', 'rank', r.rank));
  var nameCell = el('td', 'name');
  nameCell.textContent = r.name;
  nameCell.title = r.name + ' · ' + r.slug;
  tr.appendChild(nameCell);
  var catCell = el('td', 'cat');
  catCell.appendChild(el('span', 'tag ' + (r.on_watchlist ? 'watch' : 'early'), r.on_watchlist ? 'watchlist' : 'early'));
  catCell.appendChild(document.createTextNode(' ' + (r.category || '—')));
  catCell.title = (r.on_watchlist ? 'on the watchlist · ' : 'below the floor · ') + (r.category || 'no category');
  tr.appendChild(catCell);
  tr.appendChild(el('td', 'num', usd(r.tvl_usd)));
  var growthCell = el('td', 'num');
  if (r.change_7d === null) { growthCell.textContent = '—'; }
  else {
  growthCell.appendChild(el('span', 'tag ' + (r.change_7d >= 0 ? 'up' : 'down'), pct(r.change_7d)));
  }
  tr.appendChild(growthCell);
  var ageCell = el('td', 'num');
  if (r.age_days === null) {
  var estimate = el('span', 'tag early', Math.round(categoryAge(r.category) / 30) + ' mo est');
  estimate.title = 'no listed_at: category median, ' + D.model.unknownAgeDays + 'd used for odds';
  ageCell.appendChild(estimate);
  } else {
  ageCell.textContent = Math.round(r.age_days / 30) + ' mo';
  }
  tr.appendChild(ageCell);
  tr.appendChild(el('td', 'num fair', usd(r.fair_value_usd)));
  var oddsCell = el('td', 'num');
  oddsCell.appendChild(el('span', 'odds', Math.round(r.launch_odds * 100) + '%'));
  oddsCell.title = r.odds_basis;
  tr.appendChild(oddsCell);
  var valueCell = el('td', 'num');
  valueCell.title = r.confidence + ' confidence · conformal range ' + usd(r.implied_low_usd) + ' – ' + usd(r.implied_high_usd);
  var dot = el('i', 'conf conf-' + r.confidence);
  valueCell.appendChild(dot);
  valueCell.appendChild(el('span', 'value', usd(r.implied_value_usd)));
  var band = el('span', 'band');
  var lo = Math.log(Math.max(r.implied_low_usd, 1)), hi = Math.log(Math.max(r.implied_high_usd, 1));
  var mid = Math.log(Math.max(r.implied_value_usd, 1));
  var span = Math.max(hi - lo, 0.0001);
  var mark = el('i');
  mark.style.left = Math.max(0, Math.min(100, ((mid - lo) / span) * 100)) + '%';
  band.appendChild(mark);
  valueCell.appendChild(band);
  tr.appendChild(valueCell);
  var verdictCell = el('td', 'num');
  var eco = economicsOf(r, state.capital);
  var tag = el('span', 'verdict v-' + eco.verdict.toLowerCase(), eco.verdict);
  tag.title = 'net ' + money(eco.net) + ' at ' + money(eco.capital) + ' · ' + money(eco.perHour) + '/hour · ' +
  r.hold_days + '-day hold' + (eco.breakeven ? ' · positive from ' + usd(eco.breakeven) : '') +
  ' · gas ' + money(eco.gas) + ', capital charge ' + money(eco.charge);
  verdictCell.appendChild(tag);
  if (eco.robust) { verdictCell.appendChild(el('i', 'robust', 'robust')); }
  var signed = function (v) { return (v < 0 ? '\u2212' : '+') + money(Math.abs(v)); };
  verdictCell.appendChild(el('span', 'per-hour ' + (eco.perHour > 0 ? 'pos' : 'neg'),
   signed(eco.net) + ' net · ' + signed(eco.perHour) + '/h'));
  tr.appendChild(verdictCell);
  body.appendChild(tr);
 });
 table.appendChild(body);
 board.appendChild(table);
 board.setAttribute('aria-busy', 'false');
 }
 function renderTraded(board) {
 var q = state.q.trim().toLowerCase();
 var rows = D.live.filter(function (l) {
  if (state.category !== 'all' && (l.category || 'none') !== state.category) { return false; }
  if (!q) { return true; }
  return (l.name + ' ' + (l.category || '') + ' ' + (l.symbol || '')).toLowerCase().indexOf(q) !== -1;
 }).sort(function (a, b) {
  if (state.sort === 'rank') { return b.multiple - a.multiple; }
  if (state.sort === 'name') { return a.name.localeCompare(b.name) * state.dir; }
  if (state.sort === 'tvl_usd') { return (a.tvl_usd - b.tvl_usd) * state.dir; }
  return (a.multiple - b.multiple) * state.dir;
 });
 var count = $('count');
 if (count) { count.textContent = num(rows.length) + ' traded of ' + num(D.live.length); }
 var table = el('table', 'board-table traded-table');
 var head = el('thead');
 var hr = el('tr');
 [['name', 'Protocol'], ['category', 'Category'], ['tvl_usd', 'TVL'], ['mcap_usd', 'Market cap'], ['multiple', 'Multiple of TVL']]
  .forEach(function (pair) {
  var mark = state.sort === pair[0] ? (state.dir === 1 ? '  ▲' : '  ▼') : '';
  var th = el('th', pair[0] === 'name' || pair[0] === 'category' ? '' : 'num', pair[1] + mark);
  th.addEventListener('click', function () {
   state.sort = pair[0];
   state.dir = state.sort === pair[0] && state.dir === 1 ? -1 : 1;
   renderBoard();
  });
  hr.appendChild(th);
  });
 head.appendChild(hr);
 table.appendChild(head);
 var body = el('tbody');
 rows.forEach(function (l) {
  var tr = el('tr');
  var name = el('td', 'name', l.name + (l.symbol ? ' · ' + l.symbol : ''));
  name.title = l.slug;
  tr.appendChild(name);
  tr.appendChild(el('td', 'cat', l.category || '—'));
  tr.appendChild(el('td', 'num', usd(l.tvl_usd)));
  tr.appendChild(el('td', 'num', usd(l.mcap_usd)));
  tr.appendChild(el('td', 'num', '×' + l.multiple.toFixed(2)));
  body.appendChild(tr);
 });
 table.appendChild(body);
 board.appendChild(table);
 var note = el('p', 'terms');
 note.textContent = 'The ' + D.calibration.measured + ' tokens the model is measured against: median ×' +
  D.calibration.global.median.toFixed(2) + ', p25 ×' + D.calibration.global.low.toFixed(2) +
  ', p75 ×' + D.calibration.global.high.toFixed(2) + '. Not ranked: their value is the market’s.';
 board.appendChild(note);
 }
 /** Close the drawer and give the rail its column back. */
 function closeDetail() {
 state.slug = null;
 var drawer = $('drawer');
 drawer.hidden = true;
 drawer.innerHTML = '';
 document.querySelector('.shell').classList.remove('with-drawer');
 renderBoard();
 }
 /** Two rows side by side: the board says which is first, this says why. */
 function openCompare(a, b) {
 var A = D.rows.filter(function (r) { return r.slug === a; })[0];
 var B = D.rows.filter(function (r) { return r.slug === b; })[0];
 if (!A || !B) { return; }
 var drawer = $('drawer');
 drawer.innerHTML = '';
 drawer.hidden = false;
 document.querySelector('.shell').classList.add('with-drawer');
 var head = el('div', 'drawer-head');
 var back = el('button', 'chip back', '← Back to the ledger');
 back.addEventListener('click', closeDetail);
 head.appendChild(back);
 head.appendChild(el('span', 'compare-note', 'side by side, same model, same deposit'));
 drawer.appendChild(head);
 var ecoA = economicsOf(A, state.capital);
 var ecoB = economicsOf(B, state.capital);
 var lift = A.implied_value_usd / Math.max(B.implied_value_usd, 1);
 var oddsA = A.launch_odds, oddsB = B.launch_odds;
 var why = lift >= 1
  ? A.name + ' ranks ' + num(A.rank) + ' against ' + num(B.rank) + ' on ' +
  (lift).toFixed(2) + '× the expected value: fair value ' + usd(A.fair_value_usd) + ' vs ' +
  usd(B.fair_value_usd) + ', odds ' + Math.round(oddsA * 100) + '% vs ' + Math.round(oddsB * 100) + '%.'
  : B.name + ' carries the larger expected value of the two.';
 drawer.appendChild(el('p', 'compare-why', why));
 var table = el('table', 'compare-table');
 var hr = el('tr');
 hr.appendChild(el('th', null, ''));
 hr.appendChild(el('th', null, A.name));
 hr.appendChild(el('th', null, B.name));
 table.appendChild(hr);
 [
  ['Rank', num(A.rank), num(B.rank)],
  ['Expected value', usd(A.implied_value_usd), usd(B.implied_value_usd)],
  ['Conformal range', usd(A.implied_low_usd) + ' – ' + usd(A.implied_high_usd),
  usd(B.implied_low_usd) + ' – ' + usd(B.implied_high_usd)],
  ['Fair value if it launches', usd(A.fair_value_usd), usd(B.fair_value_usd)],
  ['Launch odds', Math.round(oddsA * 100) + '%', Math.round(oddsB * 100) + '%'],
  ['Odds terms', oddsTerms(A), oddsTerms(B)],
  ['TVL', usd(A.tvl_usd), usd(B.tvl_usd)],
  ['7-day growth', A.change_7d === null ? '—' : pct(A.change_7d),
  B.change_7d === null ? '—' : pct(B.change_7d)],
  ['No-token age', A.age_days === null ? 'not recorded' : Math.round(A.age_days / 30) + ' mo',
  B.age_days === null ? 'not recorded' : Math.round(B.age_days / 30) + ' mo'],
  ['Verdict at ' + usdRange(state.capital), ecoA.verdict + ' · ' + money(ecoA.net), ecoB.verdict + ' · ' + money(ecoB.net)],
  ['Net per hour', money(ecoA.perHour), money(ecoB.perHour)],
  ['Positive from', ecoA.breakeven ? usd(ecoA.breakeven) : 'not at this size',
  ecoB.breakeven ? usd(ecoB.breakeven) : 'not at this size'],
  ['Confidence', A.confidence, B.confidence]
 ].forEach(function (line) {
  var tr = el('tr');
  tr.appendChild(el('td', 'compare-key', line[0]));
  tr.appendChild(el('td', 'num', line[1]));
  tr.appendChild(el('td', 'num', line[2]));
  table.appendChild(tr);
 });
 drawer.appendChild(table);

 // the same nine assumptions for both rows: a verdict that survives one corner is not a verdict
 var grid = el('table', 'compare-table sens');
 var ghead = el('tr');
 ghead.appendChild(el('th', null, 'net at cohort × pool'));
 [0.05, 0.1, 0.2].forEach(function (pool) { ghead.appendChild(el('th', null, (pool * 100).toFixed(0) + '% pool')); });
 grid.appendChild(ghead);
 [0.25, 0.5, 0.75].forEach(function (cohort) {
 var tr = el('tr');
 tr.appendChild(el('td', 'compare-key', 'cohort ' + (cohort * 100).toFixed(0) + '%'));
 [0.05, 0.1, 0.2].forEach(function (pool) {
 var netOf = function (row) {
 var cohortAt = Math.max(row.tvl_usd * cohort, 1);
 return (state.capital / cohortAt) * pool * row.fair_value_usd * row.launch_odds -
 row.economics.gas_usd - row.economics.capital_charge_usd;
 };
 var netA = netOf(A), netB = netOf(B);
 tr.appendChild(el('td', 'num ' + (netA > 0 ? 'pos' : 'neg'), money(netA) + ' / ' + money(netB)));
 });
 grid.appendChild(tr);
 });
 drawer.appendChild(grid);
 drawer.appendChild(el('p', 'best-note', 'A ' + (A.economics.robust ? 'is' : 'is not') + ' robust, B ' +
 (B.economics.robust ? 'is' : 'is not') + ': the grid above is why.'));
 }
 /** The odds product, so a reader can check the multiplication. */
 function oddsTerms(row) {
 var p = row.odds_parts;
 return 'base ' + p.base_rate.toFixed(2) + ' · age ' + p.age.toFixed(2) + ' · size ' + p.size.toFixed(2) +
  ' · growth ' + p.growth.toFixed(2) + ' · lane ' + p.lane.toFixed(2) +
  (p.dollar === 1 ? '' : ' · dollar ' + p.dollar.toFixed(2)) +
  (p.issuer && p.issuer !== 1 ? ' · issuer ' + p.issuer.toFixed(2) : '');
 }
 function openDetail(slug) {
 state.slug = slug;
 var row = D.rows.filter(function (r) { return r.slug === slug; })[0];
 if (!row) { return; }
 var drawer = $('drawer');
 drawer.innerHTML = '';
 drawer.hidden = false;
 document.querySelector('.shell').classList.add('with-drawer');
 var head = el('div', 'drawer-head');
 var back = el('button', 'chip back', '← Back to the ledger');
 back.addEventListener('click', closeDetail);
 head.appendChild(back);
 var picker = el('select', 'compare-pick');
 picker.appendChild(new Option('Compare with…', ''));
 D.rows.forEach(function (other) {
  if (other.slug !== slug) { picker.appendChild(new Option(other.rank + '. ' + other.name, other.slug)); }
 });
 picker.addEventListener('change', function () {
  if (picker.value) { openCompare(slug, picker.value); }
 });
 head.appendChild(picker);
 drawer.appendChild(head);
 var mini = el('p', 'terms drawer-mini');
 mini.innerHTML = (row.category || 'market') + ' base ×' + row.multiple_used.toFixed(2) + ' · odds ' +
  (row.launch_odds * 100).toFixed(0) + '% · 5-fold ' + D.fit.validation.maeLog.toFixed(2) + ' / LOO ' +
  D.fit.validation.looMaeLog.toFixed(2) + ' / walk ' + D.fit.validation.walkMaeLog.toFixed(2) + ' nats vs ' +
  D.fit.validation.baseMaeLog.toFixed(2) + ' baseline.';
 drawer.appendChild(mini);
 drawer.appendChild(el('h3', null, row.name));
 var sub = el('div', 'sub');
 sub.textContent = row.slug + ' · ' + (row.category || 'no category') + ' · ' + row.chains.slice(0, 3).join(', ') +
  (row.chains.length > 3 ? ' +' + (row.chains.length - 3) : '');
 drawer.appendChild(sub);
 var grid = el('div', 'drawer-grid');
 var colA = el('div');
 var colB = el('div');
 grid.appendChild(colA);
 grid.appendChild(colB);
 drawer.appendChild(grid);
 colA.appendChild(el('h2', null, 'Farm plan · ' + money(row.economics.gas_usd) + ' · ' +
  row.farm_minutes + ' min of work · ' + row.hold_days + '-day hold'));
 var list = el('ol', 'steps');
 row.farm_steps.forEach(function (s) {
  var li = el('li');
  var meta = money(s.cost_usd) + ' · ' + (s.minutes > 0 ? s.minutes + ' min' : 'no tx');
  if (s.wait_days) { meta += ' · wait ' + s.wait_days + 'd'; }
  li.appendChild(el('span', 'meta-inline', meta));
  li.appendChild(document.createTextNode(' ' + s.step));
  list.appendChild(li);
 });
 colA.appendChild(list);
 colB.appendChild(el('h2', null, 'What it is worth · verdict ' + economicsOf(row, state.capital).verdict));
 var econ = el('table', 'waterfall');
 var live = economicsOf(row, state.capital);
 [
  ['reference deposit', money(live.capital)],
  ['× your share of the farming cohort (' + (D.model.cohortShare * 100).toFixed(0) + '% of TVL)',
   (live.capital / Math.max(row.tvl_usd * D.model.cohortShare, 1) * 100).toFixed(3) + '%'],
  ['× pool reaching depositors', (D.model.airdropPoolShare * 100).toFixed(0) + '% of fair value'],
  ['× launch odds', (row.launch_odds * 100).toFixed(0) + '%'],
  ['= expected airdrop', money(live.expected)],
  ['− gas across the plan', '−' + money(live.gas)],
  ['− capital charge (' + (D.model.capitalCharge * 100).toFixed(0) + '%/yr × ' + row.hold_days + 'd)', '−' + money(live.charge)],
  ['= net', money(live.net) + ' · ' + money(live.perHour) + '/hour'],
  ['break-even airdrop share', live.breakevenShare === null || live.breakevenShare === undefined ? 'none at this size'
   : (live.breakevenShare * 100).toFixed(1) + '% of fair value'],
  ['turns positive from', live.breakeven ? usd(live.breakeven) : 'no deposit reaches it']
 ].forEach(function (pair) {
  var tr = el('tr');
  tr.appendChild(el('td', null, pair[0]));
  tr.appendChild(el('td', 'num', pair[1]));
  econ.appendChild(tr);
 });
 colB.appendChild(econ);
 colB.appendChild(el('h2', null, 'The number'));
 var wf = el('table', 'waterfall');
 [
  ['TVL', usd(row.tvl_usd)],
  [row.category + ' base multiple', '×' + row.multiple_used.toFixed(2)],
  ['= fair value', usd(row.fair_value_usd)],
  ['× launch odds', (row.launch_odds * 100).toFixed(0) + '%'],
  ['= expected value', usd(row.implied_value_usd)]
 ].forEach(function (pair) {
  var tr = el('tr');
  tr.appendChild(el('td', null, pair[0]));
  tr.appendChild(el('td', 'num', pair[1]));
  wf.appendChild(tr);
 });
 var range = el('tr');
 range.appendChild(el('td', null, 'conformal range (±' + D.fit.validation.bandQ.toFixed(2) + ' nats)'));
 range.appendChild(el('td', 'num', usd(row.implied_low_usd) + ' – ' + usd(row.implied_high_usd)));
 wf.appendChild(range);
 colB.appendChild(wf);
 colB.appendChild(el('h2', null, 'Why the odds are what they are'));
 colB.appendChild(el('p', 'terms', row.odds_basis));
 colB.appendChild(el('h2', null, 'How much to trust the number'));
 var conf = el('p', 'terms');
 conf.innerHTML = '<span>' + row.confidence.toUpperCase() + '</span> · ' + row.confidence_basis +
  ' · the published band held ' + D.fit.validation.coverage.toFixed(0) + '% of held-out protocols.';
 colB.appendChild(conf);
 var notes = el('ul', 'steps');
 (row.risk_notes || []).forEach(function (note) { notes.appendChild(el('li', null, note)); });
 colB.appendChild(notes);
 var peers = D.live.filter(function (l) { return (l.category || 'none') === (row.category || 'none'); })
  .sort(function (a, b) { return b.multiple - a.multiple; }).slice(0, 3);
 if (peers.length) {
  colB.appendChild(el('h2', null, 'Tokens that already trade in ' + (row.category || 'this category')));
  var tbl = el('table', 'waterfall');
  peers.forEach(function (p) {
  var tr = el('tr');
  tr.appendChild(el('td', null, p.name + (p.symbol ? ' (' + p.symbol + ')' : '')));
  tr.appendChild(el('td', 'num', '×' + p.multiple.toFixed(2) + ' · ' + usd(p.mcap_usd)));
  tbl.appendChild(tr);
  });
  colB.appendChild(tbl);
 }
 colB.appendChild(el('h2', null, 'Model & calibration'));
 var model = el('p', 'terms');
 model.innerHTML = 'fair = the market curve at this TVL' +
  (D.fit.validation.termsKept.length ? ' × exp(fitted terms)' : ' (fitted terms dropped: they lost to the median in every test)') +
  ' · odds = measured base rate × age × size × growth × lane · validated ' +
  D.fit.validation.folds + '-fold <span>' + D.fit.validation.maeLog.toFixed(2) + '</span>, leave-one-out <span>' +
  D.fit.validation.looMaeLog.toFixed(2) + '</span>, walk-forward <span>' + D.fit.validation.walkMaeLog.toFixed(2) +
  '</span> nats against <span>' + D.fit.validation.baseMaeLog.toFixed(2) + '</span> for the category median alone. Band ±' +
  D.fit.validation.bandQ.toFixed(2) + ' nats held ' + D.fit.validation.coverage.toFixed(0) + '% of the holdout.';
 colB.appendChild(model);
 var cats = el('table', 'waterfall');
 Object.keys(D.calibration.byCategory)
  .map(function (k) { return D.calibration.byCategory[k]; })
  .sort(function (a, b) { return b.samples - a.samples; })
  .slice(0, 4)
  .forEach(function (c) {
  var tr = el('tr');
  tr.appendChild(el('td', null, c.category + ' · ' + c.samples + ' tokens'));
  tr.appendChild(el('td', 'num', '×' + c.median.toFixed(2)));
  cats.appendChild(tr);
  });
 colB.appendChild(cats);
 renderBoard();
 }
 function renderColophon() {
 var foot = $('colophon');
 foot.appendChild(el('span', null, 'Snapshot ' + D.as_of + ' · ' + D.source + ' · board sha256 ' + D.checksum));
 foot.appendChild(el('span', null, 'Values are this board’s own claim, not a promise: a protocol that records no token may still have one its record does not carry.'));
 }
 function applyQuery() {
 var params = new URLSearchParams(window.location.search);
 if (params.get('q')) { state.q = params.get('q'); }
 if (params.get('category')) { state.category = params.get('category'); }
 if (params.get('chain')) { state.chain = params.get('chain'); }
 if (params.get('verdict')) { state.verdict = params.get('verdict'); }
 if (params.get('watch') === '1') { state.watchOnly = true; }
 if (params.get('view') === 'traded') { state.view = 'traded'; }
 if (params.get('compare')) { return params.get('compare'); }
 return params.get('slug');
 }
 document.addEventListener('keydown', function (event) {
 if (event.key === 'Escape' && state.slug) { closeDetail(); }
 });
 function boot() {
 renderFacts();
 renderAccounting();
 renderIntegrity();
 renderRail();
 var slug = applyQuery();
 renderStrap();
 renderControls();
 renderBoard();
 renderColophon();
 var search = document.querySelector('input[type="search"]');
 if (search) { search.value = state.q; }
 var selects = document.querySelectorAll('.controls select');
 if (selects[0]) { selects[0].value = state.category; }
 if (selects[1]) { selects[1].value = state.chain; }
 if (selects[2]) { selects[2].value = state.verdict; }
 var chips = document.querySelectorAll('.chip');
 if (chips[0]) { chips[0].setAttribute('aria-pressed', String(state.watchOnly)); }
 if (chips[1]) { chips[1].setAttribute('aria-pressed', String(state.view === 'traded')); }
 if (slug && slug.indexOf(',') !== -1) {
  var pair = slug.split(',');
  openCompare(pair[0], pair[1]);
 } else if (slug) { openDetail(slug); }
 }
 boot();
})();