// Same bet, every book. ESPN and The Odds API list the same game separately
// (and name teams differently: "LA Clippers" vs "Los Angeles Clippers"), so a
// pick is matched by league, the picked team, its opponent and the local day.
// A ticket list shows each bet once: at your preferred book when it has every
// leg, otherwise at the top payout. The other books are listed under it.
;(() => {
  'use strict';
  const store = 'moonshot.preferredBook';
  const listeners = [];
  const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const nick = s => { const w = norm(s).split(' '); return w[w.length - 1] || ''; };
  const day = iso => { const d = new Date(iso); return Number.isFinite(+d) ? d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate() : ''; };

  function legKey(event, index) {
    const names = event?.outcomes || [];
    const pick = names[index];
    if (pick == null) return '';
    const other = names.filter((_, i) => i !== index && names[i] !== 'Draw').map(nick).sort().join(',');
    return [event.sportKey, pick === 'Draw' ? 'draw' : nick(pick), other, day(event.start)].join('|');
  }
  const signature = rows => rows.map(r => legKey(r.event, r.index)).sort().join('#');

  const indexes = new WeakMap();
  function lookup(events) {
    if (indexes.has(events)) return indexes.get(events);
    const map = new Map();
    for (const e of events || []) (e.outcomes || []).forEach((_, i) => {
      const k = legKey(e, i);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push({event: e, index: i});
    });
    indexes.set(events, map);
    return map;
  }
  const ok = (e, book, i) => { const p = e.odds?.[book]; return Array.isArray(p) && p.length === e.outcomes.length && Number.isFinite(p[i]) && p[i] > 1; };

  // The same picks priced at every book that has all of them, top payout first.
  function prices(events, rows, stake) {
    const map = lookup(events), books = new Set();
    const candidates = rows.map(r => map.get(legKey(r.event, r.index)) || [{event: r.event, index: r.index}]);
    candidates.flat().forEach(c => Object.keys(c.event.odds || {}).forEach(b => books.add(b)));
    const out = [];
    for (const book of books) {
      const legs = [];
      for (const list of candidates) {
        const c = list.find(x => ok(x.event, book, x.index));
        if (!c) break;
        legs.push({id: c.event.id, index: c.index});
      }
      if (legs.length !== rows.length || new Set(legs.map(l => l.id)).size !== legs.length) continue;
      let q;
      try { q = MoonPricing.quote(events, legs, stake, [book]); } catch { continue; }
      if (MoonPricing.overCap(q.gross)) continue;
      out.push({book, gross: q.gross, multiple: q.gross / stake, legs});
    }
    return out.sort((a, b) => b.gross - a.gross || a.book.localeCompare(b.book));
  }

  // One card per bet. build({book, legs}) makes a full ticket at that book.
  function group(list, events, {stake, preferred = get(), build}) {
    const out = [], seen = new Set();
    for (const t of list) {
      const sig = signature(t.rows);
      if (seen.has(sig)) continue;
      seen.add(sig);
      const all = prices(events, t.rows, stake);
      const pick = (preferred && all.find(a => a.book === preferred)) || all[0];
      let main = t;
      if (pick && pick.book !== t.book) { try { main = build(pick) || t; } catch {} }
      main.sig = sig;
      main.others = all.filter(a => a.book !== main.book);
      main.best = all[0] && all[0].book !== main.book && all[0].gross > main.gross + 0.004 ? all[0] : null;
      main.preferredBook = !!preferred && main.book === preferred;
      out.push(main);
    }
    return out;
  }

  function get() { try { return localStorage.getItem(store) || ''; } catch { return ''; } }
  function set(book) {
    try { book ? localStorage.setItem(store, String(book).slice(0, 80)) : localStorage.removeItem(store); } catch {}
    listeners.forEach(f => { try { f(); } catch {} });
  }

  // Shared pieces of the card UI.
  function picker(books, esc) {
    const current = get(), list = [...new Set([...books, ...(current ? [current] : [])])].sort();
    return `<label class="sb-pref">Your book<select data-sb="pref" aria-label="Preferred sportsbook">
      <option value="">Top payout</option>${list.map(b => `<option value="${esc(b)}" ${b === current ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>`;
  }
  function more(t, i, open, {esc, money, mult, action}) {
    if (!t.others?.length) return '';
    const n = t.others.length;
    const label = open ? 'Hide other books' : `Show ${n} more book${n === 1 ? '' : 's'} for this bet` + (t.best ? ` · best ${money(t.best.gross)} at ${t.best.book}` : '');
    return `<div class="sb-more"><button type="button" class="secondary" data-sb="toggle" data-sig="${esc(t.sig)}" aria-pressed="${open}">${esc(label)}</button>
      ${open ? `<ol class="sb-list">${t.others.map((a, j) => `<li>${MoonBooks.html(a.book)}<span class="sb-x">${esc(mult(a.multiple))}</span>
        <b>${money(a.gross)}</b><small class="${a.gross > t.gross ? 'positive' : 'muted'}">${a.gross > t.gross ? '+' + money(a.gross - t.gross) + ' more' : a.gross < t.gross ? '−' + money(t.gross - a.gross) : 'same'}</small>
        <button type="button" class="secondary" data-action="${action}" data-idx="${i}:${j}">Track</button></li>`).join('')}</ol>` : ''}</div>`;
  }

  globalThis.MoonSameBet = Object.freeze({legKey, signature, prices, group, get, set, picker, more, onChange: f => listeners.push(f)});
})();
