// Max payout: the biggest multi-sport parlays for one night, at one book.
// Every ticket mixes at least two sports and is priced at a single sportsbook,
// so it can be placed there as shown. Chances are no-vig consensus averages.
// A huge payout is almost always a huge long shot, and the screen says so.
;(() => {
  'use strict';

  const MAX_LEGS = 6, KEEP = 40;
  // Fewer books leave room to search more games per book in the same time.
  const poolSize = books => books <= 2 ? 16 : 12;
  // Floors on the estimated hit chance, so "max payout" is not just six dogs.
  const floors = {50:1 / 50, 200:1 / 200, 1000:1 / 1000};

  // A night runs from 6 AM to 6 AM local, so a 1 AM tip-off counts as the
  // night before.
  function nightOf(ms) {
    const d = new Date(ms - 6 * 3600000);
    const two = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  }
  function nightRange(key) {
    const [y, m, d] = key.split('-').map(Number);
    const from = new Date(y, m - 1, d, 6).getTime();
    return [from, new Date(y, m - 1, d + 1, 6).getTime()];
  }
  const sportOf = e => e.sport || String(e.sportKey || '').split('_')[0] || e.league || '';

  function usable(event) {
    const names = event?.outcomes;
    return event && event.id != null && !event.completed && Array.isArray(names) &&
      [2, 3].includes(names.length) && event.odds && typeof event.odds === 'object';
  }

  // Nights on the board that have games from at least two sports.
  function nights(events, now = Date.now()) {
    const map = new Map();
    for (const e of events || []) {
      const start = Date.parse(e?.start);
      if (!usable(e) || !(start > now)) continue;
      const key = nightOf(start);
      if (!map.has(key)) map.set(key, {key, sports:new Set(), games:0});
      const night = map.get(key);
      night.sports.add(sportOf(e));
      night.games++;
    }
    return [...map.values()].filter(n => n.sports.size >= 2).sort((a, b) => a.key.localeCompare(b.key))
      .map(n => ({key:n.key, sports:[...n.sports].sort(), games:n.games}));
  }

  function search(events, {night, books = null, stake = 30, now = Date.now(), floor = 1 / 200, sort = 'payout', sports = null} = {}) {
    if (!Array.isArray(events) || !MoonStake.valid(stake) || !night) return [];
    const [from, until] = nightRange(night);
    const allowed = books ? new Set(books) : null, seen = new Set(), games = [];
    const picked = Array.isArray(sports) && sports.length ? new Set(sports) : null;
    if (picked && picked.size < 2) return [];
    for (const event of events) {
      const start = Date.parse(event?.start);
      if (!usable(event) || !(start > now) || start < from || start >= until || seen.has(event.id)) continue;
      const sides = event.outcomes.map((_, i) => MoonPricing.side(event, i));
      if (sides.some(s => s.probability == null)) continue;
      if (picked && !picked.has(sportOf(event))) continue;
      seen.add(event.id);
      games.push({event, sides, sport:sportOf(event)});
    }
    // Keep a bounded buffer of the best candidates instead of every combination.
    const score = sort === 'value' ? r => r.chance * r.mult : r => r.mult;
    let found = [], threshold = -Infinity;
    const keep = r => {
      const v = score(r);
      if (v < threshold) return;
      found.push({...r, v});
      if (found.length >= 4000) {
        found.sort((a, b) => b.v - a.v || b.chance - a.chance);
        found.length = 600;
        threshold = found[found.length - 1].v;
      }
    };
    const capMult = 20000 / stake;
    const bookList = new Set(games.flatMap(g => Object.keys(g.event.odds)));
    const POOL = poolSize([...bookList].filter(b => !allowed || allowed.has(b)).length);
    for (const book of bookList) {
      if (allowed && !allowed.has(book)) continue;
      const priced = games.filter(g => {
        const p = g.event.odds[book];
        return Array.isArray(p) && p.length === g.event.outcomes.length && p.every(x => Number.isFinite(x) && x > 1);
      });
      if (new Set(priced.map(g => g.sport)).size < 2) continue;
      // Round-robin across sports so every sport gets a seat in the pool,
      // strongest price-to-chance value first within each sport.
      const value = g => Math.max(...g.sides.map((s, k) => s.probability * g.event.odds[book][k]));
      const bySport = new Map();
      for (const g of priced.sort((a, b) => value(b) - value(a))) {
        if (!bySport.has(g.sport)) bySport.set(g.sport, []);
        bySport.get(g.sport).push(g);
      }
      const pool = [], queues = [...bySport.values()];
      while (pool.length < POOL && queues.some(q => q.length)) for (const q of queues) if (q.length && pool.length < POOL) pool.push(q.shift());
      const legs = [], sports = [];
      const visit = (from, mult, chance) => {
        for (let i = from; i < pool.length; i++) {
          const g = pool[i];
          for (let k = 0; k < g.sides.length; k++) {
            if (g.event.outcomes[k] === 'Draw') continue;
            const m = mult * g.event.odds[book][k], c = chance * g.sides[k].probability;
            if (c < floor || m > capMult) continue;
            legs.push({id:g.event.id, index:k});
            sports.push(g.sport);
            if (legs.length >= 2 && new Set(sports).size >= 2) {
              const r = {book, mult:m, chance:c};
              if (score(r) >= threshold) keep({...r, legs:legs.slice()});
            }
            if (legs.length < MAX_LEGS) visit(i + 1, m, c);
            legs.pop();
            sports.pop();
          }
        }
      };
      visit(0, 1, 1);
    }
    const ranked = found.sort((a, b) => b.v - a.v || b.chance - a.chance);
    const out = [], used = new Map();
    for (const r of ranked) {
      // Keep the list varied: the same four legs at another book adds nothing.
      const core = r.legs.map(l => l.id + ':' + l.index).sort().join('|');
      if (used.has(core)) continue;
      const t = make(events, r.legs, r.book, stake);
      if (!t) continue;
      used.set(core, true);
      out.push(t);
      if (out.length >= KEEP) break;
    }
    return out;
  }

  // A full ticket for these legs at one book, or null if it can't be priced.
  function make(events, legs, book, stake) {
      let t;
      try { t = MoonPricing.quote(events, legs, stake, [book]); } catch { return null; }
      if (MoonPricing.overCap(t.gross)) return null;
      t.stake = stake;
      t.multiple = t.gross / stake;
      t.breakEven = 1 / t.multiple;
      t.hitEvery = Math.round(1 / t.probability);
      t.rows = legs.map(l => {
        const e = events.find(x => x.id === l.id), s = MoonPricing.side(e, l.index);
        const others = Object.entries(e.odds).filter(([b, p]) => b !== t.book && Array.isArray(p) && Number.isFinite(p[l.index]));
        const bestOther = others.length ? Math.max(...others.map(([, p]) => p[l.index])) : null;
        return {event:e, index:l.index, sport:sportOf(e), decimal:e.odds[t.book][l.index], probability:s.probability,
          favorite:s.favorite, bestOther};
      }).sort((a, b) => Date.parse(a.event.start) - Date.parse(b.event.start));
      t.sports = [...new Set(t.rows.map(r => r.sport))];
      // A leg where this book pays more than any other book is the "insane line".
      t.standouts = t.rows.filter(r => r.bestOther != null && r.decimal > r.bestOther * 1.02);
      return t;
  }

  const time = new Intl.DateTimeFormat('en-US', {weekday:'short', hour:'numeric', minute:'2-digit'});
  const dayName = new Intl.DateTimeFormat('en-US', {weekday:'short', month:'short', day:'numeric'});
  const pct = p => p < .001 ? (p * 100).toFixed(2) + '%' : p < .1 ? (p * 100).toFixed(1) + '%' : Math.round(p * 100) + '%';
  const count = n => n.toLocaleString('en-US');

  function mount(root, api) {
    const {esc, icon, btn, money} = api;
    let night = '', book = '', sportsOff = new Set(), floor = '200', sort = 'payout', stake = 30, list = [], shown = [], cache = {};
    const opened = new Set();
    const us = d => api.getDecimal() ? d.toFixed(2) : d >= 2 ? '+' + Math.round((d - 1) * 100) : '−' + Math.round(100 / (d - 1));
    const mult = x => count(Math.round(x)) + 'x';

    function card(t, i) {
      return `<article class="tn-ticket ${t.ev > 0 ? 'tn-high' : 'tn-low'}">
        <div class="tn-book">${MoonBooks.html(t.book)}${t.preferredBook ? '<span class="sb-yours">Your book</span>' : ''}${!t.others?.length ? '' : t.best ? '' : '<span class="sb-top">Top payout</span>'}</div>
        <div class="tn-thead">
          <div class="tn-rank">${i + 1}</div>
          <div class="tn-mult"><b>${mult(t.multiple)}</b><small>${t.rows.length} legs · ${esc(t.sports.join(' + '))} · ${esc(t.book)}</small></div>
          <div class="tn-bag"><span>${money(t.stake, 0)} →</span><b>${money(t.gross)}</b><small>+${money(t.gross - t.stake)}</small></div>
          <div class="tn-conf"><span class="tn-badge">${t.ev > 0 ? 'Beats the market' : 'Long shot'}</span><b>${pct(t.probability)}</b>
            <small>hit chance · about 1 in ${count(t.hitEvery)}</small></div>
        </div>
        <ol class="tn-legs">${t.rows.map(r => `<li><span class="tn-leg">${MoonSportTag.html(r.event, esc)}${MoonLogos.img(r.event.sportKey, r.event.outcomes[r.index])}<b>${esc(r.event.outcomes[r.index])}</b>${t.standouts.includes(r) ? ' <span class="dg-line">best line</span>' : ''}
          <span class="muted">${esc(r.event.title)} · ${esc(time.format(new Date(r.event.start)))}</span></span>
          <span class="tn-legodds">${us(r.decimal)} <small>${pct(r.probability)}</small></span></li>`).join('')}</ol>
        <div class="between tn-foot"><ul class="tn-why">
          <li>Needs ${pct(t.breakEven)} to break even; the market gives ${pct(t.probability)} · average net <b class="${t.ev < 0 ? 'negative' : 'positive'}">${t.ev < 0 ? '−' : '+'}${money(Math.abs(t.ev))}</b>.</li>
          <li>${t.standouts.length ? `${esc(t.book)} pays more than every other book on ${t.standouts.map(r => esc(r.event.outcomes[r.index])).join(', ')}.` : t.rows.every(r => r.bestOther == null) ? `Only ${esc(t.book)} prices are loaded, so the chance is ${esc(t.book)}'s own line with its cut removed. Add an API key in Odds source to compare books.` : `No leg is priced better here than at the other books.`}</li>
        </ul>${btn('degenTrack', 'Track', 'bookmark', 'secondary', String(i))}</div>
        ${MoonSameBet.more(t, i, opened.has(t.sig), {esc, money, mult, action:'degenTrackAlt'})}
      </article>`;
    }

    function render() {
      const events = api.getEvents(), allBooks = [...new Set(events.flatMap(e => Object.keys(e.odds || {})))].sort();
      const now = Date.now(), list_ = nights(events, now);
      if (!list_.some(n => n.key === night)) night = list_[0]?.key || '';
      if (book && !allBooks.includes(book)) book = '';
      const nightInfo = list_.find(n => n.key === night);
      const sportsOn = nightInfo ? nightInfo.sports.filter(x => !sportsOff.has(x)) : [];
      const key = [night, book, floor, sort, stake, sportsOn.join(','), MoonSameBet.get()].join('#');
      if (cache.events === events && cache.key === key && now - cache.at < 60000) list = cache.list;
      else {
        list = search(events, {night, books:book ? [book] : (api.getBooks().length ? api.getBooks() : null), stake, now, floor:floors[floor], sort, sports:sportsOn});
        // Each bet once: your book if it has every leg, else the top payout.
        // With one book chosen above, only that book is shown.
        if (!book) list = MoonSameBet.group(list, events, {stake, build: a => make(events, a.legs, a.book, stake)});
        cache = {events, key, at:now, list};
      }
      list = list.filter(t => t.rows.every(r => Date.parse(r.event.start) > now));
      shown = list.slice(0, 8);
      const chip = (action, id, text, on) => `<button type="button" data-action="${action}" data-idx="${esc(id)}" aria-pressed="${on}">${text}</button>`;
      const label = n => { const [y, m, d] = n.key.split('-').map(Number); return nightOf(now) === n.key ? 'Tonight' : dayName.format(new Date(y, m - 1, d)); };
      root.innerHTML = `<div class="heading tn-head"><div>
          <h1>Max payout · multi-sport</h1>
          <div class="muted">${esc(api.getSource())} · every ticket mixes at least two sports at one book</div>
        </div>
        <div class="row"><label class="tn-stake">Stake<span class="control"><span>$</span><input id="degenStake" type="number" min="30" max="1000" step="1" value="${stake}"></span></label>
        ${events.length ? MoonSameBet.picker(allBooks, esc) + btn('refreshBoard', 'Refresh', 'rotate-ccw') : ''}</div></div>
        ${!events.length ? `<div class="tn-empty panel"><h2>Load odds first</h2><p class="muted">Free odds from ESPN cover every major league with no key and no credits.</p>
          <div class="row">${btn('loadFree', 'Load free odds', 'radio', 'primary')}${btn('data', 'Odds source', 'database')}${btn('room', 'Join group room', 'orbit')}</div></div>` :
        !list_.length ? `<div class="tn-empty panel"><h2>No night with two sports on the board</h2><p class="muted">Refresh free odds, or load more leagues in Odds source.</p><div class="row">${btn('loadFree', 'Refresh free odds', 'radio', 'primary')}${btn('data', 'Odds source', 'database')}</div></div>` :
        `<div class="dg-filters">
          <div class="tn-chips" role="group" aria-label="Night">${list_.map(n => chip('degenNight', n.key, `${label(n)} <small>${esc(n.sports.length + ' sports · ' + n.games + ' games')}</small>`, n.key === night)).join('')}</div>
          <div class="tn-chips" role="group" aria-label="Sports to combine">${nightInfo.sports.map(x => chip('degenSport', x, esc(x), !sportsOff.has(x))).join('')}<small class="dg-hint">${sportsOn.length < 2 ? 'Pick at least two sports' : sportsOn.length === nightInfo.sports.length ? 'All ' + sportsOn.length + ' sports' : sportsOn.join(' + ')}</small></div>
          <div class="tn-chips" role="group" aria-label="Book">${chip('degenBook', '', 'Any book', !book)}${allBooks.map(b => chip('degenBook', b, esc(b), b === book)).join('')}</div>
          <div class="tn-chips" role="group" aria-label="Lowest hit chance">${Object.keys(floors).map(f => chip('degenFloor', f, 'Up to 1 in ' + count(+f), f === floor)).join('')}
            <span class="dg-gap"></span>${chip('degenSort', 'payout', 'Biggest payout', sort === 'payout')}${chip('degenSort', 'value', 'Best value', sort === 'value')}</div>
        </div>
        <p class="tn-honest">${icon('info')}<span>These are the biggest payouts the books will give you for this night, capped at $20,000. A 1 in 1,000 ticket loses 999 times out of 1,000. <b>Best line</b> marks a leg where this book pays more than every other book. That is the real "insane line" to look for.</span></p>
        <div class="tn-list">${shown.length ? shown.map(card).join('') : (sportsOn.length < 2 ? '<p class="muted">Pick at least two sports to combine.</p>' : '<p class="muted">No ticket fits this night, these sports, this book and this chance floor. Try a looser floor or another book.</p>')}</div>
        <p class="tn-fine">Chances multiply the legs as if the games are unrelated. Lines move, so check the book before betting. Moonshot never places bets.</p>`}`;
    }

    root.addEventListener('input', e => {
      if (e.target.id !== 'degenStake') return;
      const value = Math.round(+e.target.value);
      if (!MoonStake.valid(value) || value > 1000) return;
      stake = value;
      const pos = e.target.selectionStart;
      render();
      const field = root.querySelector('#degenStake');
      field.focus();
      try { field.setSelectionRange(pos, pos); } catch {}
    });

    root.addEventListener('click', e => {
      const b = e.target.closest('[data-sb="toggle"]');
      if (!b) return;
      opened.has(b.dataset.sig) ? opened.delete(b.dataset.sig) : opened.add(b.dataset.sig);
      render();
    });
    root.addEventListener('change', e => {
      if (e.target.dataset?.sb === 'pref') MoonSameBet.set(e.target.value);
    });

    function trackAlt(idx) {
      const [i, j] = String(idx).split(':').map(Number);
      const a = shown[i]?.others?.[j];
      const t = a && make(api.getEvents(), a.legs, a.book, stake);
      if (!t) { render(); throw new Error('That price changed. Check the updated tickets.'); }
      shown[i] = t;
      track(i);
    }

    function track(idx) {
      const t = shown[Number(idx)];
      if (!t) return render();
      if (t.rows.some(r => Date.parse(r.event.start) <= Date.now())) { render(); throw new Error('A game has started. Check the updated tickets.'); }
      api.onTrack({...t, legs:t.rows.map(r => ({id:r.event.id, index:r.index})), picks:t.rows.map(r => `${r.event.league} · ${r.event.outcomes[r.index]} (${r.event.title}) ${us(r.decimal)}`)});
    }

    return {render, track, trackAlt,
      night(k) { night = k; render(); },
      book(b) { book = b || ''; render(); },
      floor(f) { if (floors[f]) { floor = f; render(); } },
      sport(x) { if (sportsOff.has(x)) sportsOff.delete(x); else sportsOff.add(x); render(); },
      sort(s) { if (s === 'payout' || s === 'value') { sort = s; render(); } }};
  }

  globalThis.MoonDegen = Object.freeze({nights, search, nightOf, mount});
})();
