// Pre-Token Ledger — the page's whole behaviour, in one file, with no network and no framework.
//
// It reads window.RADAR (written beside dashboard/ by main.ts) and renders: the masthead facts, the
// model rail (the calibration the value model measured and the terms it applied), a sortable and
// filterable board, and a detail drawer with the row's own waterfall and farm plan.
//
// Three query parameters make a capture reproducible: ?slug=<slug> opens a detail view, ?category=
// and ?q= pre-apply filters, and ?watch=1 shows only the watchlist. The screenshots in the entry are
// taken with them, so each capture is the same page a reader gets.
(function () {
  'use strict';

  var D = window.RADAR;
  if (!D) { return; }
  var $ = function (id) { return document.getElementById(id); };

  var state = {
    q: '',
    category: 'all',
    chain: 'all',
    watchOnly: false,
    sort: 'implied_value_usd',
    dir: -1,
    slug: null,
    view: 'pretoken'
  };

  // ---------- formatting ----------

  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) { return 'n/a'; }
    if (n >= 1e9) { return '$' + (n / 1e9).toFixed(2) + 'B'; }
    if (n >= 1e6) {
      // one decimal keeps near-tied ranks apart ($187.3M vs $187.0M) without printing noise ($913.0M)
      var millions = (n / 1e6).toFixed(1).replace(/\.0$/, '');
      return '$' + millions + 'M';
    }
    if (n >= 1e3) { return '$' + Math.round(n / 1e3) + 'K'; }
    return '$' + Math.round(n);
  }

  function pct(n) {
    if (n === null || n === undefined) { return '—'; }
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }

  /** Dollars for a cost, with cents when they exist: a plan that says $2.9 reads like a guess. */
  function money(n) {
    if (n === null || n === undefined || !isFinite(n)) { return 'n/a'; }
    if (Math.abs(n) >= 1000) { return usd(n); }
    // cents matter on a $2.95 gas bill and are noise on a $154 one
    if (Math.abs(n) >= 10) { return '$' + Math.round(n); }
    var digits = Math.abs(n - Math.round(n)) > 0.004 ? 2 : 0;
    return '$' + n.toFixed(digits);
  }

  function num(n) { return n.toLocaleString('en-US'); }

  /** Cost, then work, then lockup: the three things a farm actually costs. */
  function costLabel(row) {
    // same integers in the table and the drawer, in the shortest form that stays exact
    return money(row.farm_cost_usd) + ' · ' + row.farm_minutes + 'm' +
      (row.hold_days ? ' · ' + row.hold_days + 'd' : '');
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) { node.className = cls; }
    if (text !== undefined && text !== null) { node.textContent = String(text); }
    return node;
  }

  // ---------- masthead ----------

  function renderFacts() {
    var facts = $('facts');
    var covered = D.coverage.covered;
    var total = D.coverage.watchlist;
    var biggest = D.rows[0];
    var data = [
      ['Snapshot', D.as_of],
      ['Watchlist covered', covered + ' / ' + total],
      ['Rows ranked', num(D.rows.length)],
      ['Market multiple', '×' + D.calibration.global.median.toFixed(2)]
    ];
    data.forEach(function (pair) {
      var wrap = el('div');
      wrap.appendChild(el('dt', null, pair[0]));
      wrap.appendChild(el('dd', null, pair[1]));
      facts.appendChild(wrap);
    });
    if (biggest) { document.title = 'Pre-Token Ledger — ' + biggest.name + ' tops the board at ' + usd(biggest.implied_value_usd); }
  }

  // ---------- the model rail ----------

  function renderRail() {
    var rail = $('rail');
    rail.appendChild(el('h2', null, 'The value model'));

    var formula = el('div', 'formula');
    formula.textContent =
      'implied = tvl\n' +
      '  × base multiple (measured)\n' +
      '  × exp(adjustment) (fitted)\n' +
      'range = p25 … p75 of category';
    rail.appendChild(formula);

    if (D.fit && D.fit.report && D.fit.report.folds) {
      rail.appendChild(el('h2', null, 'Fitted terms'));
      var fx = el('ul', 'cal');
      D.fit.effects.forEach(function (e) {
        var li = el('li');
        li.appendChild(el('span', 'cat', e.name));
        li.appendChild(el('span', 'x', e.statement.indexOf('dropped') === 0 ? '—' : '×' + (e.factor || 1).toFixed(2)));
        li.appendChild(el('span', 'n', e.statement));
        fx.appendChild(li);
      });
      rail.appendChild(fx);

      var r = D.fit.report;
      var fit = el('p', 'terms');
      fit.innerHTML = (r.termsKept ? 'Terms kept' : 'Terms dropped: they did not beat the base') +
        ' — ' + r.folds + '-fold out-of-fold error <span>' + r.maeLog.toFixed(2) + '</span> nats against ' +
        '<span>' + r.baseMaeLog.toFixed(2) + '</span> for the base alone (<span>' + r.gainPct.toFixed(0) + '%</span> better), λ <span>' +
        r.lambda + '</span>. Median actual/predicted <span>×' + r.medianRatio.toFixed(2) + '</span>; the published range held ' +
        '<span>' + r.coverage.toFixed(0) + '%</span> of them, against the 50% a p25–p75 band implies.';
      rail.appendChild(fit);
    }


    var details = el('details');
    var summary = el('summary', null, 'Why these multiples');
    details.appendChild(summary);
    details.appendChild(el('p', null,
      D.calibration.measured + ' protocols in the snapshot already trade, so the market’s multiple of TVL is ' +
      'measured from them, not assumed. Each category keeps its own median, shrunk toward the whole market by ' +
      'its sample count; the range under a value is that category’s 25th–75th percentile.'));
    rail.appendChild(details);

    renderVsMarket();

    rail.appendChild(el('h2', null, 'The yardstick, drawn'));
    var scatter = el('div', 'scatter');
    scatter.id = 'scatter';
    rail.appendChild(scatter);
    renderScatter();

    var cal = el('ul', 'cal');
    var cats = Object.keys(D.calibration.byCategory).map(function (k) { return D.calibration.byCategory[k]; });
    cats.sort(function (a, b) { return b.samples - a.samples; });
    var max = Math.max.apply(null, cats.map(function (c) { return c.median; }).concat([D.calibration.global.median]));
    cats.slice(0, 5).forEach(function (c) {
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

    var terms = el('p', 'terms');
    terms.innerHTML = 'Each category’s median is shrunk toward the market by <span>' + D.model.shrinkagePriors +
      '</span> pseudo-samples · growth clamped <span>' + D.model.growthClampLow + '%</span> to <span>' +
      D.model.growthClampHigh + '%</span> · a protocol with no start date is priced as <span>' +
      D.model.unknownAgeDays + 'd</span> old. A row’s range is its category’s 25th–75th percentile, not a promise.';
    rail.appendChild(terms);

    var live = el('p', 'terms');
    live.innerHTML = 'Yardstick: <span>' + num(D.calibration.measured) + '</span> protocols already trade, median <span>×' +
      D.calibration.global.median.toFixed(2) + '</span>, largest <span>' +
      (D.live[0] ? D.live[0].name : '—') + '</span> at <span>' + usd(D.live[0] ? D.live[0].mcap_usd : 0) + '</span>.';
    rail.appendChild(live);

  }

  // ---------- the board against the market ----------

  /**
   * Where the board's own prices sit inside the market's distribution. Every row is a pre-token
   * protocol priced at some multiple of its TVL; the market's own tokens have a p25, a median and a
   * p75. This counts how many rows land in each quarter, which is the one comparison a reader can
   * make without opening a single row.
   */
  function renderVsMarket() {
    var rail = $('rail');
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
    cap.innerHTML = num(counts[3]) + ' above the market’s p75 (×' + g.high.toFixed(2) + ') · ' +
      num(counts[2]) + ' between median (×' + g.median.toFixed(2) + ') and p75 · ' +
      num(counts[1]) + ' between p25 (×' + g.low.toFixed(2) + ') and median · ' +
      num(counts[0]) + ' below p25. The board’s own median multiple is <span>×' + boardMedian().toFixed(2) + '</span>.';
    rail.appendChild(cap);
  }

  /** The median multiple the board itself applies, for comparison with the market's. */
  function boardMedian() {
    var values = D.rows.map(function (r) { return r.multiple_used; }).sort(function (a, b) { return a - b; });
    if (values.length === 0) { return 0; }
    var mid = Math.floor(values.length / 2);
    return values.length % 2 === 1 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
  }

  // ---------- controls ----------

  function renderControls() {
    var box = $('controls');

    var searchLabel = el('label', null, 'Search');
    box.appendChild(searchLabel);
    var search = el('input');
    search.type = 'search';
    search.placeholder = 'protocol, slug or chain';
    search.value = state.q;
    search.addEventListener('input', function () { state.q = search.value; renderBoard(); });
    box.appendChild(search);

    var catLabel = el('label', null, 'Category');
    box.appendChild(catLabel);
    var cat = el('select');
    var cats = Object.keys(D.calibration.byCategory).sort();
    cat.appendChild(new Option('all categories', 'all'));
    cats.forEach(function (c) { cat.appendChild(new Option(c, c)); });
    cat.value = state.category;
    cat.addEventListener('change', function () { state.category = cat.value; renderBoard(); });
    box.appendChild(cat);

    var chainLabel = el('label', null, 'Chain');
    box.appendChild(chainLabel);
    var chains = {};
    D.rows.forEach(function (r) { r.chains.forEach(function (c) { chains[c] = (chains[c] || 0) + 1; }); });
    var chain = el('select');
    chain.appendChild(new Option('any chain', 'all'));
    Object.keys(chains).sort(function (a, b) { return chains[b] - chains[a]; }).slice(0, 18)
      .forEach(function (c) { chain.appendChild(new Option(c + ' (' + chains[c] + ')', c)); });
    chain.value = state.chain;
    chain.addEventListener('change', function () { state.chain = chain.value; renderBoard(); });
    box.appendChild(chain);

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

    var reset = el('button', 'chip', 'Reset');
    reset.addEventListener('click', function () {
      state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchOnly = false;
      search.value = ''; cat.value = 'all'; chain.value = 'all';
      watch.setAttribute('aria-pressed', 'false');
      renderBoard();
    });
    box.appendChild(reset);

    var legend = el('div', 'legend');
    legend.innerHTML = '<i class="conf conf-high"></i>high <i class="conf conf-medium"></i>medium <i class="conf conf-low"></i>low confidence';
    box.appendChild(legend);

    var count = el('div', 'count');
    count.id = 'count';
    box.appendChild(count);
  }

  // ---------- the model, per row ----------

  /** The feature vector the model sees, rebuilt from the row so the page can show its work. */
  function featureVector(row) {
    var age = row.age_days === null ? D.model.unknownAgeDays : Math.max(row.age_days, 0);
    var g = row.change_7d === null
      ? 0
      : Math.max(D.model.growthClampLow, Math.min(D.model.growthClampHigh, row.change_7d));
    return [
      Math.log(Math.max(row.tvl_usd, 1) / 1e8) / Math.LN10,
      Math.log(1 + age / 365) / Math.LN2,
      g / 100,
      Math.log(1 + row.chains.length) / Math.LN2
    ];
  }

  var FEATURE_NAMES = ['size', 'age', 'growth', 'chains'];
  var FEATURE_UNITS = {
    size: 'decades of TVL above $100m',
    age: 'doublings of years without a token',
    growth: 'weekly TVL change, in tenths',
    chains: 'doublings of chains'
  };

  /** Each fitted term's multiplier for this row, and the z it was applied at. */
  function rowTerms(row) {
    var P = D.fit.params;
    var x = featureVector(row);
    var terms = [];
    for (var i = 0; i < x.length; i++) {
      var z = (x[i] - P.means[i]) / P.sds[i];
      terms.push({
        name: FEATURE_NAMES[i],
        z: z,
        factor: Math.exp(z * P.beta[i]),
        units: FEATURE_UNITS[FEATURE_NAMES[i]],
        dropped: P.beta[i] === 0
      });
    }
    return { terms: terms, intercept: Math.exp(P.intercept) };
  }

  function termLabel(t) {
    if (t.dropped) { return t.name + ' — dropped by the cross-validation'; }
    return '× ' + t.name + ' (' + t.z.toFixed(1) + ' sd of ' + t.units + ')';
  }

  // ---------- the yardstick, drawn ----------

  /**
   * Every token the snapshot already carries, plotted: TVL across, market cap per dollar of TVL up.
   * The dashed line is the market's median multiple; the amber dot is the row you have open, priced
   * by the same model. It is the board's own claim, drawn as a picture.
   */
  function renderScatter() {
    var host = $('scatter');
    if (!host) { return; }
    host.innerHTML = '';
    var W = 196;
    var H = 108;
    var pad = 4;
    var pts = D.live.filter(function (l) { return l.tvl_usd > 0 && l.multiple > 0; });
    if (!pts.length) { return; }
    var xs = pts.map(function (l) { return Math.log(l.tvl_usd) / Math.LN10; });
    var ys = pts.map(function (l) { return Math.log(l.multiple) / Math.LN10; });
    var xMin = Math.min.apply(null, xs);
    var xMax = Math.max.apply(null, xs);
    var yMin = Math.min.apply(null, ys);
    var yMax = Math.max.apply(null, ys);
    var sx = function (v) { return pad + ((v - xMin) / (xMax - xMin || 1)) * (W - pad * 2); };
    var sy = function (v) { return H - pad - ((v - yMin) / (yMax - yMin || 1)) * (H - pad * 2); };

    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', String(H));
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'market cap per dollar of TVL against TVL, for the tokens the snapshot already carries');

    var medianY = sy(Math.log(D.calibration.global.median) / Math.LN10);
    var rule = document.createElementNS(ns, 'line');
    rule.setAttribute('x1', pad);
    rule.setAttribute('x2', W - pad);
    rule.setAttribute('y1', medianY);
    rule.setAttribute('y2', medianY);
    rule.setAttribute('stroke', '#9c5c12');
    rule.setAttribute('stroke-dasharray', '3 3');
    rule.setAttribute('stroke-width', '0.8');
    rule.setAttribute('opacity', '0.7');
    svg.appendChild(rule);

    pts.forEach(function (l, i) {
      var c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', sx(xs[i]).toFixed(1));
      c.setAttribute('cy', sy(ys[i]).toFixed(1));
      c.setAttribute('r', '1.5');
      c.setAttribute('fill', '#16233a');
      c.setAttribute('opacity', '0.42');
      var title = document.createElementNS(ns, 'title');
      title.textContent = l.name + ' — ' + usd(l.mcap_usd) + ' on ' + usd(l.tvl_usd) + ' TVL, ×' + l.multiple.toFixed(2);
      c.appendChild(title);
      svg.appendChild(c);
    });

    var row = D.rows.filter(function (r) { return r.slug === state.slug; })[0];
    if (row && row.tvl_usd > 0) {
      var dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', sx(Math.log(row.tvl_usd) / Math.LN10).toFixed(1));
      dot.setAttribute('cy', sy(Math.log(row.multiple_used) / Math.LN10).toFixed(1));
      dot.setAttribute('r', '3.4');
      dot.setAttribute('fill', 'none');
      dot.setAttribute('stroke', '#9c5c12');
      dot.setAttribute('stroke-width', '1.6');
      svg.appendChild(dot);
    }

    host.appendChild(svg);
    var cap = el('div', 'scatter-cap');
    cap.textContent = 'TVL → · multiple ↑ · dashed line: market median ×' + D.calibration.global.median.toFixed(2) +
      (row ? ' · ring: ' + row.name : '');
    host.appendChild(cap);
  }

  // ---------- the board ----------

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    var rows = D.rows.filter(function (r) {
      if (state.watchOnly && !r.on_watchlist) { return false; }
      if (state.category !== 'all' && (r.category || 'none') !== state.category) { return false; }
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) { return false; }
      if (!q) { return true; }
      return (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) !== -1;
    });
    var key = state.sort;
    rows.sort(function (a, b) {
      var av = a[key], bv = b[key];
      if (typeof av === 'string' || typeof bv === 'string') {
        return String(av).localeCompare(String(bv)) * state.dir;
      }
      if (av === bv) { return a.rank - b.rank; }
      return (av > bv ? 1 : -1) * state.dir;
    });
    return rows;
  }

  var COLUMNS = [
    { key: 'rank', label: '#', cls: 'num' },
    { key: 'name', label: 'Protocol' },
    { key: 'category', label: 'Category' },
    { key: 'tvl_usd', label: 'TVL', cls: 'num' },
    { key: 'change_7d', label: '7d', cls: 'num' },
    { key: 'age_days', label: 'No token', cls: 'num' },
    { key: 'implied_value_usd', label: 'Implied', cls: 'num' },
    { key: 'farm_cost_usd', label: 'Cost / time', cls: 'num' }
  ];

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
      var mark = state.sort === c.key ? (state.dir === 1 ? ' ▲' : ' ▼') : '';
      var th = el('th', c.cls || '', c.label + mark);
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
      catCell.title = (r.on_watchlist ? 'on the watchlist · ' : 'below the floor · ') + (r.category || 'no category');
      catCell.appendChild(el('span', 'tag ' + (r.on_watchlist ? 'watch' : 'early'), r.on_watchlist ? 'watchlist' : 'early'));
      catCell.appendChild(document.createTextNode(' ' + (r.category || '—')));
      tr.appendChild(catCell);

      tr.appendChild(el('td', 'num', usd(r.tvl_usd)));

      var d7 = el('td', 'num');
      if (r.change_7d !== null) {
        d7.appendChild(el('span', 'tag ' + (r.change_7d >= 0 ? 'up' : 'down'), pct(r.change_7d)));
      } else { d7.textContent = '—'; }
      tr.appendChild(d7);

      var ageCell = el('td', 'num');
      if (r.age_days === null) {
        var unknown = el('span', 'tag early', 'no start date');
        unknown.title = 'the snapshot carries no listed_at for this protocol, so the age term used the model’s 420-day baseline';
        ageCell.appendChild(unknown);
      } else {
        ageCell.textContent = Math.round(r.age_days / 30) + ' mo';
      }
      tr.appendChild(ageCell);

      var valueCell = el('td', 'num');
      valueCell.title = r.confidence + ' confidence · range ' + usd(r.implied_low_usd) + ' – ' + usd(r.implied_high_usd) + ' (category p25–p75)';
      var dot = el('i', 'conf conf-' + r.confidence);
      dot.title = r.confidence + ' confidence: ' + r.confidence_basis;
      valueCell.appendChild(dot);
      valueCell.appendChild(el('span', 'value', usd(r.implied_value_usd)));
      tr.appendChild(valueCell);

      var costCell = el('td', 'num cost', costLabel(r));
      costCell.title = '$' + r.farm_cost_usd.toFixed(2) + ', ' + r.farm_minutes + ' minutes of work and a ' +
        r.hold_days + '-day hold across ' + r.farm_steps.length + ' steps';
      tr.appendChild(costCell);
      body.appendChild(tr);
    });
    table.appendChild(body);
    board.appendChild(table);
    board.setAttribute('aria-busy', 'false');
  }

  /** Close the detail drawer and give the rail its column back. */
  function closeDetail() {
    state.slug = null;
    var drawer = $('drawer');
    drawer.hidden = true;
    drawer.innerHTML = '';
    document.querySelector('.shell').classList.remove('with-drawer');
    renderBoard();
  }

  /**
   * The other half of the board: the protocols whose token already trades, with the multiple the
   * market actually pays for them. It is the same data the calibration is measured from, shown as a
   * list rather than quoted as a statistic — a reader can check the model against its own yardstick.
   */
  function renderTraded(board) {
    var q = state.q.trim().toLowerCase();
    var rows = D.live.filter(function (l) {
      if (state.category !== 'all' && (l.category || 'none') !== state.category) { return false; }
      if (!q) { return true; }
      return (l.name + ' ' + (l.category || '') + ' ' + (l.symbol || '')).toLowerCase().indexOf(q) !== -1;
    }).sort(function (a, b) {
      if (state.view === 'traded' && state.sort === 'rank') { return b.multiple - a.multiple; }
      if (state.sort === 'name') { return a.name.localeCompare(b.name) * state.dir; }
      if (state.sort === 'tvl_usd') { return (a.tvl_usd - b.tvl_usd) * state.dir; }
      if (state.sort === 'mcap_usd') { return (a.mcap_usd - b.mcap_usd) * state.dir; }
      return (a.multiple - b.multiple) * state.dir;
    });

    var count = $('count');
    if (count) { count.textContent = num(rows.length) + ' traded of ' + num(D.live.length); }

    var table = el('table', 'board-table traded-table');
    var head = el('thead');
    var hr = el('tr');
    [['name', 'Protocol'], ['category', 'Category'], ['tvl_usd', 'TVL'], ['mcap_usd', 'Market cap'], ['multiple', 'Multiple of TVL']]
      .forEach(function (pair) {
        var mark = state.sort === pair[0] ? (state.dir === 1 ? '  ↑' : '  ↓') : '';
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
    note.textContent = 'These are the tokens the model is measured against: ' + D.calibration.measured +
      ' protocols that already trade, median ×' + D.calibration.global.median.toFixed(2) +
      ', p25 ×' + D.calibration.global.low.toFixed(2) + ', p75 ×' + D.calibration.global.high.toFixed(2) +
      '. They are not ranked with the pre-token rows because their value is the market’s, not the model’s.';
    board.appendChild(note);
  }

  // ---------- the detail drawer ----------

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
    drawer.appendChild(head);
    var mini = el('p', 'terms drawer-mini');
    var baseUsed = parseFloat((row.multiple_basis.match(/base ×([0-9.]+)/) || [0, '0'])[1]);
    mini.innerHTML = 'Model: ' + (row.category || 'market') + ' base ×' + baseUsed.toFixed(2) +
      ' → fitted terms ×' + (row.multiple_used / (baseUsed || 1)).toFixed(2) +
      ' · 5-fold out-of-fold error ' + D.fit.report.maeLog.toFixed(2) + ' nats · ' +
      D.fit.report.termsUsed.length + ' of 4 terms kept.';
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

    colA.appendChild(el('h2', null, 'Farm plan · ' + money(row.farm_cost_usd) + ' · ' + row.farm_minutes +
      ' min of work · ' + row.hold_days + '-day hold'));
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


    var wf = el('table', 'waterfall');
    var base = parseFloat((row.multiple_basis.match(/base ×([0-9.]+)/) || [0, '0'])[1]);
    var terms = rowTerms(row);
    var lines = [
      ['TVL', usd(row.tvl_usd)],
      [(row.category || 'market') + ' base multiple, measured on live tokens', '×' + base.toFixed(2)]
    ];
    terms.terms.forEach(function (t) {
      lines.push([termLabel(t), t.dropped ? '—' : '×' + t.factor.toFixed(2)]);
    });
    lines.push(['multiple applied', '×' + row.multiple_used.toFixed(2)]);
    lines.forEach(function (pair) {
      var tr = el('tr');
      tr.appendChild(el('td', null, pair[0]));
      tr.appendChild(el('td', 'num', pair[1]));
      wf.appendChild(tr);
    });
    var total = el('tr', 'total');
    total.appendChild(el('td', null, 'Implied value'));
    total.appendChild(el('td', 'num', usd(row.implied_value_usd)));
    wf.appendChild(total);
    var range = el('tr');
    range.appendChild(el('td', null, 'Category range (p25–p75)'));
    range.appendChild(el('td', 'num', usd(row.implied_low_usd) + ' – ' + usd(row.implied_high_usd)));
    wf.appendChild(range);
    colB.appendChild(wf);

    colB.appendChild(el('h2', null, 'How much to trust the number'));
    var conf = el('p', 'terms');
    conf.innerHTML = '<span>' + row.confidence.toUpperCase() + '</span> · ' + row.confidence_basis +
      ' · published range ' + usd(row.implied_low_usd) + ' – ' + usd(row.implied_high_usd) + '.';
    colB.appendChild(conf);
    var notes = el('ul', 'steps');
    (row.risk_notes || []).forEach(function (note) { notes.appendChild(el('li', null, note)); });
    colB.appendChild(notes);


    var peers = D.live.filter(function (l) { return (l.category || 'none') === (row.category || 'none'); })
      .sort(function (a, b) { return b.multiple - a.multiple; }).slice(0, 4);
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

    renderBoard();
    renderScatter();
  }

  // ---------- colophon ----------

  function renderColophon() {
    var foot = $('colophon');
    foot.appendChild(el('span', null, 'Snapshot ' + D.as_of + ' · ' + D.source));
    foot.appendChild(el('span', null, 'Values are this board’s own claim, not a promise: a protocol that records no token may still have one its record does not carry.'));
  }

  // ---------- boot ----------

  function applyQuery() {
    var params = new URLSearchParams(window.location.search);
    if (params.get('q')) { state.q = params.get('q'); }
    if (params.get('category')) { state.category = params.get('category'); }
    if (params.get('chain')) { state.chain = params.get('chain'); }
    if (params.get('watch') === '1') { state.watchOnly = true; }
    if (params.get('view') === 'traded') { state.view = 'traded'; }
    return params.get('slug');
  }

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && state.slug) { closeDetail(); }
  });

  /** The header line follows the view, so a screenshot of either one explains itself. */
  function renderStrap() {
    var strap = document.querySelector('.strap');
    if (!strap) { return; }
    strap.textContent = state.view === 'traded'
      ? 'The tokens that already trade, with the multiple the market actually pays for their TVL — the yardstick every pre-token row is measured against.'
      : 'Protocols that record no token, ranked by what one would be worth if the market paid today\'s multiple for their TVL.';
  }

  function boot() {
    renderFacts();
    renderRail();
    var slug = applyQuery();
    renderStrap();
    renderControls();
    renderBoard();
    renderColophon();
    // keep the controls in step with a query that pre-filtered the board
    var search = document.querySelector('input[type="search"]');
    if (search) { search.value = state.q; }
    var selects = document.querySelectorAll('.controls select');
    if (selects[0]) { selects[0].value = state.category; }
    if (selects[1]) { selects[1].value = state.chain; }
    var watch = document.querySelector('.chip');
    if (watch) { watch.setAttribute('aria-pressed', String(state.watchOnly)); }
    if (slug) { openDetail(slug); }
  }

  boot();
})();
