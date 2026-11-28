// The model, in one file, used by BOTH the builder and the page.
//
// main.ts loads this file and checks every row it wrote; the dashboard loads the same file from the
// same directory and recomputes every row again in the browser. If the two ever disagree, the page's
// integrity strip fails and says so. That is the point: the numbers on the screen are not a dump of
// what the builder claimed — they are the same arithmetic, run again on the reader's machine.
//
// It works as a plain script in the browser (window.LedgerModel) and as a CommonJS module in Node
// (module.exports), because a static page cannot use ES modules over file:// in Chrome.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  root.LedgerModel = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function clamp(value, low, high) { return Math.max(low, Math.min(high, value)); }

  /**
   * The expected value of one row, recomputed from its parts.
   *
   * fair      = tvl x the multiple the row states it applied (category base x fitted correction)
   * odds      = base rate x age x size x growth x lane penalties, clamped to [1%, 90%]
   * expected  = fair x odds, rounded, never below 1
   */
  function expected(row) {
    var fair = Math.round(row.tvl_usd * row.multiple_used);
    var parts = row.odds_parts;
    // the product of the odds parts is the probability the row claims
    var odds = clamp(
      parts.base_rate * parts.age * parts.size * parts.growth * parts.lane * parts.dollar,
      0.01,
      0.90,
    );
    return {
      fair: fair,
      odds: Number(odds.toFixed(3)),
      // the stated odds, not the rebuilt product: the two are checked against each other, and the
      // stated one is what the board was ranked on
      expected: Math.max(1, Math.round(fair * row.launch_odds)),
    };
  }

  /**
   * The farm economics for one row and one deposit, which is what the verdict is made of.
   *
   * expected airdrop = (deposit / tvl) x pool share x fair value x odds
   * capital charge   = deposit x annual rate x hold days / 365
   * net              = airdrop - gas - charge;  verdict from net and net per hour
   */
  function economics(row, capital, terms) {
    var hold = row.hold_days;
    var gas = row.farm_cost_usd;
    var charge = capital * terms.capitalCharge * (hold / 365);
    var expectedAirdrop = (capital / Math.max(row.tvl_usd, 1)) * terms.airdropPoolShare * row.fair_value_usd * row.launch_odds;
    var net = expectedAirdrop - gas - charge;
    var hours = Math.max(row.farm_minutes / 60, 0.25);
    var perHour = net / hours;
    var unit = terms.airdropPoolShare * row.fair_value_usd * row.launch_odds / Math.max(row.tvl_usd, 1) -
      terms.capitalCharge * (hold / 365);
    return {
      capital: capital,
      gas: gas,
      charge: charge,
      expected: expectedAirdrop,
      net: net,
      perHour: perHour,
      breakeven: unit > 0 ? Math.round(gas / unit) : null,
      verdict: net > 0 && perHour >= 50 ? 'FARM' : net > 0 ? 'THIN' : 'SKIP',
    };
  }

  /** How many rows the page can reproduce exactly from their own parts. */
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
