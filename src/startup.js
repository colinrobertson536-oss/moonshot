// Always recheck the provider's active leagues. Seasonal gaps do not change
// the saved selection and never trigger requests for substitute leagues.
(() => {
  'use strict';
  async function load(key, settings, {signal, onCatalog, provider = MoonOdds} = {}) {
    if (!key || !settings.leagues.length || signal?.aborted) return null;
    const catalog = await provider.catalog(key);
    if (signal?.aborted) return null;
    const {active, missing} = MoonPreferences.partition(settings.leagues, catalog);
    onCatalog?.(catalog, active);
    if (!active.length) throw new Error('None of your saved leagues are active right now. Your choices are still saved.');
    if (signal?.aborted) return null;
    const result = await provider.live(key, active, settings.region.split(','), {signal});
    if (signal?.aborted) return null;
    // Even an MMA-only board with no accepted quotes can explain the coverage gaps.
    if (!result.events.length && (!result.mmaCoverage || result.mmaCoverage.failed)) {
      throw new Error(result.warnings[0] || 'No upcoming prices yet for your saved leagues.');
    }
    return {...result, active, missing};
  }

  globalThis.MoonStartup = Object.freeze({load});
})();
