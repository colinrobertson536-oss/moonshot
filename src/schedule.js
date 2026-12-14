// Match *loaded* events. These filters do not create markets or supply prices.
;(() => {
  'use strict';
  const names = {
    ncaab: 'College basketball', mma: 'UFC / MMA', nfl: 'NFL', ncaaf: 'College football'
  };
  const fold = text => String(text ?? '').trim().toLowerCase().normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ');

  function group(event) {
    const sport = event?.sport ?? '', league = event?.league ?? '';
    const text = fold(sport + ' ' + league).replace(/[_-]+/g, ' ');
    if (/\b(?:ncaab|ncaamb|wncaab|ncaawb|ncaawbb|ncaambb|college basketball)\b/.test(text) ||
        (text.includes('basketball') && /\b(?:college|ncaa|ncaaw|ncaam)\b/.test(text))) return 'ncaab';
    if (/\b(?:mma|mixed martial arts|ufc)\b/.test(text)) return 'mma';
    if (/\bnfl\b/.test(text)) return 'nfl';
    if (/\b(?:ncaaf|cfb|college football)\b/.test(text) ||
        (text.includes('football') && /\b(?:college|ncaa)\b/.test(text))) return 'ncaaf';
    return 'other:' + sport + '|' + league;
  }

  function label(event) {
    return names[group(event)] || event?.league || event?.sport || '';
  }

  function start(event) {
    const value = event?.start;
    return typeof value === 'string' ? Date.parse(value) : typeof value === 'number' ? value : NaN;
  }

  // Match date picker values against the device's local calendar.
  function day(event) {
    const date = new Date(start(event));
    if (!Number.isFinite(date.getTime())) return '';
    const two = n => String(n).padStart(2, '0');
    return String(date.getFullYear()).padStart(4, '0') + '-' + two(date.getMonth() + 1) + '-' + two(date.getDate());
  }

  // Both midnights on this specific America/Chicago date are CST (UTC−06).
  // Several of the Saturday fights have a Sunday UTC start.
  const from = Date.parse('2027-01-16T00:00:00-06:00');
  const until = Date.parse('2027-01-17T00:00:00-06:00');
  function dallasDay(event) {
    const ms = start(event);
    return ms >= from && ms < until;
  }

  function cardAvailable(nowMs = Date.now()) {
    return Number.isFinite(nowMs) && nowMs < until;
  }

  // Full names only. Never infer a matchup from surnames or the event title.
  const aliases = new Map([
    ['carlos diego ferreira', 'diego ferreira'],
    ['carlos diego ferreira neves', 'diego ferreira']
  ]);
  function fighter(name) {
    const normalized = fold(name).replace(/['’‘ʼ.]/g, '').replace(/[\s\p{Pd}]+/gu, ' ').trim();
    return aliases.get(normalized) || normalized;
  }
  function pairing(left, right) {
    return JSON.stringify([fighter(left), fighter(right)].sort());
  }

  // UFC Dallas card as published December 13, 2026.
  // https://www.ufc.com/event/ufc-fight-night-january-16-2027
  const bouts = Object.freeze([
    ['Yair Rodriguez', 'Steve Garcia'],
    ['Daniel Rodriguez', 'Roberto Soldić'],
    ['Geoff Neal', 'Chris Curtis'],
    ['Chidi Njokuani', 'Ignacio Bahamondes'],
    ['Ryan Spann', 'Louie Sutherland'],
    ['Kennedy Nzechukwu', 'Elisha Ellison'],
    ['Gilbert Urbina', 'Robert Valentin'],
    ['Alden Coria', 'Michael Aljarouj'],
    ['Diego Ferreira', 'MarQuel Mederos'],
    ['Magomed Zaynukov', 'Piero Guaylupo'],
    ['John Garza', 'Toshiomi Kazama'],
    ['Steven Asplund', 'Gokhan Saricam'],
    ['Sam Hughes', 'Karolina Kowalkiewicz']
  ].map(Object.freeze));
  const card = new Map(bouts.map((names, i) => [pairing(...names), i]));

  function dallas(event) {
    const sides = event?.outcomes;
    return dallasDay(event) && group(event) === 'mma' && Array.isArray(sides) &&
      sides.length === 2 && sides.every(name => typeof name === 'string') && card.has(pairing(...sides));
  }

  // Keep the schedule out of the price feed. Only the original, uniquely
  // matched event can be selected. A diagnostic row can only explain a gap.
  function coverage(events, books, diagnostic = null, now = Date.now()) {
    const allowed = books == null ? null : new Set(books);
    const slots = bouts.map(() => ({ matches: new Set(), reasons: new Set() }));
    function inspect(row, report) {
      const sides = row?.outcomes, time = start(row);
      if (!Array.isArray(sides) || !Number.isFinite(time) ||
          typeof sides[0] !== 'string' || typeof sides[1] !== 'string') return;
      const draw = sides.length === 3 && sides[2] === 'Draw';
      if (sides.length !== 2 && !draw) return;
      const slot = slots[card.get(pairing(sides[0], sides[1]))];
      if (!slot) return;
      if (!dallasDay(row)) return slot.reasons.add('conflict');
      if (!(time > now)) return slot.reasons.add('started');
      if (report) return slot.reasons.add(row.state);
      const valid = Object.entries(row.odds || {}).filter(([book, prices]) =>
        book.trim() && Array.isArray(prices) && prices.length === sides.length &&
        Array.from(prices).every(p => Number.isFinite(p) && p > 1 && p <= 100001));
      if (!valid.length) return slot.reasons.add('incomplete');
      if (draw) return slot.reasons.add('threeway');
      if (allowed && !valid.some(([book]) => allowed.has(book))) return slot.reasons.add('filtered');
      slot.matches.add(row);
    }
    for (const event of events) if (group(event) === 'mma') inspect(event, false);
    if (Array.isArray(diagnostic?.rows)) for (const row of diagnostic.rows) inspect(row, true);
    const order = ['filtered', 'threeway', 'started', 'stale', 'unsupported', 'incomplete', 'conflict'];
    return bouts.map((names, i) => {
      const {matches, reasons} = slots[i];
      if (matches.size === 1) return {names, state: 'priced', event: matches.values().next().value};
      const state = matches.size > 1 ? 'conflict' : order.find(reason => reasons.has(reason)) || 'absent';
      return {names, state, event: null};
    });
  }

  globalThis.MoonSchedule = Object.freeze({group, label, day, dallasDay, cardAvailable, dallas, bouts, coverage});
})();
