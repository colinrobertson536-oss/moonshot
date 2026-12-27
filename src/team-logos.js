// Team logos next to team names. Logo links are learned from the ESPN
// scoreboards the app already loads, for every team on the board, and the
// desktop app downloads and keeps them. Which teams are on a ticket is never
// sent anywhere. Outside the desktop app no logos are shown.
;(() => {
  'use strict';
  const store = 'moonshot.logos.v1';
  const LOGO = /^https:\/\/a\.espncdn\.com\/i\/teamlogos\/[a-z0-9-]{2,24}\/500\/(?:scoreboard\/)?[a-z0-9_-]{1,40}\.png$/;
  const DATA = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
  let links = {};
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(store) || '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      for (const [k, v] of Object.entries(saved)) if (typeof k === 'string' && LOGO.test(v)) links[k] = v;
    }
  } catch {}
  const images = new Map(), asked = new Set(), waiting = new Set(), listeners = [];
  let timer = null, dirty = false;

  const key = (sportKey, name) => String(sportKey) + '|' +
    (globalThis.MoonScoreboard ? MoonScoreboard.name(String(name), sportKey) : String(name).toLowerCase().trim());

  function want(url) {
    if (images.has(url) || asked.has(url)) return;
    waiting.add(url);
    clearTimeout(timer);
    timer = setTimeout(flush, 250);
  }

  async function flush() {
    if (dirty) {
      dirty = false;
      try { localStorage.setItem(store, JSON.stringify(links)); } catch {}
    }
    if (typeof globalThis.moonLogos !== 'function' || !waiting.size) return;
    const list = [...waiting];
    waiting.clear();
    list.forEach(url => asked.add(url));
    try {
      const found = await globalThis.moonLogos(list);
      let added = 0;
      for (const [url, data] of Object.entries(found || {})) {
        if (list.includes(url) && typeof data === 'string' && data.length < 300000 && DATA.test(data)) { images.set(url, data); added++; }
      }
      if (added) listeners.forEach(fn => { try { fn(); } catch {} });
    } catch {}
  }

  // Every competitor on a scoreboard, so the request never singles out a pick.
  function learn(sportKey, raw) {
    for (const card of Array.isArray(raw?.events) ? raw.events : []) {
      for (const c of Array.isArray(card?.competitions) ? card.competitions : []) {
        for (const side of Array.isArray(c?.competitors) ? c.competitors : []) {
          const team = side?.team, url = team?.logo;
          if (!team?.displayName || typeof url !== 'string' || !LOGO.test(url)) continue;
          const k = key(sportKey, team.displayName);
          if (links[k] !== url) {
            links[k] = url;
            dirty = true;
          }
          want(url);
        }
      }
    }
    if (dirty && Object.keys(links).length > 4000) links = {};
    if (dirty) { clearTimeout(timer); timer = setTimeout(flush, 250); }
  }

  // Ask the desktop app for logos it already keeps, so they show right away.
  function start() {
    for (const url of new Set(Object.values(links))) want(url);
  }

  function img(sportKey, name, extra = '') {
    if (!sportKey || !name) return '';
    const url = links[key(sportKey, name)], data = url && images.get(url);
    return data ? `<img class="tm-logo${extra ? ' ' + extra : ''}" src="${data}" alt="" aria-hidden="true" draggable="false">` : '';
  }

  const onUpdate = fn => { if (typeof fn === 'function') listeners.push(fn); };

  globalThis.MoonLogos = Object.freeze({learn, start, img, onUpdate, key});
})();
