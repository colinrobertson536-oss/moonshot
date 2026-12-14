// Keep non-secret provider choices separate from the encrypted desktop key.
(() => {
  'use strict';
  const key = 'moonshot.odds.preferences.v1';
  const areas = Object.freeze({
    us: 'United States', 'us,us2': 'US + additional US books', uk: 'United Kingdom',
    au: 'Australia', eu: 'Europe', ca: 'Canada', de: 'Germany', fr: 'France',
    se: 'Sweden', fi: 'Finland'
  });

  function validLeagues(leagues) {
    if (!Array.isArray(leagues) || leagues.length > 20) return false;
    for (const id of leagues) {
      if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9_]{0,119}$/i.test(id)) return false;
    }
    return new Set(leagues).size === leagues.length;
  }

  function choices(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const { leagues, region, autoLoad } = value;
    if (!validLeagues(leagues) || typeof region !== 'string' || !Object.hasOwn(areas, region) ||
        typeof autoLoad !== 'boolean') return null;
    return { leagues: [...leagues], region, autoLoad };
  }

  function read(storage) {
    // A missing or invalid preference must never select leagues and spend credits.
    try {
      if (storage === undefined) storage = globalThis.localStorage;
      const saved = JSON.parse(storage.getItem(key));
      if (saved && Object.keys(saved).length === 3) {
        const prefs = choices(saved);
        if (prefs) return prefs;
      }
    } catch {}
    return { leagues: [], region: 'us', autoLoad: true };
  }

  function write(storage, preferences) {
    try {
      const prefs = choices(preferences);
      if (!prefs) return false;
      if (storage === undefined) storage = globalThis.localStorage;
      storage.setItem(key, JSON.stringify(prefs));
      return true;
    } catch {
      return false;
    }
  }

  // The provider's catalog only contains active competitions. Keep off-season
  // leagues in preferences so they can resume when the provider lists them again.
  function partition(leagues, catalog) {
    const active = [], missing = [];
    const listed = new Set(Array.isArray(catalog) ? catalog.map(row => row?.key) : []);
    if (validLeagues(leagues)) {
      for (const id of leagues) (listed.has(id) ? active : missing).push(id);
    }
    return { active, missing };
  }

  globalThis.MoonPreferences = Object.freeze({ areas, read, write, partition });
})();
