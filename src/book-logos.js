// Sportsbook name and logo badge for ticket cards. The desktop app fetches
// each book's site icon once; until then (or outside the desktop app) the
// badge shows the book's initials.
;(() => {
  'use strict';
  const DATA = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
  const images = new Map(), asked = new Set(), waiting = new Set(), listeners = [];
  let timer = null;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const initials = name => String(name).replace(/\(.*?\)/g, '').split(/[\s.]+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || '?';
  const hue = name => [...String(name)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

  async function flush() {
    if (typeof globalThis.moonBookLogos !== 'function' || !waiting.size) return;
    const list = [...waiting];
    waiting.clear();
    list.forEach(n => asked.add(n));
    try {
      const found = await globalThis.moonBookLogos(list);
      let added = false;
      for (const [n, url] of Object.entries(found || {})) if (DATA.test(url)) { images.set(n, url); added = true; }
      if (added) listeners.forEach(f => { try { f(); } catch {} });
    } catch {}
  }
  function want(name) {
    if (images.has(name) || asked.has(name)) return;
    waiting.add(name);
    clearTimeout(timer);
    timer = setTimeout(flush, 200);
  }
  function html(book) {
    const name = String(book || '').trim();
    if (!name) return '';
    want(name);
    const src = images.get(name);
    const mark = src ? `<img src="${src}" alt="" width="18" height="18">` :
      `<i style="background:hsl(${hue(name)} 45% 32%)">${esc(initials(name))}</i>`;
    return `<span class="bk-tag" title="${esc(name)}">${mark}<b>${esc(name)}</b></span>`;
  }
  globalThis.MoonBooks = Object.freeze({html, initials, onUpdate: f => listeners.push(f)});
})();
