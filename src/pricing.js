// Payout arithmetic uses decimal odds, including the returned stake. Probabilities
// are proportional no-vig market estimates. Multiplication assumes independent events.
(() => {
  'use strict';

  // The gross limit includes the returned stake. Allow only roundoff from
  // multiplying decimal prices, never a full cent or a rounded-up stake.
  const grossLimit = 20000;
  const overCap = gross => gross > grossLimit + 1e-9;
  function maxStake(decimal) {
    if (!Number.isFinite(decimal) || decimal <= 1) return null;
    const cents = Math.floor(grossLimit * 100 / decimal);
    return (overCap((cents + 1) / 100 * decimal) ? cents : cents + 1) / 100;
  }
  function capNotice(gross, decimal, minimum = 0) {
    if (!overCap(gross)) return '';
    const max = maxStake(decimal);
    if (max === null) return 'Over $20,000. Check the quoted odds.';
    if (max < minimum) return 'Over $20,000 even at the $' + minimum + ' paper minimum. Try fewer picks or shorter odds.';
    if (max === 0) return 'Over $20,000 even at a $0.01 stake. No positive stake in cents fits.';
    return 'Over $20,000. Maximum stake at these odds is ' +
      max.toLocaleString('en-US', {style:'currency',currency:'USD'}) + '.';
  }

  function validateStake(stake) {
    if (!Number.isFinite(stake) || stake <= 0) throw new RangeError('Enter a positive stake.');
  }
  function bookSet(books) {
    if (books == null) return null;
    if (!Array.isArray(books)) throw new TypeError('Expected a list of sportsbooks.');
    return new Set(books);
  }

  function market(event) {
    const names = event?.outcomes;
    if (!Array.isArray(names) || ![2, 3].includes(names.length) ||
      new Set(names).size !== names.length || names.some(v => typeof v !== 'string' || !v.trim())) return null;
    const sources = new Map();
    for (const [book, prices] of Object.entries(event.odds || {})) {
      if (!book.trim() || !Array.isArray(prices) || prices.length !== names.length ||
        !Array.from(prices).every(p => Number.isFinite(p) && p > 1 && p <= 100001)) continue;
      const total = prices.reduce((sum, p) => sum + 1 / p, 0);
      sources.set(book, { prices, fair: prices.map(p => (1 / p) / total) });
    }
    if (!sources.size) return null;
    const choices = names.map((_, index) => {
      let sum = 0, low = 1, high = 0;
      for (const { fair } of sources.values()) {
        const p = fair[index];
        sum += p;
        low = Math.min(low, p);
        high = Math.max(high, p);
      }
      return { id: event.id, index, sources, probability: sum / sources.size, low, high };
    });
    return { sources, choices };
  }

  function side(event,index) {
    const choices=market(event)?.choices;
    if(!choices?.[index])return {label:'',probability:null,favorite:false};
    const top=Math.max(...choices.map(c=>c.probability));
    const leaders=choices.filter(c=>Math.abs(c.probability-top)<1e-10);
    const probability=choices[index].probability;
    const favorite=leaders.includes(choices[index])&&leaders.length<choices.length;
    const label=leaders.length===choices.length?'Even matchup':favorite?
      (leaders.length>1?'Co-favorite':'Favorite'):event.outcomes[index]==='Draw'?'Draw':'Underdog';
    return {label,probability,favorite};
  }

  function select(events, legs) {
    if (!Array.isArray(legs) || !legs.length || legs.length > 12) throw new RangeError('Choose 1 to 12 picks.');
    const ids = new Set(legs.map(leg => leg?.id));
    if (ids.size !== legs.length) throw new Error('Choose only one outcome per event.');
    const found = new Map();
    for (const event of events) {
      if (event?.id == null || !ids.has(event.id)) continue;
      if (found.has(event.id)) throw new Error('Duplicate event ID.');
      found.set(event.id, market(event));
    }
    return legs.map(leg => {
      const pick = found.get(leg?.id)?.choices[leg?.index];
      if (!Number.isInteger(leg?.index) || !pick) throw new Error('This selection has no complete market.');
      return pick;
    });
  }

  function price(picks, stake, allowed) {
    const amounts = [];
    let book = null, gross = 0;
    for (const name of picks[0].sources.keys()) {
      if (allowed && !allowed.has(name)) continue;
      let amount = stake;
      for (const pick of picks) {
        const offer = pick.sources.get(name);
        if (!offer) { amount = 0; break; }
        amount *= offer.prices[pick.index];
      }
      if (!amount) continue;
      if (!Number.isFinite(amount)) throw new RangeError('Payout exceeds the calculation limit.');
      amounts.push([name, amount]);
      if (amount > gross) { gross = amount; book = name; }
    }
    if (!book) throw new Error('No selected sportsbook quotes all these picks together.');
    // low and high are products of per-leg extrema, not confidence bounds.
    const product = field => picks.reduce((p, pick) => p * pick[field], 1);
    const probability = product('probability');
    return {
      legs: picks.map(({ id, index }) => ({ id, index })), returns: Object.fromEntries(amounts), book, gross,
      probability, ev: probability * gross - stake, minSources: Math.min(...picks.map(p => p.sources.size)),
      low: product('low'), high: product('high')
    };
  }

  function quote(events, legs, stake, books, { references = false } = {}) {
    validateStake(stake);
    const picks = select(events, legs), allowed = bookSet(books);
    if (references && picks.length === 1) return single(picks[0], stake, allowed);
    return price(picks, stake, allowed);
  }

  // Never infer the quality of a price from that same book alone. Check
  // every other complete market individually at the offered payout as well.
  function single(pick, stake, allowed) {
    const ticket = price([pick], stake, allowed);
    let sum = 0, lowest = 1;
    for (const [book, { fair }] of pick.sources) {
      if (book === ticket.book) continue;
      const p = fair[pick.index];
      sum += p;
      lowest = Math.min(lowest, p);
    }
    const referenceCount = pick.sources.size - 1;
    const referenceProbability = referenceCount ? sum / referenceCount : null;
    const referenceEV = referenceCount ? referenceProbability * ticket.gross - stake : null;
    const qualifies = referenceCount >= 2 && ticket.probability >= 0.75 && lowest >= 0.75 &&
      ticket.ev > stake * 1e-12 && lowest * ticket.gross - stake > stake * 1e-12;
    return { ...ticket, referenceCount, referenceProbability, referenceEV, qualifies };
  }

  // A bounded illustration, not a globally optimal ticket. Take the ten
  // strongest single-event markets available per book, search 2–4 legs,
  // and reprice the full slip before applying the 9x to 11x gross window.
  function nearTen(lanes, stake, allowed) {
    let best = null;
    for (const [book, rows] of lanes) {
      const pool = rows.sort((a, b) => b.score - a.score).slice(0, 10);
      const picks = [];
      function visit(start, multiplier, probability) {
        for (let i = start; i < pool.length; i++) {
          const row = pool[i];
          const { prices } = row.sources.get(book);
          for (const choice of row.choices) {
            const next = multiplier * prices[choice.index];
            const chance = probability * choice.probability;
            if (next > 11 || overCap(next * stake) || chance < .01 || (best && chance < best.probability)) continue;
            picks.push(choice);
            if (next >= 9 && picks.length >= 2) {
              const candidate = price(picks, stake, allowed);
              if (!overCap(candidate.gross) && candidate.gross <= 11 * stake && (!best || chance > best.probability ||
                (chance === best.probability && candidate.gross > best.gross))) best = candidate;
            } else if (picks.length < 4) visit(i + 1, next, chance);
            picks.pop();
          }
        }
      }
      visit(0, 1, 1);
    }
    return best;
  }

  function suggestions(events, books, stake, now = Date.now()) {
    validateStake(stake);
    if (!Number.isFinite(now)) throw new RangeError('Use an epoch timestamp in milliseconds.');
    const allowed = bookSet(books), lanes = new Map(), ids = new Set();
    if (stake >= grossLimit) return { qualified:null, best:null, tenfold:null };
    let best = null, qualified = null;
    const better = (a, b) => !b || a.ev > b.ev || (a.ev === b.ev && a.probability > b.probability);
    for (const event of events) {
      const start = Date.parse(event?.start);
      if (!(start > now && start <= now + 86400000) || event.id == null || ids.has(event.id)) continue;
      const row = market(event);
      if (!row) continue;
      const names = [...row.sources.keys()].filter(name => !allowed || allowed.has(name));
      if (!names.length) continue;
      ids.add(event.id);
      for (const choice of row.choices) {
        if (choice.probability < .01) continue;
        const ticket = single(choice, stake, allowed);
        if (overCap(ticket.gross)) continue;
        if (better(ticket, best)) best = ticket;
        if (ticket.qualifies && better(ticket, qualified)) qualified = ticket;
      }
      for (const name of names) {
        if (!lanes.has(name)) lanes.set(name, []);
        const { prices } = row.sources.get(name);
        const score = Math.max(...row.choices.map(p => p.probability * prices[p.index]));
        lanes.get(name).push({ ...row, score });
      }
    }
    return { qualified, best, tenfold: nearTen(lanes, stake, allowed) };
  }

  // Round the minimum cover UP to cents, allowing for floating-point
  // representation of decimal odds at an exact cent boundary.
  function cover(stake, decimal) {
    const cents = 100 * stake / (decimal - 1);
    if (!Number.isFinite(cents) || cents > Number.MAX_SAFE_INTEGER) throw new RangeError('Cover size is too large.');
    return Math.max(1, Math.ceil(cents - 1e-8)) / 100;
  }
  function scenarios(stake, gross, otherStake, decimal) {
    validateStake(stake);
    if (!Number.isFinite(gross) || gross < stake || !Number.isFinite(otherStake) || otherStake < 0 ||
      !Number.isFinite(decimal) || decimal <= 1 || !Number.isFinite(otherStake * decimal)) {
      throw new RangeError('Check both stakes, the total return and the second decimal price.');
    }
    const net = otherStake * (decimal - 1);
    return {
      bothWin: gross - stake + net, firstOnly: gross - stake - otherStake,
      secondOnly: net - stake, bothLose: -stake - otherStake,
      breakEvenStake: cover(stake, decimal), breakEvenDecimal: otherStake ? 1 + stake / otherStake : null
    };
  }

  // A two-way opposite covers one route to a loss. Other misses on a
  // multi-event ticket can still lose both stakes. Do not invent a single
  // opposite for a three-way market, where another outcome remains.
  function hedge(events, legs, stake, gross, books, minimum = 0) {
    validateStake(stake);
    if (!Number.isFinite(minimum) || minimum < 0) throw new RangeError('Check the minimum stake.');
    if (!Number.isFinite(gross) || gross < stake) throw new RangeError('Check the original total return.');
    const picks = select(events, legs), allowed = bookSet(books);
    if (overCap(gross)) return null;
    const partial = picks.length > 1;
    const drawRisk = picks.some(p => p.sources.values().next().value.prices.length === 3);
    let best = null;
    for (const pick of picks) {
      const index = 1 - pick.index;
      let book = null, decimal = 0, amount = 0;
      for (const [name, { prices }] of pick.sources) {
        if (prices.length !== 2 || (allowed && !allowed.has(name))) continue;
        const price = prices[index];
        if (price <= decimal || stake / (price - 1) > grossLimit) continue;
        // Check the capped return at the actual paper stake. A shorter
        // price can still qualify when the highest price exceeds the cap.
        const required = Math.max(minimum, cover(stake, price));
        if (overCap(required * price)) continue;
        book = name; decimal = price; amount = required;
      }
      if (!book) continue;
      const result = scenarios(stake, gross, amount, decimal);
      const next = {
        id: pick.id, index, book, decimal, stake: amount, probability: 1 - pick.probability,
        winNet: result.firstOnly, coveredNet: result.secondOnly, uncoveredNet: partial ? result.bothLose : null,
        partial, drawRisk, balancedStake: partial ? null : gross / decimal
      };
      // Prefer retaining a nonnegative win scenario. Then cover the most
      // likely opposing outcome, using lower additional outlay to break ties.
      if (!best || (next.winNet >= 0 && best.winNet < 0) ||
        ((next.winNet >= 0) === (best.winNet >= 0) && (next.probability > best.probability ||
          (next.probability === best.probability && next.stake < best.stake)))) best = next;
    }
    return best;
  }

  // Keep long-shot probabilities readable without rounding a positive chance to zero.
  const compact=new Intl.NumberFormat('en-US',{notation:'compact',maximumSignificantDigits:3});
  function percent(p){
    if(!Number.isFinite(p)||p<0||p>1)return '—';
    if(p===0)return '0%';
    if(p<0.0001){
      const count=1/p;
      if(count>1e15)return 'Under 1 in a quadrillion';
      return '≈ 1 in '+compact.format(count);
    }
    if(p>0.9999&&p<1)return '>99.99%';
    return Number((p*100).toPrecision(4))+'%';
  }
  globalThis.MoonPricing = Object.freeze({ quote, suggestions, scenarios, hedge, side, percent, overCap, maxStake, capNotice });
})();

function sideTag(event,index){
  const side=MoonPricing.side(event,index);
  return `<span class="side-label ${side.favorite?'favorite-label':''}">${side.label}</span>`;
}
