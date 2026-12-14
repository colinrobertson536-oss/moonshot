// A selection is always quoted by one provider for the entire ticket.
// This file also runs unchanged in a browser worker or a Node test process.
(() => {
  'use strict';
  const MAX_GROSS = 20000;

  // Keep calendar boundaries local to the device, including across DST changes.
  function calendarDay(start) {
    if (typeof start !== 'string' && typeof start !== 'number') return null;
    const date = new Date(start);
    if (!Number.isFinite(date.getTime())) return null;
    return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
  }

  // A multi-way market must contain an actionable quote for every outcome.
  // Use all complete markets for consensus, even when comparing fewer books.
  function markets(events, allowed, minChance, minLegs, bits, all, sameDay) {
    const seen = new Set(), coverage = new Map(), rows = [];
    for (const event of events) {
      if (!event || seen.has(event.id) || (!Number.isFinite(event.id) &&
        (typeof event.id !== 'string' || !event.id.trim()))) continue;
      const day = sameDay ? calendarDay(event.start) : 0;
      if (day === null) continue;
      const names = event.outcomes;
      if (!Array.isArray(names) || ![2, 3].includes(names.length) ||
        names.some(n => typeof n !== 'string' || !n.trim()) || new Set(names).size !== names.length) continue;
      const offers = new Map(), fair = names.map(() => 0);
      for (const [book, prices] of Object.entries(event.odds || {})) {
        if (!book.trim() || !Array.isArray(prices) || prices.length !== names.length ||
          !Array.from(prices).every(x => Number.isFinite(x) && x > 1)) continue;
        const overround = prices.reduce((sum, price) => sum + 1 / price, 0);
        prices.forEach((price, j) => { fair[j] += (1 / price) / overround; });
        offers.set(book, prices);
      }
      if (!offers.size) continue;
      seen.add(event.id);
      const outcomes = fair.map((p, index) => ({
        id: event.id, index, probability: p / offers.size
      })).filter(leg => leg.probability >= minChance);
      if (!outcomes.length) continue;
      const bit = bits.get(event.group) || 0;
      for (const book of offers.keys()) {
        if (allowed && !allowed.has(book)) continue;
        if (!coverage.has(book)) coverage.set(book, { mask: 0, count: 0 });
        const entry = coverage.get(book);
        entry.mask |= bit;
        entry.count++;
      }
      rows.push({ day, bit, offers, outcomes });
    }
    // Every viable book must cover every group. Keep over-cap prices in the
    // vectors too, since an expensive quote can disqualify a complete ticket.
    const names = [...coverage.keys()].filter(name => {
      const { count, mask } = coverage.get(name);
      return count >= minLegs && mask === all;
    });
    // Split only after global deduplication. All buckets share the same
    // book indexes, so their candidates can use the same ranking heaps.
    const buckets = new Map();
    for (const row of rows) {
      if (!names.some(name => row.offers.has(name))) continue;
      for (const leg of row.outcomes) {
        leg.prices = names.map(name => row.offers.get(name)?.[leg.index] ?? 0);
      }
      if (!buckets.has(row.day)) buckets.set(row.day, []);
      buckets.get(row.day).push(row);
    }
    return { buckets, names };
  }

  function compare(a, b, metric) {
    if (metric === 'near') return a.gap - b.gap || b.probability - a.probability || b.gross - a.gross || a.order - b.order;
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

  // Carry every common book through each prefix. A book may disappear on
  // the next event, so a prefix with *some* over-cap offers can still lead to
  // a qualifying ticket. A complete ticket must pass at its very best book.
  function extend(previous, leg, probability, nearGoal) {
    const quotes = new Array(leg.prices.length);
    let gross = 0, low = Infinity, count = 0;
    for (let i = 0; i < quotes.length; i++) {
      const raw = leg.prices[i] ? previous.quotes[i] * leg.prices[i] : 0;
      // Decimal prices can multiply to a few trillionths above the exact cap.
      const amount = quotes[i] = Math.abs(raw - MAX_GROSS) <= 1e-9 ? MAX_GROSS : raw;
      if (!amount) continue;
      count++;
      if (amount > gross) gross = amount;
      if (amount < low) low = amount;
    }
    if (low > MAX_GROSS) return null;
    return {
      previous, leg, quotes, gross, low, count, probability, expected: gross * probability,
      gap: nearGoal == null ? 0 : Math.abs(gross - nearGoal), seen: null, order: 0
    };
  }

  function bitCount(mask) {
    let n = 0;
    for (; mask; mask &= mask - 1) n++;
    return n;
  }

  // One traversal for all books. Run a lightweight feasibility pass with a
  // budget before doing exact work. Both passes prune by the probability
  // floor, outstanding groups and remaining slots.
  function enumerate(rows, base, config, budget, consider) {
    const { cap, minLegs, floor, all, nearGoal } = config;
    const maxP = new Float64Array(rows.length + 1);
    const future = new Uint16Array(rows.length + 1);
    for (let i = rows.length - 1; i >= 0; i--) {
      maxP[i] = Math.max(maxP[i + 1], ...rows[i].outcomes.map(leg => leg.probability));
      future[i] = future[i + 1] | rows[i].bit;
    }
    function step(start, size, prefix, missing, previous) {
      const end = rows.length - Math.max(0, minLegs - size);
      for (let i = start; i < end; i++) {
        if (prefix * maxP[i] < floor || (future[i] & missing) !== missing) break;
        if (--budget < 0) return false;
        const left = missing & ~rows[i].bit;
        if (left && bitCount(left) > cap - size) continue;
        for (const leg of rows[i].outcomes) {
          const p = prefix * leg.probability;
          if (p < floor) continue;
          const next = consider && extend(previous, leg, p, nearGoal);
          if (consider && !next) continue;
          if (consider && !left && size >= minLegs) consider(next);
          if (size < cap && !step(i + 1, size + 1, p, left, next)) return false;
        }
      }
      return true;
    }
    return step(0, 1, 1, all, base);
  }

  // Large slates: process each required group as a block, rarest first.
  // A fresh set of layers is started for each required group. An old prefix
  // can enter it only by picking at least one outcome from the new group.
  // This avoids keeping 2^groups sets of prefixes and protects sparse groups
  // from being crowded out by popular events earlier in the input.
  function bounded(rows, base, config, consider) {
    const { cap, minLegs, floor, bits, metrics, nearGoal } = config;
    const work = rows.length * cap * Math.max(4, base.quotes.length);
    const bins = Math.min(96, Math.max(8, Math.floor(6000000 / work)));
    const width = Math.min(16, Math.max(3, Math.ceil(bins / 6)));
    const pScale = floor > 0 && floor < 1 ? bins / -Math.log(floor) : 0;
    const amountScale = bins / (Math.log(MAX_GROSS) - Math.log(base.gross));
    const blocks = [...bits.values()].map(bit => rows.filter(row => row.bit === bit))
      .sort((a, b) => a.length - b.length);
    const optional = rows.filter(row => !row.bit);
    const create = () => Array.from({ length: cap + 1 }, () => ({
      gross: [], expected: [], probability: [], near: [], byChance: [], byAmount: [], cheapest: [], safest: []
    }));

    function remember(layer, next) {
      // Retain low-cost and high-chance paths for each individual book.
      // Even an expensive prefix might lose a book on a later leg.
      for (let i = 0; i < next.quotes.length; i++) {
        const value = next.quotes[i];
        if (!value || value > MAX_GROSS) continue;
        if (!layer.cheapest[i] || value < layer.cheapest[i].quotes[i]) layer.cheapest[i] = next;
        if (!layer.safest[i] || next.probability > layer.safest[i].probability) layer.safest[i] = next;
      }
      if (next.gross > MAX_GROSS) return;
      for (const metric of metrics) retain(layer[metric], next, metric, width);
      if (pScale) {
        const slot = Math.min(bins - 1, Math.floor(-Math.log(next.probability) * pScale));
        if (!layer.byChance[slot] || next.gross > layer.byChance[slot].gross) layer.byChance[slot] = next;
      }
      const slot = Math.min(bins - 1, Math.floor(Math.log(next.gross / base.gross) * amountScale));
      if (!layer.byAmount[slot] || next.probability > layer.byAmount[slot].probability) layer.byAmount[slot] = next;
    }

    let layers = create();
    layers[0].gross.push(base);
    for (let block = 0; block <= blocks.length; block++) {
      const required = block < blocks.length;
      const prior = required ? layers : null;
      if (required) layers = create();
      const remaining = required ? blocks.length - block - 1 : 0;
      for (const row of required ? blocks[block] : optional) {
        // Descending depths prevent reusing the same event. Reserve a slot
        // for each unprocessed group, even when its only event comes last.
        for (let size = cap - remaining; size > block; size--) {
          if (prior) advance(prior[size - 1]);
          advance(layers[size - 1]);
          function advance(layer) {
            for (const group of Object.values(layer)) {
              for (const previous of group) {
                if (!previous || previous.seen === row) continue;
                previous.seen = row;
                for (const leg of row.outcomes) {
                  const p = previous.probability * leg.probability;
                  if (p < floor) continue;
                  const next = extend(previous, leg, p, nearGoal);
                  if (!next) continue;
                  if (!remaining && size >= minLegs) consider(next);
                  if (size < cap) remember(layers[size], next);
                }
              }
            }
          }
        }
      }
    }
  }

  function ticket(state, names, stake) {
    if (state.ticket) return state.ticket;
    const legs = [];
    for (let s = state; s.leg; s = s.previous) legs.push({ id: s.leg.id, index: s.leg.index });
    const quotes = [];
    for (let i = 0; i < names.length; i++) if (state.quotes[i]) quotes.push([names[i], state.quotes[i]]);
    return state.ticket = {
      legs: legs.reverse(), book: names[state.quotes.indexOf(state.gross)], returns: Object.fromEntries(quotes),
      gross: state.gross, probability: state.probability, ev: state.expected - stake
    };
  }

  function search(events, {
    stake, minChance = 0, minLegs = 2, maxLegs = 8, books, limit = 10, requiredGroups = [], nearGoal = null, sameDay = false
  } = {}) {
    if (!Array.isArray(events) || (books != null && !Array.isArray(books))) throw new TypeError('Expected a list of events and an optional list of books.');
    if (!Number.isFinite(stake) || stake <= 0) throw new RangeError('Use a positive stake.');
    if (!Number.isFinite(minChance) || minChance < 0 || minChance > 1) throw new RangeError('Use a probability between 0 and 1.');
    if (!Number.isInteger(minLegs) || !Number.isInteger(maxLegs) || minLegs < 1 || minLegs > maxLegs || maxLegs > 12) throw new RangeError('Choose a valid range from 1 to 12 picks.');
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new RangeError('Request 1 to 1,000 results.');
    if (nearGoal != null && (!Number.isFinite(nearGoal) || nearGoal <= 0)) throw new RangeError('Use a positive return goal.');
    if (!Array.isArray(requiredGroups) || requiredGroups.length > 12 ||
      new Set(requiredGroups).size !== requiredGroups.length ||
      !Array.from(requiredGroups).every(g => typeof g === 'string' && g.trim())) {
      throw new RangeError('Choose up to 12 distinct groups.');
    }
    const allowed = books == null ? null : new Set(books);
    const bits = new Map(requiredGroups.map((name, i) => [name, 1 << i]));
    const all = (1 << bits.size) - 1;
    const { buckets, names } = markets(events, allowed, minChance, minLegs, bits, all, sameDay);
    const stats = { approximate: false, evaluated: 0, truncated: false };
    const heaps = { gross: [], probability: [], expected: [], near: [] };
    const metrics = ['gross', 'probability', 'expected'];
    if (nearGoal != null) metrics.push('near');
    const base = { gross: stake, probability: 1, quotes: names.map(() => stake), seen: null };
    let qualified = 0;
    function consider(next) {
      // Check the best complete quote before truncating any ranking.
      if (next.gross > MAX_GROSS || next.probability < minChance) return;
      stats.evaluated += next.count;
      next.order = ++qualified;
      if (qualified > limit) stats.truncated = true;
      for (const metric of metrics) retain(heaps[metric], next, metric, limit);
    }
    for (const rows of buckets.values()) {
      const cap = Math.min(maxLegs, rows.length);
      if (stake >= MAX_GROSS || bits.size > cap || cap < minLegs) continue;
      const config = { cap, minLegs, floor: minChance, bits, all, nearGoal, metrics };
      const budget = Math.max(60000, Math.floor(1800000 / names.length));
      if (cap === 1 || enumerate(rows, base, config, budget)) {
        enumerate(rows, base, config, Infinity, consider);
      } else {
        stats.approximate = stats.truncated = true;
        bounded(rows, base, config, consider);
      }
    }
    const best = metric => heaps[metric].sort((a, b) => compare(a, b, metric)).map(x => ticket(x, names, stake));
    const payout = best('gross');
    return { chance: best('probability'), payout, value: best('expected'), near: best('near'), peak: payout[0] ?? null, stats };
  }

  globalThis.MoonEngine = Object.freeze({ search });
})();
