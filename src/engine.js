// A selection is always quoted by one provider for the entire ticket.
// This file also runs unchanged in a browser worker or a Node test process.
(() => {
  'use strict';
  const KEEP = 10;
  const metrics = ['gross', 'probability', 'expected'];
  const empty = { gross: 1, probability: 1, expected: 1 };

  // A multi-way market must contain an actionable quote for every outcome.
  // Use all complete markets for consensus, even when comparing fewer books.
  function markets(events, allowed, ceiling) {
    const seen = new Set(), lanes = new Map();
    for (const [position, event] of events.entries()) {
      if (!event || seen.has(event.id) || (!Number.isFinite(event.id) &&
        (typeof event.id !== 'string' || !event.id.trim()))) continue;
      const names = event.outcomes;
      if (!Array.isArray(names) || ![2, 3].includes(names.length) ||
        names.some(n => typeof n !== 'string' || !n.trim()) || new Set(names).size !== names.length) continue;
      const offers = new Map(), fair = names.map(() => 0);
      for (const [book, prices] of Object.entries(event.odds || {})) {
        if (!book.trim() || !Array.isArray(prices) || prices.length !== names.length ||
          !Array.from(prices).every(x => Number.isFinite(x) && x > 1 && x < ceiling)) continue;
        const overround = prices.reduce((sum, price) => sum + 1 / price, 0);
        prices.forEach((price, j) => { fair[j] += (1 / price) / overround; });
        offers.set(book, prices);
      }
      if (!offers.size) continue;
      seen.add(event.id);
      const outcomes = fair.map((p, index) => ({
        key: 3 * position + index, id: event.id, index, offers, probability: p / offers.size
      }));
      for (const [book, prices] of offers) {
        if (allowed && !allowed.has(book)) continue;
        if (!lanes.has(book)) lanes.set(book, []);
        lanes.get(book).push({ outcomes, prices });
      }
    }
    return [...lanes.values()].filter(rows => rows.length >= 2);
  }

  function compare(a, b, metric) {
    return b[metric] - a[metric] || b.gross - a.gross || b.probability - a.probability;
  }

  function retain(list, next, metric) {
    let i = list.length;
    if (i === KEEP && compare(next, list[i - 1], metric) >= 0) return;
    while (i && compare(next, list[i - 1], metric) < 0) {
      if (i < KEEP) list[i] = list[i - 1];
      i--;
    }
    list[i] = next;
  }

  function extend(previous, leg, price) {
    const gross = previous.gross * price;
    const probability = previous.probability * leg.probability;
    return { previous, leg, gross, probability, expected: gross * probability, seen: -1 };
  }

  // Count terms of the product of (1 + outcomeCount * x) up to the leg cap.
  function exhaustive(rows, cap, budget) {
    const counts = Array(cap + 1).fill(0);
    counts[0] = 1;
    let total = 0;
    for (const row of rows) {
      for (let j = cap; j > 0; j--) {
        const more = counts[j - 1] * row.prices.length;
        counts[j] += more;
        total += more;
      }
      if (total > budget) return false;
    }
    return true;
  }

  function enumerate(rows, cap, base, consider) {
    function step(start, size, previous) {
      for (let i = start; i < rows.length; i++) {
        const { prices, outcomes } = rows[i];
        for (let j = 0; j < prices.length; j++) {
          const next = extend(previous, outcomes[j], prices[j]);
          if (size >= 2) consider(next);
          if (size < cap) step(i + 1, size + 1, next);
        }
      }
    }
    step(0, 1, base);
  }

  // Large slates use bounded dynamic programming per sportsbook. Keeping the
  // 10 highest gross states at each size is exact for payout: any discarded
  // prefix has 10 better prefixes with the same possible future extensions.
  // Win chance and EV also keep representatives across log-payout intervals
  // below the target. Their rankings can be approximate on these slates.
  function bounded(rows, cap, base, target, bins, consider) {
    const scale = target > base.gross ? bins / (Math.log(target) - Math.log(base.gross)) : 0;
    const layers = Array.from({ length: cap + 1 }, () => ({
      gross: [], probability: [], expected: [], byChance: [], byValue: []
    }));
    layers[0].gross.push(base);
    for (let i = 0; i < rows.length; i++) {
      const { prices, outcomes } = rows[i];
      // Descend so a pick from this event is never used twice.
      for (let size = Math.min(i + 1, cap); size > 0; size--) {
        const src = layers[size - 1], dst = layers[size];
        for (const group of [src.gross, src.probability, src.expected, src.byChance, src.byValue]) {
          for (const previous of group) {
            if (!previous || previous.seen === i) continue;
            previous.seen = i;
            for (let j = 0; j < prices.length; j++) {
              const next = extend(previous, outcomes[j], prices[j]);
              if (size >= 2) consider(next);
              if (size === cap) continue;
              for (const metric of metrics) retain(dst[metric], next, metric);
              if (next.gross < target) {
                const slot = Math.min(bins - 1, Math.floor(Math.log(next.gross / base.gross) * scale));
                if (!dst.byChance[slot] || next.probability > dst.byChance[slot].probability) dst.byChance[slot] = next;
                if (!dst.byValue[slot] || next.expected > dst.byValue[slot].expected) dst.byValue[slot] = next;
              }
            }
          }
        }
      }
    }
  }

  // Reprice the union of local finalists at every selected book that can
  // quote all of the same picks. The input event order gives a canonical key.
  function merge(finalists, state, allowed, stake) {
    const picks = [];
    for (let s = state; s.leg; s = s.previous) picks.push(s.leg);
    picks.reverse();
    const key = picks.map(pick => pick.key).join(',');
    if (finalists.has(key)) return;
    const quotes = [];
    let book = null, gross = 0;
    for (const name of picks[0].offers.keys()) {
      if (allowed && !allowed.has(name)) continue;
      let amount = stake;
      for (const pick of picks) {
        const prices = pick.offers.get(name);
        if (!prices) { amount = 0; break; }
        amount *= prices[pick.index];
      }
      if (!amount) continue;
      quotes.push([name, amount]);
      if (amount > gross) { gross = amount; book = name; }
    }
    const probability = state.probability;
    const expected = gross * probability;
    const ticket = {
      legs: picks.map(({ id, index }) => ({ id, index })),
      book, returns: Object.fromEntries(quotes), gross, probability, ev: expected - stake
    };
    finalists.set(key, { gross, probability, expected, ticket });
  }

  function search(events, { stake, target = 0, maxLegs = 8, books } = {}) {
    if (!Array.isArray(events) || (books != null && !Array.isArray(books))) throw new TypeError('Expected a list of events and an optional list of books.');
    if (!Number.isFinite(stake) || stake <= 0 || !Number.isFinite(target) || target < 0) throw new RangeError('Use a positive stake and a nonnegative target.');
    if (!Number.isInteger(maxLegs) || maxLegs < 2 || maxLegs > 12) throw new RangeError('Use 2 to 12 picks.');
    const allowed = books == null ? null : new Set(books);
    const ceiling = Math.exp((Math.log(Number.MAX_VALUE) - Math.log(Math.max(1, stake))) / maxLegs);
    const lanes = markets(events, allowed, ceiling);
    const stats = { approximate: false, evaluated: 0 };
    const finalists = new Map();
    const budget = Math.max(40000, Math.floor(1200000 / Math.max(lanes.length, 1)));
    const work = lanes.reduce((sum, rows) => sum + rows.length * maxLegs * 2, 0);
    const bins = Math.min(120, Math.max(8, Math.floor(2000000 / Math.max(work, 1))));
    for (const rows of lanes) {
      const cap = Math.min(maxLegs, rows.length);
      const local = { gross: [], probability: [], expected: [] };
      const base = { ...empty, gross: stake, expected: stake, seen: -1 };
      let peak = null;
      function consider(next) {
        stats.evaluated++;
        if (!peak || compare(next, peak, 'gross') < 0) peak = next;
        if (next.gross < target) return;
        for (const metric of metrics) retain(local[metric], next, metric);
      }
      if (exhaustive(rows, cap, budget)) enumerate(rows, cap, base, consider);
      else {
        stats.approximate = true;
        bounded(rows, cap, base, target, bins, consider);
      }
      if (peak) merge(finalists, peak, allowed, stake);
      for (const metric of metrics) {
        for (const next of local[metric]) merge(finalists, next, allowed, stake);
      }
    }
    const candidates = [...finalists.values()].sort((a, b) => compare(a, b, 'gross'));
    const qualified = candidates.filter(x => x.gross >= target);
    const best = metric => qualified.sort((a, b) => compare(a, b, metric)).slice(0, KEEP).map(x => x.ticket);
    return { chance: best('probability'), payout: best('gross'), value: best('expected'), peak: candidates[0]?.ticket ?? null, stats };
  }

  globalThis.MoonEngine = Object.freeze({ search });
})();
