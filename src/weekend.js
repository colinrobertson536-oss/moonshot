// Create a short, varied list of paper parlays from an already loaded board.
// Calendar boundaries and game-day grouping use the device's local time.
;(() => {
  'use strict';

  function days(now = Date.now()) {
    const today = new Date(now);
    if (!Number.isFinite(today.getTime())) return [];
    today.setHours(0,0,0,0);
    const friday = today.getDate() + 4 - (today.getDay() + 6) % 7;
    return [0,1,2].map(offset => {
      const date = new Date(today.getFullYear(), today.getMonth(), friday + offset);
      return {key:MoonSchedule.day({start:+date}), date, ended:date < today};
    });
  }

  // Ignore provider IDs, home/away order and small start-time changes when
  // recognizing the same matchup. A rematch on another day stays distinct.
  function identity(event) {
    const sport = MoonTicketLegs.sportKey(event);
    if (!sport || !event.start || !Array.isArray(event.outcomes)) return null;
    const names = event.outcomes.map(x => MoonScoreboard.name(x,sport));
    if (!names[0] || !names[1] || names[0] === names[1]) return null;
    const day = MoonSchedule.day(event);
    const key = JSON.stringify([day,sport,...names.slice(0,2).sort()]);
    return {day,key};
  }

  function market(event, now, dates, books) {
    const type = event.market?.key ?? event.market ?? event.marketKey;
    const status = event.status?.type?.state ?? event.status;
    if ((type != null && type !== 'h2h' && type !== 'moneyline') ||
        event.completed || event.live || event.inPlay || event.started || event.cancelled || event.canceled ||
        /^(?:in|live|in[_ -]?progress|post|final|complete[d]?|cancelled|canceled|postponed)$/i.test(status) ||
        !event.odds || typeof event.odds !== 'object' || Array.isArray(event.odds) ||
        !MoonTicketLegs.fromEvent(event,0) || !(Date.parse(event.start) > now)) return null;
    const date = event.start.slice(0,10);
    const midnight = new Date(date+'T00:00:00Z');
    if (!Number.isFinite(+midnight) || midnight.toISOString().slice(0,10) !== date) return null;
    const match = identity(event);
    if (!match || !dates.has(match.day)) return null;
    // Price the individual outcomes once. quote() drops incomplete books and
    // uses all complete books for the no-vig estimates, even with a filter.
    try {
      const choices = event.outcomes.map((_,index) =>
        MoonPricing.quote([event],[{id:event.id,index}],1,books));
      return {...match,event,choices,books:Object.keys(choices[0].returns)};
    } catch {
      return null;
    }
  }

  const signature = picks => JSON.stringify(picks.slice().sort());
  function tracked(records, byId) {
    const seen = new Set();
    for (const record of records) {
      if (!Array.isArray(record?.legs) || ![2,3].includes(record.legs.length)) continue;
      const keys = record.legs.map(leg => {
        const match = leg && (identity(leg) ?? byId.get(leg.id));
        return match?.key;
      });
      if (keys.every(Boolean)) seen.add(signature(keys));
    }
    return seen;
  }

  // Bound the combinatorial search on large boards. Sample a competitive
  // pool for each book, then compare each set across all its common books.
  function candidates(rows, seen, stake, random) {
    const lanes = new Map(), groups = new Set(), offers = [];
    for (const row of rows) {
      row.rank = Math.max(...row.choices.map(p=>p.probability)) + random()*.35;
      for (const book of row.books) {
        if (!lanes.has(book)) lanes.set(book,[]);
        lanes.get(book).push(row);
      }
    }
    function add(games) {
      const group = signature(games.map(r=>r.key));
      if (groups.has(group) || seen.has(group)) return;
      groups.add(group);
      const common = games[0].books.filter(b=>games.every(r=>r.books.includes(b)));
      const indices = [];
      function visit(i, probability) {
        if (i < games.length) {
          games[i].choices.forEach((pick,index) => {
            indices[i] = index;
            visit(i+1,probability*pick.probability);
          });
          return;
        }
        let gross = 0;
        for (const book of common) {
          const amount = games.reduce((value,r,j) => value*r.choices[indices[j]].returns[book],stake);
          gross = Math.max(gross,amount);
        }
        if (MoonPricing.overCap(gross) || !Number.isFinite(gross)) return;
        offers.push({games,group,indices:indices.slice(),multiplier:gross/stake,probability,jitter:random()*.22});
      }
      visit(0,1);
    }
    for (const lane of lanes.values()) {
      const pool = lane.sort((a,b)=>a.rank-b.rank).slice(0,14);
      for (let i=0; i<pool.length && groups.size<1000; i++) {
        for (let j=i+1; j<pool.length; j++) {
          add([pool[i],pool[j]]);
          for (let k=j+1; k<pool.length; k++) add([pool[i],pool[j],pool[k]]);
        }
      }
    }
    return offers;
  }

  function generate(events, {now=Date.now(),keys,books,stake=30,seed=0,records=[]} = {}) {
    const tickets = [], empty = {tickets,eligible:0};
    if (!Array.isArray(events) || !Array.isArray(records) || !MoonStake.valid(stake) || stake>=20000 ||
        (books != null && !Array.isArray(books)) || (keys != null && !Array.isArray(keys))) return empty;
    const dates = new Map(days(now).filter(d=>!d.ended && (!keys || keys.includes(d.key))).map(d=>[d.key,[]]));
    if (!dates.size) return empty;
    const counts = new Map(), matches = new Map(), byId = new Map();
    for (const e of events) counts.set(e?.id,(counts.get(e?.id)||0)+1);
    for (const e of events) {
      if (!e || counts.get(e.id)!==1) continue;
      const row = market(e,+now,dates,books);
      if (!row) continue;
      byId.set(e.id,row);
      if (!matches.has(row.key) || matches.get(row.key).books.length < row.books.length) matches.set(row.key,row);
    }
    for (const row of matches.values()) dates.get(row.day).push(row);
    const seen = tracked(records,byId);
    let state = Number(seed) >>> 0;
    const random = () => (state = (Math.imul(state,1664525)+1013904223) >>> 0) / 4294967296;
    const pool = [...dates.values()].flatMap(rows=>candidates(rows,seen,stake,random));
    const used = new Set(), exposure = new Map(), dayCounts = new Map();
    // Targets guide variety only. Actual payouts always come from the best
    // complete single-book quote. Never take both sides or repeat a game set.
    for (const target of [3,10,4,6,2.5,10,5,3.7,10,7]) {
      let best, minimum = Infinity;
      for (const option of pool) {
        const {games,group,indices,multiplier,probability,jitter} = option;
        if (used.has(group)) continue;
        let score = 1.65*Math.abs(Math.log(multiplier/target)) + jitter +
          .35*(dayCounts.get(games[0].day)||0) + Math.max(0,.08-probability)*16;
        if (target===10 && multiplier>=9 && multiplier<=11) score-=.65;
        for (let i=0; i<games.length; i++) {
          const prior = exposure.get(games[i]);
          if (prior && prior.index!==indices[i]) { score=Infinity; break; }
          score += .55*(prior?.count||0) + .45*Math.abs(.5-games[i].choices[indices[i]].probability);
        }
        if (score<minimum) {minimum=score;best=option;}
      }
      if (!best) break;
      const {games,indices,group} = best, day=games[0].day;
      const legs = games.map(({event},i)=>({id:event.id,index:indices[i]}));
      const quote = MoonPricing.quote(games.map(r=>r.event),legs,stake,books);
      tickets.push({...quote,stake,day,loss:1-quote.probability});
      used.add(group);
      dayCounts.set(day,(dayCounts.get(day)||0)+1);
      games.forEach((r,i)=>exposure.set(r,{index:indices[i],count:(exposure.get(r)?.count||0)+1}));
    }
    return {tickets,eligible:matches.size};
  }

  globalThis.MoonWeekend = Object.freeze({days,generate});
})();
