// A selection is always quoted by one provider for the entire ticket.
// This file also runs unchanged in a browser worker or a Node test process.
(() => {
  'use strict';
  const metrics = ['gross', 'probability', 'expected'];

  // A multi-way market must contain an actionable quote for every outcome.
  // Use all complete markets for consensus, even when comparing fewer books.
  function markets(events, allowed, ceiling, minChance, minLegs) {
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
      })).filter(leg => leg.probability >= minChance);
      if (!outcomes.length) continue;
      for (const [book, prices] of offers) {
        if (allowed && !allowed.has(book)) continue;
        if (!lanes.has(book)) lanes.set(book, []);
        lanes.get(book).push({ outcomes, prices });
      }
    }
    return [...lanes.values()].filter(rows => rows.length >= minLegs);
  }

  function compare(a, b, metric) {
    return b[metric] - a[metric] || b.gross - a.gross || b.probability - a.probability || a.order - b.order;
  }

  // Keep the worst of the retained states at the root. Even a request for
  // 1,000 results only takes logarithmic time to insert a better candidate.
  function retain(heap, next, metric, limit) {
    if (heap.length < limit) {
      let i = heap.length;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (compare(next, heap[parent], metric) <= 0) break;
        heap[i] = heap[parent];
        i = parent;
      }
      heap[i] = next;
      return;
    }
    if (compare(next, heap[0], metric) >= 0) return;
    let i = 0;
    while (2 * i + 1 < limit) {
      let child = 2 * i + 1;
      if (child + 1 < limit && compare(heap[child + 1], heap[child], metric) > 0) child++;
      if (compare(next, heap[child], metric) >= 0) break;
      heap[i] = heap[child];
      i = child;
    }
    heap[i] = next;
  }

  function extend(previous, leg, price, probability) {
    const gross = previous.gross * price;
    return { previous, leg, gross, probability, expected: gross * probability, seen: -1, order: 0 };
  }

  // A new leg can only decrease probability. First perform a capped traversal
  // without allocations to decide whether exact enumeration is practical.
  // The suffix maximum skips branches that cannot take even one more pick.
  function enumerate(rows, cap, minLegs, floor, budget, base, consider) {
    const suffix = new Float64Array(rows.length + 1);
    for (let i = rows.length - 1; i >= 0; i--) {
      suffix[i] = Math.max(suffix[i + 1], ...rows[i].outcomes.map(leg => leg.probability));
    }
    function step(start, size, prefix, previous) {
      const end = rows.length - Math.max(0, minLegs - size);
      for (let i = start; i < end; i++) {
        if (prefix * suffix[i] < floor) break;
        const { prices, outcomes } = rows[i];
        for (const leg of outcomes) {
          if (--budget < 0) return false;
          const p = prefix * leg.probability;
          if (p < floor) continue;
          const next = consider && extend(previous, leg, prices[leg.index], p);
          if (consider && size >= minLegs) consider(next);
          if (size < cap && !step(i + 1, size + 1, p, next)) return false;
        }
      }
      return true;
    }
    return step(0, 1, 1, base);
  }

  // On large slates, retain multiple promising prefixes at each size and
  // high-return representatives across logarithmic probability bands. The
  // probability floor stays strict, but the ranking can be approximate.
  function bounded(rows, cap, minLegs, floor, base, bins, consider) {
    const scale = floor > 0 && floor < 1 ? bins / -Math.log(floor) : 0;
    const width = Math.min(16, Math.max(3, Math.ceil(bins / 6)));
    const layers = Array.from({ length: cap + 1 }, () => ({
      gross: [], probability: [], expected: [], byGross: [], byValue: []
    }));
    layers[0].gross.push(base);
    for (let i = 0; i < rows.length; i++) {
      const { prices, outcomes } = rows[i];
      // Descend so a pick from this event is never used twice.
      for (let size = Math.min(i + 1, cap); size > 0; size--) {
        const src = layers[size - 1], dst = layers[size];
        for (const group of [src.gross, src.probability, src.expected, src.byGross, src.byValue]) {
          for (const previous of group) {
            if (!previous || previous.seen === i) continue;
            previous.seen = i;
            for (const leg of outcomes) {
              const p = previous.probability * leg.probability;
              if (p < floor) continue;
              const next = extend(previous, leg, prices[leg.index], p);
              if (size >= minLegs) consider(next);
              if (size === cap) continue;
              for (const metric of metrics) retain(dst[metric], next, metric, width);
              if (scale) {
                const slot = Math.min(bins - 1, Math.floor(-Math.log(p) * scale));
                if (!dst.byGross[slot] || next.gross > dst.byGross[slot].gross) dst.byGross[slot] = next;
                if (!dst.byValue[slot] || next.expected > dst.byValue[slot].expected) dst.byValue[slot] = next;
              }
            }
          }
        }
      }
    }
  }

  // In a complete search, a global top-K ticket has to be top-K at the book
  // with its best price. Merge the three local shortlists and recompute the
  // whole slip across all eligible books. Event order gives a canonical key.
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
    finalists.set(key, { gross, probability, expected, ticket, order: state.order });
  }

  // A growing number of sportsbooks must not require storing a separate
  // copy of each ranking for every book at the same time.
  function trim(finalists, limit) {
    if (finalists.size <= 5 * limit) return;
    const rows = [...finalists.values()], keep = new Set();
    for (const metric of metrics) {
      rows.sort((a, b) => compare(a, b, metric));
      for (let i = 0; i < limit; i++) keep.add(rows[i]);
    }
    for (const [key, row] of finalists) if (!keep.has(row)) finalists.delete(key);
  }

  function search(events, { stake, minChance = 0, minLegs = 2, maxLegs = 8, books, limit = 10 } = {}) {
    if (!Array.isArray(events) || (books != null && !Array.isArray(books))) throw new TypeError('Expected a list of events and an optional list of books.');
    if (!Number.isFinite(stake) || stake <= 0) throw new RangeError('Use a positive stake.');
    if (!Number.isFinite(minChance) || minChance < 0 || minChance > 1) throw new RangeError('Use a probability between 0 and 1.');
    if (!Number.isInteger(minLegs) || !Number.isInteger(maxLegs) || minLegs < 1 || minLegs > maxLegs || maxLegs > 12) throw new RangeError('Choose a valid range from 1 to 12 picks.');
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new RangeError('Request 1 to 1,000 results.');
    const allowed = books == null ? null : new Set(books);
    const ceiling = Math.exp((Math.log(Number.MAX_VALUE) - Math.log(Math.max(1, stake))) / maxLegs);
    const lanes = markets(events, allowed, ceiling, minChance, minLegs);
    const stats = { approximate: false, evaluated: 0, truncated: false };
    const finalists = new Map();
    const budget = Math.max(50000, Math.floor(1600000 / Math.max(lanes.length, 1)));
    const work = lanes.reduce((sum, rows) => sum + rows.length * maxLegs * 2, 0);
    const bins = Math.min(100, Math.max(5, Math.floor(1600000 / Math.max(work, 1))));
    for (const rows of lanes) {
      const cap = Math.min(maxLegs, rows.length);
      const local = { gross: [], probability: [], expected: [] };
      const base = { gross: stake, probability: 1, expected: stake, seen: -1 };
      const before = stats.evaluated;
      function consider(next) {
        next.order = ++stats.evaluated;
        for (const metric of metrics) retain(local[metric], next, metric, limit);
      }
      if (cap === 1 || enumerate(rows, cap, minLegs, minChance, budget)) {
        enumerate(rows, cap, minLegs, minChance, Infinity, base, consider);
      } else {
        stats.approximate = stats.truncated = true;
        bounded(rows, cap, minLegs, minChance, base, bins, consider);
      }
      for (const next of new Set([...local.gross, ...local.probability, ...local.expected])) {
        merge(finalists, next, allowed, stake);
      }
      if (stats.evaluated - before > limit || finalists.size > limit) stats.truncated = true;
      trim(finalists, limit);
    }
    const candidates = [...finalists.values()];
    const best = metric => candidates.sort((a, b) => compare(a, b, metric)).slice(0, limit).map(x => x.ticket);
    const payout = best('gross');
    return { chance: best('probability'), payout, value: best('expected'), peak: payout[0] ?? null, stats };
  }

  globalThis.MoonEngine = Object.freeze({ search });
})();
