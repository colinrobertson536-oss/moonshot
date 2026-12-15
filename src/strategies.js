// Forward paper test. The three parlays and single share a pregame slate. Never
// rebuild a past ticket from today's prices or use an outcome to rank a pick.
;(() => {
  'use strict';
  const strategies=['low','medium','high','single'], stake=30;
  const periods=Object.freeze([7,30,90,365]);
  const time=x=>typeof x==='string'?Date.parse(x):Number.isFinite(x)?x:NaN;
  const cents=x=>Math.round((x+Number.EPSILON*x)*100);
  const order=(a,b)=>a<b?-1:a>b?1:0;
  const fresh=(at,now,board)=>Number.isSafeInteger(at)&&Number.isFinite(new Date(at).getTime())&&
    at<=now&&now-at<=(board.imported===true?24:6)*3600000;
  const absoluteStart=/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

  function matchup(e){
    const sport=MoonTicketLegs.sportKey(e);
    if(!sport||!Array.isArray(e.outcomes))return null;
    const [a,b]=e.outcomes.slice(0,2).map(n=>MoonScoreboard.name(n,sport)).sort();
    return a&&b&&a!==b?JSON.stringify([sport,a,b]):null;
  }

  function price(e,board,now){
    const market=e.market?.key??e.market??e.marketKey;
    const status=e.status?.type?.state??e.status;
    const start=Date.parse(e.start),at=e.priceTime===undefined?board.at:e.priceTime;
    if((market!=null&&market!=='h2h'&&market!=='moneyline')||e.completed||e.final||e.live||
       e.inPlay||e.in_play||e.started||e.cancelled||e.canceled||e.postponed||e.status?.type?.completed||
       /^(?:status_)?(in|live|in[_ -]?progress|post|final|completed?|cancelled|canceled|postponed)$/i.test(status)||
       !(start>now)||!absoluteStart.test(e.start)||!fresh(at,now,board)||e.outcomes?.length!==2||
       !MoonResults.supported(MoonTicketLegs.fromEvent(e,0))||
       !MoonResults.validDate(e.start.slice(0,10).replaceAll('-',''))||
       !e.odds||typeof e.odds!=='object'||Array.isArray(e.odds))return null;
    const key=matchup(e);
    if(!key)return null;
    try{
      // Unit prices keep the inner search small. The full winning tickets
      // are independently repriced with the group's $30 stake below.
      const choices=[0,1].map(index=>MoonPricing.quote([e],[{id:e.id,index}],1,board.books));
      return {event:e,key,start,at,choices,books:Object.keys(choices[0].returns)};
    }catch{return null;}
  }

  function rank(rows){
    const best={};
    function consider(games){
      const books=games[0].books.filter(book=>games.every(g=>Object.hasOwn(g.choices[0].returns,book)));
      if(!books.length)return;
      for(let mask=0;mask<2**games.length;mask++){
        const picks=games.map((g,i)=>g.choices[(mask>>i)&1]);
        const p=picks.reduce((total,q)=>total*q.probability,1);
        if(p<.05)continue;
        const single=games.length===1;
        if(single&&!MoonPricing.side(games[0].event,mask).favorite)continue;
        const name=single?'single':p>=.50?'low':p>=.25?'medium':'high';
        let gross=0;
        for(const book of books){
          const amount=picks.reduce((total,q)=>total*q.returns[book],stake);
          gross=Math.max(gross,amount);
        }
        if(!Number.isFinite(gross)||MoonPricing.overCap(gross))continue;
        const ev=gross*p-stake,current=best[name];
        if(!current||p>current.p||(p===current.p&&ev>current.ev)){
          best[name]={ev,p,games,legs:picks.map(q=>q.legs[0])};
        }
      }
    }
    for(let i=0;i<rows.length;i++){
      consider([rows[i]]);
      for(let j=i+1;j<rows.length;j++){
        consider([rows[i],rows[j]]);
        for(let k=j+1;k<rows.length;k++)consider([rows[i],rows[j],rows[k]]);
      }
    }
    return best;
  }

  function record(strategy,cohort,chosen,board,created,priceSnapshot){
    const events=chosen.games.map(g=>g.event);
    const q=MoonPricing.quote(events,chosen.legs,stake,board.books);
    const legs=events.map((e,i)=>MoonTicketLegs.fromEvent(e,q.legs[i].index));
    const picks=events.map((e,i)=>{
      const index=legs[i].index,d=e.odds[q.book][index];
      const odds=d>=2?'+'+Math.round((d-1)*100):'−'+Math.round(100/(d-1));
      const title=e.title||e.outcomes.join(' vs ');
      return (e.league||legs[i].sportKey)+' · '+e.outcomes[index]+' ('+title+') '+odds+' · '+MoonPricing.side(e,index).label;
    });
    return {strategy,cohort,source:board.imported?'Imported odds':'Live odds',created,priceSnapshot,
      legs,picks,stake,book:q.book,gross:q.gross,probability:q.probability,ev:q.ev,
      implied:stake/q.gross,loss:1-q.probability,status:'Open'};
  }

  function preview(history,board,now=Date.now()){
    if(!Array.isArray(history)||!Array.isArray(board?.events)||board.events.length>1000||
       (board.books!=null&&!Array.isArray(board.books))||!Number.isSafeInteger(now)||
       !fresh(board.at,now,board))return [];
    const today=MoonSchedule.day({start:now});
    if(!today)return [];
    const ids=new Set(),pending=new Set(),seen=new Map(),eligible=[];
    // Pin the original local date and the same events in the active timezone.
    // A moved fixture can also acquire a new ID. Wait for the original result
    // before treating a repeat pairing as a fresh opportunity.
    for(const r of history){
      if(!strategies.includes(r?.strategy))continue;
      if(r.cohort===today)return [];
      for(const leg of Array.isArray(r.legs)?r.legs:[]){
        if(!leg)continue;
        if(MoonSchedule.day(leg)===today)return [];
        ids.add(leg.id);
        if(!leg.final&&r.status!=='Void')pending.add(matchup(leg));
      }
    }
    for(const e of board.events)seen.set(e?.id,(seen.get(e?.id)||0)+1);
    for(const e of board.events){
      if(!e||seen.get(e.id)!==1||ids.has(e.id)||MoonSchedule.day(e)!==today)continue;
      const g=price(e,board,now);
      if(g&&!pending.has(g.key))eligible.push(g);
    }
    const used=new Set(),rows=[];
    for(const g of eligible.sort((a,b)=>a.start-b.start||order(a.key,b.key)||order(a.event.id,b.event.id))){
      if(used.has(g.key))continue;
      rows.push(g);
      used.add(g.key);
      if(rows.length===24)break;
    }
    const best=rank(rows);
    if(!strategies.every(s=>best[s]))return [];
    const created=new Date(now).toISOString();
    const snapshot=new Date(Math.min(board.at,...rows.map(g=>g.at))).toISOString();
    return strategies.map(s=>({
      ...record(s,today,best[s],board,created,snapshot),
      marketSource:board.marketSource||(board.imported?'Strategy snapshot':'Live feed'),
      gamesCompared:rows.length
    }));
  }

  function decided(r){
    // checked is fixed when MoonResults first finds a final for that leg.
    // A later result on a losing parlay must not move its recorded loss.
    const legs=Array.isArray(r.legs)?r.legs:[];
    const confirmations=legs.filter(l=>l?.final?.status===r.status).map(l=>time(l.checked)).filter(Number.isFinite);
    if(r.status==='Lost'&&confirmations.length)return Math.min(...confirmations);
    if(r.status==='Won'&&confirmations.length&&confirmations.length===legs.length)return Math.max(...confirmations);
    return time(r.settledAt??r.resolvedAt);
  }

  // Use the same settlement time and cent rounding in the ticket list, the
  // matched comparison and the chart. A future confirmation is still open.
  function result(r,now){
    const at=decided(r),winCents=cents(r.gross)-stake*100;
    if(r.status==='Void'&&!(at>now))return {status:'Void',netCents:null,winCents};
    if(!['Won','Lost'].includes(r.status)||!(at>=time(r.created)&&at<=now))
      return {status:'Open',netCents:null,winCents};
    return {status:r.status,netCents:r.status==='Won'?winCents:-stake*100,winCents,at};
  }

  function summary(rows,now){
    let open=0,wins=0,losses=0,voids=0;
    const outcomes=new Map();
    for(const r of rows){
      const {status,at,netCents}=result(r,now);
      if(status==='Void'){voids++;continue;}
      if(status==='Open'){open++;continue;}
      if(status==='Won')wins++;else losses++;
      outcomes.set(at,(outcomes.get(at)||0)+netCents);
    }
    let balance=0,peak=0,drawdown=0;
    const points=[];
    // Combine simultaneous results before measuring drawdown. Storage order
    // should never decide whether the chart shows a temporary peak or dip.
    for(const [time,delta] of [...outcomes].sort((a,b)=>a[0]-b[0])){
      balance+=delta;
      peak=Math.max(peak,balance);
      drawdown=Math.max(drawdown,peak-balance);
      points.push({time,profit:balance/100});
    }
    const settled=wins+losses,settledStake=settled*stake;
    return {count:rows.length,stake:rows.length*stake,open,exposure:open*stake,wins,losses,voids,
      settled,settledStake,profit:balance/100,roi:settled?balance/(100*settledStake):null,
      drawdown:drawdown/100,points};
  }

  function recent(history,now,days){
    const since=now-days*86400000;
    return (Array.isArray(history)?history:[]).filter(r=>{
      const created=time(r?.created);
      return strategies.includes(r?.strategy)&&r.stake===stake&&created>since&&created<=now&&
        Number.isFinite(r.gross)&&r.gross>=stake&&!MoonPricing.overCap(r.gross);
    });
  }

  function byStrategy(records,now){
    const groups=Object.fromEntries(strategies.map(s=>[s,[]]));
    for(const r of records)groups[r.strategy].push(r);
    return Object.fromEntries(Object.entries(groups).map(([s,rows])=>[s,summary(rows,now)]));
  }

  function stats(history,now=Date.now()){
    return byStrategy(recent(history,now,365),now);
  }

  // Select by save time once so totals, chart and benchmark share a window.
  // Only count a matched date when both the parlay and the single settled.
  function performance(history,now,days=365){
    if(!periods.includes(days))throw new RangeError('Unknown strategy period.');
    const records=recent(history,now,days),dates=new Map();
    for(const r of records){
      if(!dates.has(r.cohort))dates.set(r.cohort,{});
      dates.get(r.cohort)[r.strategy]=r;
    }
    let participating=0;
    const pairs=[];
    for(const {low,single} of dates.values()){
      if(!low||!single)continue;
      participating++;
      if(result(low,now).netCents!==null&&result(single,now).netCents!==null)pairs.push(low,single);
    }
    const {low,single}=byStrategy(pairs,now);
    return {stats:byStrategy(records,now),total:summary(records,now),
      matched:{low,single,participating,saved:dates.size}};
  }

  globalThis.MoonStrategies=Object.freeze({preview,stats,periods,performance,result});
})();
