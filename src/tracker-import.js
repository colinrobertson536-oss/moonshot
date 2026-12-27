// Pure preview/merge for local paper tracker exports. The caller decides
// whether to commit the entire result. No imported object is stored directly.
;(() => {
  'use strict';
  const maxBytes = 4 * 1024 * 1024;
  const maxTickets = 2000;
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const chance = n => Number.isFinite(n) && n >= 0 && n <= 1;
  const invalid = field => { throw new Error('Invalid ' + field + '.'); };
  function label(s, limit) {
    if (typeof s !== 'string' || !s.trim() || s.length > limit ||
        /[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(s)) invalid('text');
    return s.trim();
  }
  function stamp(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(s) ||
        !MoonResults.validDate(s.slice(0,10).replaceAll('-', '')) || !Number.isFinite(Date.parse(s))) invalid('timestamp');
    return new Date(s).toISOString();
  }

  // Changing a room ID or reversing the home/away order doesn't change
  // the pick. Keep the actual start time to distinguish rematches.
  const fold = value => value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[’‘ʼ.']/g, '').replace(/[\s\p{Pd}]+/gu, ' ').trim();
  const matchup = leg => [fold(leg.sportKey), leg.outcomes.slice(0,2).map(fold).sort()];
  const selected = leg => [...matchup(leg), fold(leg.outcomes[leg.index])];
  const cents = value => Math.round((value + value * Number.EPSILON) * 100);
  function selectionKey(r) {
    const legs = r.legs ?? MoonTicketLegs.legacy(r);
    return r.picks.map((pick, i) => {
      const l = legs[i];
      return JSON.stringify(l ? [...selected(l), l.outcomes.length, l.start ? Date.parse(l.start) : l.date || null] : [fold(pick)]);
    }).sort();
  }
  function signature(r) {
    return JSON.stringify([fold(r.book), cents(r.stake), cents(r.gross), selectionKey(r)]);
  }

  function readLeg(raw, expected) {
    if (raw === null) return null;
    if (!object(raw) || ![2,3].includes(raw.outcomes?.length) || !Array.isArray(raw.outcomes) ||
        (raw.legacy !== undefined && typeof raw.legacy !== 'boolean')) invalid('selection');
    const sportKey = label(raw.sportKey, 120).toLowerCase();
    const outcomes = raw.outcomes.map(value => label(value, 200));
    const index = raw.index;
    if (fold(outcomes[0]) === fold(outcomes[1])) invalid('matchup');
    let leg;
    if (raw.legacy) {
      if (!expected || raw.start != null || raw.id || index !== expected.index ||
          sportKey !== expected.sportKey || JSON.stringify(outcomes) !== JSON.stringify(expected.outcomes)) invalid('older selection');
      leg = expected;
      if (raw.date !== undefined) {
        if (!MoonResults.validDate(raw.date)) invalid('game date');
        leg.date = raw.date;
      }
    } else {
      const id = label(raw.id, 256), start = stamp(raw.start);
      leg = MoonTicketLegs.fromEvent({sportKey, id, start, outcomes}, index);
      if (!leg || (expected && JSON.stringify(selected(leg)) !== JSON.stringify(selected(expected)))) invalid('selection');
    }
    // Never copy cached scores, event winners, retry timers or failures.
    return leg;
  }

  function ticket(raw) {
    if (!object(raw) || !Array.isArray(raw.picks) || !raw.picks.length || raw.picks.length > 12) invalid('ticket');
    const picks = raw.picks.map(p => label(p, 1024));
    const source = label(raw.source, 120), book = label(raw.book, 160), created = stamp(raw.created);
    if (['demo data','room demo','demo'].includes(source.toLowerCase())) invalid('ticket source');
    const {stake, gross, status, probability} = raw;
    // A hand-built ticket may exceed the optimizer's suggested return cap.
    if (!Number.isFinite(stake) || stake < .01 || stake > 1e6 ||
        !Number.isFinite(gross) || gross < stake || gross > 1e10) invalid('stake or gross return');
    if (probability !== undefined && !chance(probability)) invalid('probability');
    if (!['Open','Won','Lost','Void'].includes(status)) invalid('ticket status');
    for (const key of ['manual','auto','paperScreen']) {
      if (raw[key] !== undefined && typeof raw[key] !== 'boolean') invalid('ticket flag');
    }
    let legs;
    if (raw.legs === undefined) {
      legs = MoonTicketLegs.legacy({source, picks});
    } else {
      if (!Array.isArray(raw.legs) || raw.legs.length !== picks.length) invalid('selection count');
      const expected = MoonTicketLegs.legacy({picks});
      legs = raw.legs.map((l,i) => readLeg(l, expected[i]));
      const events = legs.filter(Boolean).map(l => JSON.stringify([...matchup(l), l.start || l.date]));
      if (new Set(events).size !== events.length) invalid('repeated game');
    }
    // An imported result is a user-supplied result. It may be rechecked by
    // explicitly resuming checks, but it never claims local verification.
    const record = {source, created, legs, stake, book, gross, status, picks};
    if (status !== 'Open' || raw.manual) record.manual = true;
    if (probability !== undefined) record.probability = probability;
    if (raw.paperScreen) {
      if (picks.length !== 1 || !chance(probability)) invalid('paper screen ticket');
      record.paperScreen = true;
    }
    if (raw.paperScreen || raw.implied !== undefined) record.implied = stake / gross;
    if (raw.paperScreen || (raw.loss !== undefined && chance(probability))) record.loss = 1 - probability;
    if (raw.priceSnapshot !== undefined) record.priceSnapshot = stamp(raw.priceSnapshot);
    if (typeof raw.priceSource === 'string' && /^https:\/\/[a-z0-9.-]+\/[a-z0-9/_-]{1,300}$/i.test(raw.priceSource)) {
      record.priceSource = raw.priceSource;
    }
    return record;
  }

  function parse(rawString) {
    if (typeof rawString !== 'string') throw new Error('Choose a Moonshot tracker JSON file.');
    if (rawString.length > maxBytes || new TextEncoder().encode(rawString).length > maxBytes) {
      throw new Error('Choose a tracker export of 4 MB or less.');
    }
    let incoming;
    try { incoming = JSON.parse(rawString.replace(/^\uFEFF/, '')); }
    catch { throw new Error('Could not read the tracker JSON file.'); }
    if (!Array.isArray(incoming) || !incoming.length || incoming.length > maxTickets) {
      throw new Error('Choose a Moonshot tracker export with 1 to 2,000 tickets.');
    }
    return incoming;
  }

  function validate(raw, i) {
    try { return ticket(raw); }
    catch (error) { throw new Error('Ticket ' + (i+1) + ' — ' + error.message); }
  }
  function requireStake(record, i) {
    if (!MoonStake.valid(record.stake)) throw new Error('Ticket ' + (i+1) + ' — Use a paper stake of at least $30 in whole cents.');
  }
  const mismatch = () => { throw new Error('All 10 original tickets must match exactly and still be open and unchanged.'); };

  // Replacement uses a stricter identity than normal duplicate detection.
  // Include the saved timestamp, full labels, IDs, quote and source. Never
  // remove a ticket after a result, a score check, or a manual override.
  function pristine(raw, record) {
    if (record.status !== 'Open' || record.manual || !Array.isArray(raw.legs) ||
        Object.keys(raw).some(k => !Object.hasOwn(record, k)) ||
        raw.legs.some((l,i) => !l || l.legacy || Object.keys(l).some(k => !Object.hasOwn(record.legs[i], k))) ||
        raw.implied !== record.implied || raw.loss !== record.loss) mismatch();
    return JSON.stringify(record);
  }

  // Find each saved ticket exactly once before constructing a new list.
  // Preserve the identities and relative order of all other current rows.
  function detach(records, targets, blocked) {
    const kept = [], removed = [];
    const found = new Set();
    records.forEach((r, i) => {
      const key = signature(r);
      if (blocked.has(key)) throw new Error('A ticket in this batch is already in the Tracker.');
      if (!targets.has(key)) { kept.push(r); return; }
      if (found.has(key) || pristine(r, ticket(r)) !== targets.get(key)) mismatch();
      found.add(key);
      removed.push([i, JSON.stringify(r)]);
    });
    if (found.size !== targets.size) mismatch();
    return {kept, removed};
  }

  function upcomingParlay(record, i, now) {
    const prefix = 'Ticket ' + (i+1) + ' — ';
    const legs = record.legs;
    if (record.source !== 'Imported odds' || legs.length < 2 ||
        legs.some(l => !l?.start || l.legacy) || new Set(legs.map(l => l.id)).size !== legs.length) {
      throw new Error(prefix + 'Choose a parlay from imported odds with at least two different events.');
    }
    const age = now - Date.parse(record.priceSnapshot);
    if (!Number.isFinite(age) || age < 0 || age > 86400000) {
      throw new Error(prefix + 'Include an odds snapshot from the last 24 hours.');
    }
    if (legs.some(l => Date.parse(l.start) <= now)) throw new Error(prefix + 'Every event must still be upcoming.');
    if (new Set(legs.map(l => new Date(l.start).toDateString())).size !== 1) {
      throw new Error(prefix + 'All events must start on the same local day.');
    }
  }

  function replace(existing, incoming, replaceText, now) {
    if (!Number.isFinite(now)) invalid('replacement time');
    const prior = parse(replaceText);
    if (prior.length !== 10 || incoming.length !== 10) throw new Error('Replacement requires exactly 10 old and 10 new tickets.');
    const originals = new Map(), replacements = new Map(), picks = new Set();
    function remember(target, raw, record) {
      const selection = JSON.stringify(selectionKey(record));
      if (picks.has(selection)) throw new Error('The two batches must contain distinct selections.');
      picks.add(selection);
      target.set(signature(record), pristine(raw, record));
    }
    prior.forEach((raw,i) => {
      const record = validate(raw,i);
      if (record.source !== 'Imported odds') mismatch();
      remember(originals, raw, record);
    });
    const fresh = incoming.map((raw,i) => {
      const record = validate(raw,i);
      requireStake(record,i);
      upcomingParlay(record,i,now);
      remember(replacements, raw, record);
      return record;
    });
    const {kept, removed} = detach(existing, originals, replacements);
    // Keep a private snapshot of precisely the ten verified originals. Undo
    // takes no external ticket input and cannot bypass the minimum for a new
    // import. Revalidate the replacement set before restoring any old row.
    function undo(current) {
      const {kept:records} = detach(current, replacements, originals);
      const prepend = Math.max(0, records.length - kept.length);
      for (const [position, text] of removed) records.splice(position + prepend, 0, JSON.parse(text));
      return {records, restored:removed.length};
    }
    return {records:[...fresh,...kept], added:10, replaced:10, duplicates:0, settled:0, open:10, manual:0, undo};
  }

  function merge(existing, rawString, {replaceText, now = Date.now()} = {}) {
    const incoming = parse(rawString);
    if (replaceText !== undefined) return replace(existing, incoming, replaceText, now);
    const seen = new Set(existing.map(signature)), fresh = [];
    const historical = new Set(existing.filter(r => r.stake < MoonStake.min).map(signature));
    for (const [i, raw] of incoming.entries()) {
      const record = validate(raw,i);
      const key = signature(record);
      if (seen.has(key) && (record.stake >= MoonStake.min || historical.has(key))) continue;
      requireStake(record,i);
      seen.add(key);
      fresh.push(record);
    }
    const open = fresh.filter(r => r.status === 'Open').length;
    const manual = fresh.filter(r => r.manual).length;
    return {records:[...fresh,...existing], added:fresh.length, duplicates:incoming.length - fresh.length,
      settled:fresh.length - open, open, manual};
  }
  globalThis.MoonTrackerImport = Object.freeze({merge, maxBytes, maxTickets});
})();
