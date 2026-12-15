// A paper comparison of upcoming moneyline favorites. The modeled chance of
// losing and the expected net both matter, even for a very short price.
;(() => {
  'use strict';

  function startTime(value) {
    if (typeof value === 'number') return new Date(value).getTime();
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return NaN;
    const date = value.slice(0, 10);
    const midnight = new Date(date + 'T00:00:00Z');
    if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date) return NaN;
    return Date.parse(value);
  }

  function moneyline(event) {
    const type = event.market?.key ?? event.market ?? event.marketKey;
    if (type != null && type !== 'h2h' && type !== 'moneyline') return false;
    const names = event.outcomes;
    return Array.isArray(names) && (names.length === 2 || (names.length === 3 && names[2] === 'Draw')) &&
      !names.slice(0, 2).includes('Draw') && event.odds && typeof event.odds === 'object' && !Array.isArray(event.odds);
  }

  function list(events, options) {
    const {books, stake, now = Date.now(), floor = .75, period = 'all', group = '', positive = false} = options ?? {};
    if (!Array.isArray(events) || !Number.isFinite(stake) || stake <= 0 || stake >= 20000 ||
        !Number.isFinite(now) || !Number.isFinite(new Date(now).getTime()) ||
        !Number.isFinite(floor) || floor < 0 || floor > 1 || typeof positive !== 'boolean' ||
        !['all', 'today', '24h'].includes(period) || typeof group !== 'string' ||
        (books != null && (!Array.isArray(books) || !books.length))) return [];
    const minimum = Math.max(.75, floor);
    const today = period === 'today' && MoonSchedule.day({start:now});
    // Reject both copies, even if period or league filters would hide one.
    const counts = new Map(), rows = [];
    for (const event of events) {
      const id = event?.id;
      if ((typeof id === 'string' && id.trim()) || Number.isSafeInteger(id)) {
        counts.set(id, (counts.get(id) || 0) + 1);
      }
    }
    for (const event of events) {
      if (counts.get(event?.id) !== 1 || event.completed || !moneyline(event)) continue;
      const start = startTime(event.start);
      if (!(start > now) || (today && today !== MoonSchedule.day(event)) ||
          (period === '24h' && start > now + 86400000) || (group && group !== MoonSchedule.group(event))) continue;
      const index = event.outcomes.findIndex((_, i) => {
        const side = MoonPricing.side(event, i);
        return side.favorite && side.probability >= minimum;
      });
      if (index === -1) continue;
      let ticket;
      try {
        ticket = MoonPricing.quote([event], [{id:event.id, index}], stake, books, {references:true});
      } catch {
        // The selected books may have no complete price on this event.
        continue;
      }
      if (ticket.minSources < 3 || MoonPricing.overCap(ticket.gross) || (positive && !ticket.qualifies)) continue;
      const decimal = event.odds[ticket.book][index];
      rows.push({...ticket, stake, event, index, decimal, implied:1 / decimal, loss:1 - ticket.probability});
    }
    return rows.sort((a, b) => b.probability - a.probability || b.ev - a.ev);
  }

  globalThis.MoonPaperScreen = Object.freeze({list});
})();
