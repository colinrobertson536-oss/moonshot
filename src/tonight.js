// Tonight: one screen of 10x–50x tickets built from tonight's games.
// The favorites helpers below remain for reuse. Everything comes from the board already loaded on this device.
// Chances are no-vig market averages, never a model of our own, and the
// screen says so next to every number.
;(() => {
  'use strict';

  // "Tonight" runs until 6 AM local time, so late West Coast games count.
  function windowEnd(now) {
    const end = new Date(now);
    end.setHours(6, 0, 0, 0);
    if (end.getTime() <= now) end.setDate(end.getDate() + 1);
    return end.getTime();
  }

  // Only quote "1 in N" where rounding cannot flatter the pick.
  const missEvery = p => p >= 1 || p < .66 ? null : Math.round(1 / (1 - p));
  const hitEvery = p => p <= 0 || p > .34 ? null : Math.round(1 / p);

  // Confidence describes how strongly and how consistently the books agree.
  // It is not a promise: "High" still misses about one time in four.
  function confidence(p, books, spread) {
    if (p >= .72 && books >= 3 && spread <= .06) return {tier:'high', label:'High'};
    if (p >= .6 && books >= 2) return {tier:'medium', label:'Medium'};
    return {tier:'low', label:'Low'};
  }

  function reasons(pick) {
    const pts = n => Math.round(n * 100);
    const why = [];
    const {books, low, high, probability, implied, book, start, now} = pick;
    if (books === 1) why.push('Only one book has priced this game. Treat the estimate with care.');
    else if (high - low <= .04) why.push(`All ${books} books agree: ${pts(low)}–${pts(high)}% to win.`);
    else if (high - low > .08) why.push(`Books disagree: ${pts(low)}–${pts(high)}% to win across ${books} books.`);
    else why.push(`${books} books price this at ${pts(low)}–${pts(high)}% to win.`);
    const edge = probability - implied;
    if (edge > .005) why.push(`${book} pays more than the market average. You need ${pts(implied)}% to break even.`);
    else why.push(`Fair-to-short price: you need ${pts(implied)}% to break even at ${book}.`);
    const mins = Math.round((Date.parse(start) - now) / 60000);
    if (mins <= 120) why.push(mins <= 1 ? 'Starting now.' : `Starts in ${mins} min.`);
    return why;
  }

  // One favorite per game, best price among the selected books.
  function picks(events, {books = null, now = Date.now(), stake = 30} = {}) {
    if (!Array.isArray(events) || !MoonStake.valid(stake)) return {rows:[], scope:'none'};
    const build = until => {
      const rows = [], seen = new Set();
      for (const event of events) {
        const start = Date.parse(event?.start);
        if (!(start > now && start <= until) || event.completed || event.id == null || seen.has(event.id)) continue;
        const names = event.outcomes;
        if (!Array.isArray(names) || ![2, 3].includes(names.length)) continue;
        const index = names.findIndex((_, i) => MoonPricing.side(event, i).favorite);
        if (index === -1 || names[index] === 'Draw') continue;
        let ticket;
        try { ticket = MoonPricing.quote([event], [{id:event.id, index}], stake, books, {references:true}); }
        catch { continue; }
        if (MoonPricing.overCap(ticket.gross)) continue;
        seen.add(event.id);
        const decimal = event.odds[ticket.book][index];
        const sides = MoonPricing.side(event, index);
        const pick = {
          ...ticket, stake, event, index, decimal, implied:1 / decimal, now,
          probability:sides.probability, books:ticket.minSources, start:event.start
        };
        pick.confidence = confidence(pick.probability, pick.books, pick.high - pick.low);
        pick.why = reasons(pick);
        pick.missEvery = missEvery(pick.probability);
        rows.push(pick);
      }
      return rows.sort((a, b) => b.probability - a.probability || b.books - a.books || b.ev - a.ev);
    };
    const tonight = build(windowEnd(now));
    if (tonight.length) return {rows:tonight, scope:'tonight', until:windowEnd(now)};
    const next = build(now + 86400000);
    return {rows:next, scope:next.length ? 'next24' : 'none', until:now + 86400000};
  }

  // Combine the strongest favorites from different games at one book.
  // Drop a leg whenever no single book quotes the whole ticket.
  function parlay(events, rows, size, {books = null, stake = 30} = {}) {
    const legs = [];
    let ticket = null;
    for (const row of rows) {
      if (legs.length >= size) break;
      const next = [...legs, {id:row.event.id, index:row.index}];
      try {
        const quote = MoonPricing.quote(events, next, stake, books);
        if (MoonPricing.overCap(quote.gross)) continue;
        legs.push(next[next.length - 1]);
        ticket = quote;
      } catch {}
    }
    if (!ticket || legs.length < 2) return null;
    return {...ticket, stake, hitEvery:hitEvery(ticket.probability),
      rows:legs.map(l => rows.find(r => r.event.id === l.id))};
  }

  // Tickets that pay 10x to 50x the stake (gross, stake included), ranked by
  // estimated hit chance. Each ticket uses one book for every leg. The search
  // is bounded: per book, the 14 games with the strongest favorites, up to
  // six legs, either side of each game. It can miss a better combination.
  const MIN_X = 10, MAX_X = 50, MAX_LEGS = 6, POOL = 14;
  const buckets = {all:[MIN_X, MAX_X], low:[10, 20], mid:[20, 35], high:[35, 50]};

  function tickets(events, {books = null, now = Date.now(), stake = 30, until = windowEnd(now), keep = 30, positive = false} = {}) {
    if (!Array.isArray(events) || !MoonStake.valid(stake)) return [];
    const allowed = books ? new Set(books) : null, seen = new Set(), games = [];
    for (const event of events) {
      const start = Date.parse(event?.start);
      if (!(start > now && start <= until) || event.completed || event.id == null || seen.has(event.id)) continue;
      const names = event.outcomes;
      if (!Array.isArray(names) || ![2, 3].includes(names.length)) continue;
      const sides = names.map((_, i) => MoonPricing.side(event, i));
      if (sides.some(s => s.probability == null)) continue;
      seen.add(event.id);
      games.push({event, sides, top:Math.max(...sides.map(s => s.probability))});
    }
    const bookNames = new Set(games.flatMap(g => Object.keys(g.event.odds || {})));
    const found = new Map();
    for (const book of bookNames) {
      if (allowed && !allowed.has(book)) continue;
      const pool = games.filter(g => {
        const p = g.event.odds[book];
        return Array.isArray(p) && p.length === g.event.outcomes.length && p.every(x => Number.isFinite(x) && x > 1);
      }).sort((a, b) => b.top - a.top).slice(0, POOL);
      const legs = [];
      const visit = (from, mult, chance) => {
        for (let i = from; i < pool.length; i++) {
          const g = pool[i];
          for (let k = 0; k < g.sides.length; k++) {
            if (g.event.outcomes[k] === 'Draw' || g.sides[k].probability < .03) continue;
            const m = mult * g.event.odds[book][k], c = chance * g.sides[k].probability;
            if (m > MAX_X || c < .003) continue;
            legs.push({id:g.event.id, index:k});
            if (m >= MIN_X) {
              const sig = legs.map(l => l.id + ':' + l.index).sort().join('|');
              const old = found.get(sig);
              if (!old || m > old.mult) found.set(sig, {book, mult:m, chance:c, legs:legs.slice()});
            }
            // Keep going past 10x so 20–50x tickets are found too.
            if (legs.length < MAX_LEGS) visit(i + 1, m, c);
            legs.pop();
          }
        }
      };
      visit(0, 1, 1);
    }
    const ranked = [...found.values()].sort((a, b) => b.chance - a.chance || b.mult - a.mult);
    // Keep the best tickets in each payout range, so 35–50x is not crowded out.
    const counts = [0, 0, 0], out = [];
    const slot = m => m < 20 ? 0 : m < 35 ? 1 : 2;
    for (const r of ranked) {
      if (counts[slot(r.mult)] >= keep) continue;
      // Beats the market: the payout is above what the consensus chance is worth.
      if (positive && r.chance * r.mult <= 1 + 1e-9) continue;
      const t = make(events, r.legs, r.book, stake);
      if (!t) continue;
      out.push(t);
      counts[slot(t.multiple)]++;
      if (counts.every(c => c >= keep)) break;
    }
    return out.sort((a, b) => b.probability - a.probability);
  }

  // A full ticket for these legs at one book, or null if it can't be priced.
  function make(events, legs, book, stake) {
      let t;
      try { t = MoonPricing.quote(events, legs, stake, [book]); } catch { return null; }
      if (MoonPricing.overCap(t.gross)) return null;
      t.multiple = t.gross / stake;
      t.stake = stake;
      t.hitEvery = Math.round(1 / t.probability);
      t.breakEven = 1 / t.multiple;
      t.rows = legs.map(l => {
        const e = events.find(x => x.id === l.id);
        const s = MoonPricing.side(e, l.index), choice = MoonPricing.quote([e], [l], stake, null);
        return {event:e, index:l.index, decimal:e.odds[t.book][l.index], probability:s.probability,
          favorite:s.favorite, low:choice.low, high:choice.high, books:choice.minSources};
      }).sort((a, b) => Date.parse(a.event.start) - Date.parse(b.event.start));
      t.confidence = t.probability >= .08 ? {tier:'high', label:'Best shot'} :
        t.probability >= .04 ? {tier:'medium', label:'Long shot'} : {tier:'low', label:'Moonshot'};
      t.why = ticketReasons(t);
      return t;
  }

  function ticketReasons(t) {
    const pts = n => Math.round(n * 100);
    const why = [], dogs = t.rows.filter(r => !r.favorite);
    why.push(dogs.length === t.rows.length ? (t.rows.length === 1 ? 'A single underdog to win outright.' : `All ${t.rows.length} legs are underdogs (${dogs.map(r => r.event.outcomes[r.index]).join(', ')}).`) : dogs.length ? `${t.rows.length - dogs.length} favorite${t.rows.length - dogs.length === 1 ? '' : 's'} plus ${dogs.length} underdog${dogs.length === 1 ? '' : 's'} (${dogs.map(r => r.event.outcomes[r.index]).join(', ')}).` :
      `All ${t.rows.length} legs are the favorite in their game.`);
    const split = t.rows.filter(r => r.high - r.low > .08);
    if (t.rows.every(r => r.books === 1)) why.push(`Only ${t.book} prices are loaded, so the chance is ${t.book}'s own line with its cut removed.`);
    else why.push(split.length ? `Books disagree on ${split.map(r => r.event.outcomes[r.index]).join(', ')}.` :
      t.rows.every(r => r.books >= 3) ? 'Books agree on every leg.' : 'Some legs are priced by only one or two books.');
    why.push(`Needs ${pct1(t.breakEven)} to break even at ${t.book}; the market gives ${pct1(t.probability)}.`);
    return why;
  }

  const date = new Intl.DateTimeFormat('en-US', {weekday:'short', hour:'numeric', minute:'2-digit'});
  const pct = p => p >= .995 && p < 1 ? '>99%' : p < .01 ? (p * 100).toFixed(1) + '%' : Math.round(p * 100) + '%';
  const pct1 = p => (p * 100).toFixed(p < .1 ? 1 : 0) + '%';

  function mount(root, api) {
    const {esc, icon, btn, money} = api;
    let stake = 30, range = 'all', positive = false, showAll = false, timer, list = [], shownList = [], cache = {};
    const opened = new Set();
    const us = d => api.getDecimal() ? d.toFixed(2) : d >= 2 ? '+' + Math.round((d - 1) * 100) : '−' + Math.round(100 / (d - 1));
    const label = (e, i) => `${e.league} · ${e.outcomes[i]} (${e.title})`;
    const mult = x => (x >= 10 ? Math.round(x) : x.toFixed(1)) + 'x';

    function card(t, i) {
      const profit = t.gross - t.stake;
      return `<article class="tn-ticket tn-${t.confidence.tier}">
        <div class="tn-book">${MoonBooks.html(t.book)}${t.preferredBook ? '<span class="sb-yours">Your book</span>' : ''}${!t.others?.length ? '' : t.best ? '' : '<span class="sb-top">Top payout</span>'}</div>
        <div class="tn-thead">
          <div class="tn-rank">${i + 1}</div>
          <div class="tn-mult"><b>${mult(t.multiple)}</b><small>${t.rows.length === 1 ? 'Single' : t.rows.length + '-leg parlay'} · ${esc(t.book)}</small></div>
          <div class="tn-bag"><span>${money(t.stake, 0)} →</span><b>${money(t.gross)}</b><small>+${money(profit)}</small></div>
          <div class="tn-conf"><span class="tn-badge">${t.confidence.label}</span><b>${pct1(t.probability)}</b>
            <small>hit chance · about 1 in ${t.hitEvery}</small></div>
        </div>
        <ol class="tn-legs">${t.rows.map(r => `<li><span class="tn-leg">${MoonSportTag.html(r.event, esc)}${MoonLogos.img(r.event.sportKey, r.event.outcomes[r.index])}<b>${esc(r.event.outcomes[r.index])}</b>${r.favorite ? '' : ' <span class="tn-dog">dog</span>'}
          <span class="muted">${esc(r.event.title)} · ${esc(date.format(new Date(r.event.start)))}</span></span>
          <span class="tn-legodds">${us(r.decimal)} <small>${pct(r.probability)}</small></span></li>`).join('')}</ol>
        <div class="between tn-foot"><ul class="tn-why">${t.why.map(w => `<li>${esc(w)}</li>`).join('')}</ul>
          ${btn('tonightTrack', 'Track', 'bookmark', 'secondary', String(i))}</div>
        ${MoonSameBet.more(t, i, opened.has(t.sig), {esc, money, mult, action:'tonightTrackAlt'})}
      </article>`;
    }

    function empty(hasBoard) {
      return `<div class="tn-empty panel">
        <h2>${hasBoard ? 'No 10x–50x tickets on the board right now' : 'Load tonight’s odds'}</h2>
        <p class="muted">${hasBoard ? 'There are not enough upcoming games at one sportsbook to build a 10x–50x ticket. Refresh or load more leagues.' :
          'Free odds from ESPN cover every major league with no key and no credits. You can also use an API key or your group’s room.'}</p>
        <div class="row">${btn('loadFree', hasBoard ? 'Refresh free odds' : 'Load free odds', 'radio', 'primary')}${btn('data', 'Odds source', 'database')}${btn('room', 'Join group room', 'orbit')}</div>
      </div>`;
    }

    function render() {
      clearTimeout(timer);
      const events = api.getEvents(), books = api.getBooks(), now = Date.now();
      // The search is the slow part. Reuse it for a minute on the same board and stake.
      const key = books.join('|') + '#' + stake + '#' + positive + '#' + MoonSameBet.get();
      let scope;
      if (cache.events === events && cache.key === key && now - cache.at < 60000) ({list, scope} = cache);
      else {
        scope = 'tonight';
        list = tickets(events, {books: books.length ? books : null, now, stake, positive});
        if (!list.length && events.length && !positive) {
          list = tickets(events, {books: books.length ? books : null, now, stake, positive, until: now + 86400000});
          scope = 'next24';
        }
        // Each bet once: your book if it has every leg, else the top payout.
        list = MoonSameBet.group(list, events, {stake, build: a => make(events, a.legs, a.book, stake)});
        cache = {events, key, at:now, list, scope};
      }
      list = list.filter(t => t.rows.every(r => Date.parse(r.event.start) > now));
      const [lo, hi] = buckets[range];
      const inRange = list.filter(t => t.multiple >= lo && t.multiple <= hi + 1e-9);
      shownList = showAll ? inRange.slice(0, 30) : inRange.slice(0, 6);
      const chip = (id, text) => `<button type="button" data-action="tonightRange" data-idx="${id}" aria-pressed="${range === id}">${text}</button>`;
      root.innerHTML = `<div class="heading tn-head"><div>
          <h1>${scope === 'next24' ? 'Next 24 hours' : 'Tonight'} · 10x–50x</h1>
          <div class="muted">${esc(api.getSource())} · ${scope === 'tonight' ? 'Games until 6 AM' : 'Nothing buildable tonight'} · best hit chance first</div>
        </div>
        <div class="row">${events.length ? MoonSameBet.picker(books.length ? books : [...new Set(events.flatMap(e => Object.keys(e.odds || {})))], esc) : ''}<label class="tn-stake">Stake<span class="control"><span>$</span><input id="tonightStake" type="number" min="30" max="399" step="1" value="${stake}"></span></label>
        ${events.length ? btn('refreshBoard', 'Refresh', 'rotate-ccw') : ''}</div></div>
        ${list.length || (positive && events.length) ? `<div class="tn-chips" role="group" aria-label="Payout range">${chip('all', 'All 10x–50x')}${chip('low', '10–20x')}${chip('mid', '20–35x')}${chip('high', '35–50x')}<button type="button" class="tn-value" data-action="tonightValue" aria-pressed="${positive}">Beats the market</button></div>${positive ? '<p class="tn-fine">Only tickets whose payout is higher than the books’ consensus chance says it should be. This is the only kind with an edge over time. A lone high price can be stale, so check it at the book.</p>' : ''}
        <p class="tn-honest">${icon('info')}<span>A 10x ticket needs to hit <b>1 in 10</b> to break even, a 50x ticket <b>1 in 50</b>. Most of these will lose — they're ranked by the best real chance, using sportsbook consensus with each book's cut removed. Parlay chances assume the games are unrelated.</span></p>
        <div class="tn-list">${shownList.length ? shownList.map(card).join('') : (positive ? '<p class="muted">Nothing in this range beats the market right now. That is normal: books rarely misprice. Try another range or refresh later.</p>' : '<p class="muted">No tickets in this range. Try another range.</p>')}
          ${inRange.length > 6 ? `<button type="button" class="secondary tn-more" data-action="tonightAll">${showAll ? 'Show top 6' : `Show more (${Math.min(inRange.length, 30)})`}</button>` : ''}</div>
        <p class="tn-fine">Prices move. Check your book before betting. Moonshot never places bets.</p>` : empty(events.length > 0)}`;
      const starts = list.flatMap(t => t.rows.map(r => Date.parse(r.event.start))).filter(x => x > now);
      if (starts.length) timer = setTimeout(render, Math.min(Math.min(...starts) - now + 50, 60000));
    }

    root.addEventListener('input', e => {
      if (e.target.id !== 'tonightStake') return;
      const value = Math.round(+e.target.value);
      // 50x at $400 would pass the app's $20,000 return cap.
      if (!MoonStake.valid(value) || value * MAX_X > 20000) return;
      stake = value;
      const pos = e.target.selectionStart;
      render();
      const field = root.querySelector('#tonightStake');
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

    // Track the same bet at one of the other books.
    function trackAlt(idx) {
      const [i, j] = String(idx).split(':').map(Number);
      const a = shownList[i]?.others?.[j];
      const t = a && make(api.getEvents(), a.legs, a.book, stake);
      if (!t) { render(); throw new Error('That price changed. Check the updated tickets.'); }
      shownList[i] = t;
      track(i);
    }

    function track(idx) {
      const t = shownList[Number(idx)];
      if (!t) return render();
      if (t.rows.some(r => Date.parse(r.event.start) <= Date.now())) { render(); throw new Error('A game has started. Check the updated tickets.'); }
      api.onTrack({...t, legs:t.rows.map(r => ({id:r.event.id, index:r.index})), picks:t.rows.map(r => `${label(r.event, r.index)} ${us(r.decimal)}`)});
    }

    return {render, track, trackAlt,
      toggleAll() { showAll = !showAll; render(); },
      value() { positive = !positive; showAll = false; render(); },
      range(id) { if (buckets[id]) { range = id; showAll = false; render(); } }};
  }

  globalThis.MoonTonight = Object.freeze({picks, parlay, tickets, make, windowEnd, confidence, mount, MIN_X, MAX_X});
})();
