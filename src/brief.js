// The desktop brief contains only daily strategy outcomes. Never copy a ticket
// or any of its fields beyond the validated calendar date and strategy name.
;(() => {
  'use strict';
  const strategies=['single','low','medium','high'];
  const statuses=['Open','Won','Lost','Void'];

  function build(history,now=Date.now()){
    const days=[];
    if(!Array.isArray(history)||!Number.isSafeInteger(now))return {days};
    const today=MoonSchedule.day({start:now});
    if(!today)return {days};
    // Calendar dates follow the local enrollment day even across DST changes.
    const first=new Date(now);
    first.setDate(first.getDate()-364);
    const oldest=MoonSchedule.day({start:+first});
    const seen=new Set();
    for(const r of history){
      const day=r?.cohort,strategy=r?.strategy;
      if(typeof day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(day)||day<oldest||day>today||
         !MoonResults.validDate(day.replaceAll('-',''))||!strategies.includes(strategy)||
         !statuses.includes(r.status)||r.stake!==30||!Number.isFinite(r.gross)||
         r.gross<30||MoonPricing.overCap(r.gross))continue;
      const created=typeof r.created==='string'?Date.parse(r.created):r.created;
      if(!Number.isSafeInteger(created)||created>now)continue;
      const slot=day+strategy;
      if(seen.has(slot))continue;
      seen.add(slot);
      const {status,netCents}=MoonStrategies.result(r,now);
      days.push({day,strategy,status,netCents});
    }
    days.sort((a,b)=>a.day===b.day?strategies.indexOf(a.strategy)-strategies.indexOf(b.strategy):
      a.day>b.day?-1:1);
    return {days};
  }

  globalThis.MoonBrief=Object.freeze({build});
})();
