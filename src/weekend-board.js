// A Weekend import stays local and never populates the live feed or starts a request.
;(() => {
  'use strict';
  const maxAge=24*60*60*1000;
  const stamp=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
  const fresh=(time,now)=>Number.isFinite(time)&&time<=now&&now-time<=maxAge;
  function parse(raw,now=Date.now()){
    const at=stamp(raw?.timestamp);
    if(!fresh(at,now))throw new Error('Choose an odds snapshot timestamped within the past 24 hours.');
    if(!Array.isArray(raw.data)||!raw.data.length||raw.data.length>1000)throw new Error('Choose a timestamped moneyline board with up to 1,000 games.');
    const times=new Map(),rows=[];
    for(const g of raw.data){
      if(!g||g.completed||g.final||g.live||g.inPlay||g.in_play||g.started||g.canceled||g.cancelled||g.postponed||
         /^(?:in|live|in[_ -]?progress|post|final|completed?|cancelled|canceled|postponed)$/i.test(g.status?.type?.state??g.status)||
         !Array.isArray(g.bookmakers)||!(stamp(g.commence_time)>now))continue;
      let oldest=Infinity;
      const bookmakers=g.bookmakers.filter(b=>{
        if(!b||!Array.isArray(b.markets))return false;
        const updates=[b,...b.markets.filter(m=>m?.key==='h2h')].map(m=>m.last_update).filter(t=>t!=null).map(stamp);
        if(!updates.every(t=>fresh(t,now)))return false;
        oldest=Math.min(oldest,...(updates.length?updates:[at]));
        return true;
      });
      if(!bookmakers.length||times.has(g.id))continue;
      rows.push({...g,bookmakers});times.set(g.id,oldest);
    }
    const events=MoonOdds.parse(rows);
    if(!events.length)throw new Error('No upcoming games with recent, complete moneylines in this snapshot.');
    for(const e of events)e.priceTime=times.get(e.id)??at;
    return {events,at,books:null,imported:true};
  }
  const selected=(leg,events)=>events.find(e=>e.id===leg.id);
  function record(t,board,now=Date.now()){
    const {events,at}=board;
    if(!fresh(at,now))throw new Error('This board has expired. Use a newer snapshot.');
    if(!MoonStake.valid(t.stake))throw new Error('The minimum paper stake is $30.');
    if(!Array.isArray(t.legs)||t.legs.length<2||t.legs.length>3)throw new Error('Choose a two- or three-game parlay.');
    const legs=t.legs.map(l=>{
      const e=selected(l,events);
      if(!e||!(Date.parse(e.start)>now)||!MoonTicketLegs.fromEvent(e,l.index))throw new Error('One game has started or is unavailable. Generate again.');
      return MoonTicketLegs.fromEvent(e,l.index);
    });
    const days=new Set(legs.map(l=>MoonSchedule.day(l)));
    if(days.size!==1||!MoonWeekend.days(now).some(d=>!d.ended&&days.has(d.key)))throw new Error('Choose games on one day this weekend.');
    const match=l=>JSON.stringify([l.sportKey,...l.outcomes.slice(0,2).map(n=>MoonScoreboard.name(n,l.sportKey)).sort()]);
    if(new Set(legs.map(match)).size!==legs.length)throw new Error('Use distinct matchups.');
    const q=MoonPricing.quote(events,legs,t.stake,board.books);
    if(q.book!==t.book||q.gross!==t.gross||q.gross>20000||Math.abs(t.probability-q.probability)>1e-10)
      throw new Error('Prices or selected books have changed. Generate the tickets again.');
    const picks=legs.map(l=>{
      const e=selected(l,events),d=e.odds[q.book][l.index];
      const price=d>=2?'+'+Math.round((d-1)*100):'−'+Math.round(100/(d-1));
      return e.league+' · '+l.outcomes[l.index]+' ('+e.title+') '+price+' · '+MoonPricing.side(e,l.index).label;
    });
    const priceTime=Math.min(...legs.map(l=>selected(l,events).priceTime??at));
    if(!fresh(priceTime,now))throw new Error('A price has expired. Choose a recent board.');
    return {source:board.imported?'Imported odds':'Live odds',created:new Date(now).toISOString(),legs,stake:t.stake,
      book:q.book,gross:q.gross,probability:q.probability,picks,status:'Open',implied:t.stake/q.gross,
      loss:1-q.probability,priceSnapshot:new Date(priceTime).toISOString()};
  }
  function review(existing,packet,now=Date.now()){
    if(packet?.format!=='moonshot-weekend-v1')throw new Error('Choose a Weekend replacement file.');
    const board=parse(packet.board,now);
    const result=MoonTrackerImport.merge(existing,JSON.stringify(packet.replacements),{replaceText:JSON.stringify(packet.previous),now});
    for(const t of result.records.slice(0,result.added)){
      const expected=record(t,board,now);
      if(JSON.stringify(expected.legs)!==JSON.stringify(t.legs)||JSON.stringify(expected.picks)!==JSON.stringify(t.picks)||
          expected.priceSnapshot!==t.priceSnapshot||!Number.isFinite(t.probability))
        throw new Error('The games, selections or timestamps do not match the supplied board.');
    }
    return result;
  }
  globalThis.MoonWeekendBoard=Object.freeze({parse,record,review,fresh});
})();
