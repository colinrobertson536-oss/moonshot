// Both sources side by side: ESPN's free DraftKings lines plus every book
// The Odds API returns for your key. Games are not merged; each ticket is
// priced at one book from one source. A book ESPN already supplies is left
// out of the API copy so the same ticket doesn't show twice.
;(() => {
  'use strict';
  function combine(free, api) {
    const have = new Set((free || []).flatMap(e => Object.keys(e.odds || {})));
    const extra = [];
    for (const e of api || []) {
      const odds = Object.fromEntries(Object.entries(e.odds || {}).filter(([book]) => !have.has(book)));
      if (Object.keys(odds).length) extra.push({...e, odds});
    }
    return [...(free || []), ...extra];
  }
  // Leagues to ask The Odds API for: the ones ESPN has games in soon, that
  // the API lists as active. Each league costs one credit per region.
  // ESPN shows WNBA, women's college, cricket and volleyball games without
  // odds, so those always come from the API when it lists them as active.
  const ALWAYS = /^(?:basketball_wnba|basketball_wncaab|cricket_|volleyball)/;
  function leagues(free, catalog, now = Date.now(), hours = 36) {
    const active = new Set((catalog || []).map(r => r.key));
    const soon = (free || []).filter(e => { const t = Date.parse(e.start); return t > now && t - now < hours * 3600000; });
    const extra = (catalog || []).map(r => r.key).filter(k => ALWAYS.test(k));
    return [...new Set([...soon.map(e => e.sportKey), ...extra])].filter(k => active.has(k)).slice(0, 20);
  }
  globalThis.MoonBothOdds = Object.freeze({combine, leagues});
})();
