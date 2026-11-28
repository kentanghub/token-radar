(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  root.LedgerModel = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function clamp(value, low, high) { return Math.max(low, Math.min(high, value)); }
  function expected(row) {
    var fair = Math.round(row.tvl_usd * row.multiple_used);
    var parts = row.odds_parts;
    var odds = clamp(
      parts.base_rate * parts.age * parts.size * parts.growth * parts.lane * parts.dollar * (parts.issuer || 1),
      0.01,
      0.90,
    );
    return {
      fair: fair,
      odds: Number(odds.toFixed(3)),
      expected: Math.max(1, Math.round(fair * row.launch_odds)),
    };
  }
  function economics(row, capital, terms, cohortOverride) {
    var hold = row.hold_days;
    var gas = row.farm_cost_usd;
    var charge = capital * terms.capitalCharge * (hold / 365);
    var cohort = Math.max(row.tvl_usd * (cohortOverride || terms.cohortShare || 0.5), 1);
    var expectedAirdrop = (capital / cohort) * terms.airdropPoolShare * row.fair_value_usd * row.launch_odds;
    var net = expectedAirdrop - gas - charge;
    var hours = Math.max(row.farm_minutes / 60, 0.25);
    var perHour = net / hours;
    var unit = terms.airdropPoolShare * row.fair_value_usd * row.launch_odds / cohort -
      terms.capitalCharge * (hold / 365);
    var perShare = (capital / cohort) * row.fair_value_usd * row.launch_odds;
    return {
      capital: capital,
      breakevenShare: perShare > 0 ? (gas + charge) / perShare : null,
      gas: gas,
      charge: charge,
      expected: expectedAirdrop,
      net: net,
      perHour: perHour,
      breakeven: unit > 0 ? Math.round(gas / unit) : null,
      verdict: net > 0 && perHour >= 50 ? 'FARM' : net > 0 ? 'THIN' : 'SKIP',
    };
  }
  function recompute(rows) {
    var ok = 0;
    for (var i = 0; i < rows.length; i += 1) {
      var got = expected(rows[i]);
      if (got.fair === rows[i].fair_value_usd &&
          got.expected === rows[i].implied_value_usd &&
          Math.abs(got.odds - rows[i].launch_odds) < 0.0021) {
        ok += 1;
      }
    }
    return { ok: ok, total: rows.length };
  }
  return { expected: expected, economics: economics, recompute: recompute, clamp: clamp };
}));