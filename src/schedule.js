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
  function pairing(left, right) {
    const normalized = [fold(left), fold(right)].map(name => aliases.get(name) || name);
    return JSON.stringify(normalized.sort());
  }

  // UFC Dallas card as published December 13, 2026.
  // https://www.ufc.com/event/ufc-fight-night-january-16-2027
  const card = new Set([
    pairing('Yair Rodriguez', 'Steve Garcia'),
    pairing('Daniel Rodriguez', 'Roberto Soldić'),
    pairing('Geoff Neal', 'Chris Curtis'),
    pairing('Chidi Njokuani', 'Ignacio Bahamondes'),
    pairing('Ryan Spann', 'Louie Sutherland'),
    pairing('Kennedy Nzechukwu', 'Elisha Ellison'),
    pairing('Gilbert Urbina', 'Robert Valentin'),
    pairing('Alden Coria', 'Michael Aljarouj'),
    pairing('Diego Ferreira', 'MarQuel Mederos'),
    pairing('Magomed Zaynukov', 'Piero Guaylupo'),
    pairing('John Garza', 'Toshiomi Kazama'),
    pairing('Steven Asplund', 'Gokhan Saricam'),
    pairing('Sam Hughes', 'Karolina Kowalkiewicz')
  ]);

  function dallas(event) {
    const sides = event?.outcomes;
    return dallasDay(event) && group(event) === 'mma' && Array.isArray(sides) &&
      sides.length === 2 && sides.every(name => typeof name === 'string') && card.has(pairing(...sides));
  }

  globalThis.MoonSchedule = Object.freeze({group, label, day, dallasDay, cardAvailable, dallas});
})();
