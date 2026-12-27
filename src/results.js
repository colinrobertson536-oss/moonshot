// ESPN event dates use Eastern time. Requests are shared by league and date.
// Tickets, prices, keys, room codes and team names stay on the device.
;(() => {
  'use strict';
  const hour=3600000;
  const eastern=new Intl.DateTimeFormat('en-US',{
    timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'
  });
  function day(value){
    const date=new Date(value);
    if(!Number.isFinite(date.getTime())) return '';
    const parts=Object.fromEntries(eastern.formatToParts(date).map(p=>[p.type,p.value]));
    return parts.year+parts.month+parts.day;
  }
  function validDate(date){
    if(typeof date!=='string'||!/^\d{8}$/.test(date))return false;
    const iso=date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6);
    const ms=Date.parse(iso+'T00:00Z');
    return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===iso;
  }
  const supported=leg=>!!leg&&Object.hasOwn(MoonScoreboard.sports,leg.sportKey);
  const active=r=>!r.manual&&(r.status==='Open'||(r.auto&&r.status==='Lost'));
  function prepare(record){
    return Array.isArray(record.legs)?record:{...record,legs:MoonTicketLegs.legacy(record)};
  }
  // A manual result (including manually re-opening a ticket) stays pinned
  // until the user explicitly resumes automatic checks for this ticket.
  function manual(r,status){
    if(!['Open','Won','Lost','Void'].includes(status))throw new Error('Unknown result.');
    return {...r,status,manual:true,auto:false};
  }
  function resume(r){
    return {...r,status:'Open',manual:false,auto:false,legs:r.legs.map(clearResult)};
  }
  function clearResult(leg){
    if(!leg)return null;
    const {final,checked,failed,live,...base}=leg;
    return base;
  }
  function confirmDates(r,dates){
    const legs=r.legs.map((leg,i)=>{
      if(!leg?.legacy||!supported(leg))return leg;
      if(!validDate(dates[i]))throw new Error('Choose the game date for each pick.');
      return {...clearResult(leg),date:dates[i]};
    });
    return {...r,legs,status:'Open',manual:false,auto:false};
  }
  function due(leg,now,force){
    if(!supported(leg)||leg.final)return false;
    const start=leg.legacy?Date.parse(leg.date?.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3')+'T00:00Z'):Date.parse(leg.start);
    if(!Number.isFinite(start)||start>now||leg.legacy&&(!validDate(leg.date)||leg.date>day(now)))return false;
    if(force||!leg.checked||leg.checked>now)return true;
    const age=now-start;
    if(age>7*24*hour)return false;
    // Games that may still be on: refresh the live score every 2 minutes.
    if(age<6*hour)return now-leg.checked>=2*60000;
    return now-leg.checked>=(age>24*hour?6*hour:15*60000);
  }
  function queryDates(leg){
    if(leg.legacy)return [leg.date];
    const start=Date.parse(leg.start);
    // Overnight events can belong to the previous scoreboard or fight card.
    return [...new Set([day(start),day(start-(leg.sportKey==='mma_mixed_martial_arts'?9:2)*hour)])];
  }
  async function getBoard(sportKey,date){
    if(!supported({sportKey})||!validDate(date))throw new Error('Invalid league or date.');
    if(typeof globalThis.moonScores==='function')return globalThis.moonScores(sportKey,date);
    const group=/^basketball_w?ncaab$/.test(sportKey)?'&groups=50':sportKey==='americanfootball_ncaaf'?'&groups=80':'';
    const response=await fetch('https://site.api.espn.com/apis/site/v2/sports/'+MoonScoreboard.sports[sportKey]+
      '/scoreboard?dates='+date+group+'&limit=500',{
        credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(18000)
      });
    if(!response.ok)throw new Error('Scores unavailable.');
    return response.json();
  }
  function settle(r,legs){
    const lost=legs.some(leg=>leg?.final?.status==='Lost');
    const won=legs.length>0&&legs.length===r.picks.length&&legs.every(leg=>leg?.final?.status==='Won');
    return {...r,legs,status:lost?'Lost':won?'Won':'Open',auto:lost||won};
  }
  function plan(records,now,force){
    const jobs=new Map(),links=new Map();
    for(const r of records){
      if(!active(r))continue;
      for(const leg of r.legs){
        if(!due(leg,now,force))continue;
        const keys=queryDates(leg).map(date=>leg.sportKey+':'+date);
        if(jobs.size+keys.filter(key=>!jobs.has(key)).length>24)continue;
        for(const key of keys)jobs.set(key,key.split(':'));
        links.set(leg,keys);
      }
    }
    return {jobs,links,now};
  }
  // Return patches against the exact objects read. Never resurrect removed
  // tickets or replace a manual change with a late network response.
  async function check(records,{now=Date.now(),force=false,request=getBoard,work=plan(records,now,force),canceled=()=>false}={}){
    const fetched=new Map(),pending=[...work.jobs.entries()],changes=new Map();
    let errors=0;
    async function worker(){
      while(pending.length&&!canceled()){
        const [key,[sport,date]]=pending.shift();
        try{
          const raw=await request(sport,date);
          globalThis.MoonLogos?.learn(sport,raw);
          if(!Array.isArray(raw?.events))throw new Error();
          fetched.set(key,MoonScoreboard.parse(sport,raw));
        }catch{errors++;}
      }
    }
    await Promise.all([worker(),worker()]);
    if(canceled())return {changes,errors};
    for(const r of records){
      if(!active(r)||!r.legs.some(leg=>work.links.has(leg)))continue;
      const legs=r.legs.map(leg=>{
        const keys=work.links.get(leg);
        if(!keys)return leg;
        if(keys.some(k=>!fetched.has(k)))return {...leg,failed:true,checked:now};
        let games=keys.flatMap(k=>fetched.get(k));
        if(leg.legacy)games=games.filter(e=>day(e.start)===leg.date);
        const final=MoonScoreboard.match(leg,games);
        const live=final?null:MoonScoreboard.live(leg,games);
        return {...leg,checked:now,failed:false,final:final||null,live:live?{...live,at:now}:null};
      });
      changes.set(r,settle(r,legs));
    }
    return {changes,errors};
  }
  globalThis.MoonResults=Object.freeze({day,validDate,prepare,manual,resume,confirmDates,plan,check,active,supported,getBoard});
})();
