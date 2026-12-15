// Daily comparisons read only the current board. There is deliberately no
// provider, refresh callback, API key, order path or Tracker writer here.
;(() => {
  'use strict';
  const key='moonshot.risk.v1';
  const day=start=>MoonSchedule.day({start});
  const validDate=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&MoonResults.validDate(s.replaceAll('-',''));
  const validTime=s=>typeof s==='string'&&Number.isFinite(Date.parse(s));
  const stamp=t=>new Date(t).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  const comparison=rows=>JSON.stringify(rows.map(({created,...quote})=>quote));
  const initial=()=>({history:[],enabled:false,startedAt:null,checks:{}});
  function valid(rows){
    if(!Array.isArray(rows))return false;
    const slots=new Set(),dates=new Set(),ids=['low','medium','high','single'];
    for(const r of rows){
      if(!r||!ids.includes(r.strategy)||!validDate(r.cohort)||!validTime(r.created)||!validTime(r.priceSnapshot)||
        !['Open','Won','Lost','Void'].includes(r.status)||typeof r.book!=='string'||!r.book||r.stake!==30||
        !Number.isFinite(r.gross)||r.gross<30||!Number.isFinite(r.probability)||r.probability<0||r.probability>1||
        !Array.isArray(r.legs)||!(r.strategy==='single'?[1]:[2,3]).includes(r.legs.length)||!Array.isArray(r.picks)||r.picks.length!==r.legs.length||
        !r.legs.every(leg=>leg&&MoonTicketLegs.fromEvent(leg,leg.index))||!r.picks.every(x=>typeof x==='string'))return false;
      dates.add(r.cohort);slots.add(r.cohort+r.strategy);
    }
    // Older three-parlay dates remain complete without a retroactive single.
    return slots.size===rows.length&&[...dates].every(d=>ids.slice(0,3).every(id=>slots.has(d+id)));
  }
  function validStore(data){
    return data&&valid(data.history)&&typeof data.enabled==='boolean'&&
      ((data.startedAt===null&&!data.enabled)||Number.isFinite(data.startedAt))&&data.checks&&
      typeof data.checks==='object'&&!Array.isArray(data.checks)&&
      Object.entries(data.checks).every(([k,v])=>validDate(k)&&typeof v==='string');
  }
  function missed(data,now){
    if(data.startedAt===null)return [];
    const first=day(data.startedAt),list=[],saved=new Set(data.history.map(r=>r.cohort));
    const d=new Date(now);d.setHours(12,0,0,0);
    for(let i=1;i<365;i++){
      d.setDate(d.getDate()-1);
      const date=day(+d);
      if(date<first)break;
      if(saved.has(date))continue;
      const reason=data.checks[date];
      list.push({date,reason:reason||'No check recorded. Moonshot may have been closed.'});
    }
    return list;
  }
  function create({currentBoard,storage,clock=Date.now}){
    let data=initial(),raw=null;
    let source='',message='',problem='',last='',busy=false,started=false;
    const listeners=new Set();
    const emit=()=>listeners.forEach(fn=>fn());
    const store=()=>storage??globalThis.localStorage;
    const state=()=>({...data,source,message,problem,last,busy,missed:missed(data,clock())});
    function read(){
      try{
        const a=store().getItem(key);
        if(!problem&&raw===a)return;
        const next=a===null?initial():JSON.parse(a);
        if(!validStore(next))throw new Error();
        data=next;raw=a;problem='';
      }catch{
        problem='Could not read the strategy history safely. Saving and checks are paused. Saved records remain untouched.';
      }
    }
    function write(next){
      if(problem||!validStore(next))throw new Error('Incomplete comparison. No records saved.');
      if(store().getItem(key)!==raw){
        read();throw new Error('Strategy history changed in another window. Check again.');
      }
      const text=JSON.stringify(next);
      if(text===raw)return;
      try{store().setItem(key,text);}
      catch{throw new Error('Could not save the comparison. Check available local storage.');}
      data=next;raw=text;
    }
    function inspect(now,rank){
      const today=day(now);
      let board;
      source='No odds loaded';
      try{board=currentBoard();}
      catch{source='No recent board available';}
      if(board)source=(board.marketSource||'Pregame board')+' · '+board.events.length+' games · '+stamp(board.at);
      const none=reason=>{message=reason;return [];};
      const saved=data.history.find(t=>t.cohort===today);
      if(saved){
        source=(saved.marketSource||saved.source||'Saved prices')+' · '+(saved.gamesCompared?saved.gamesCompared+' games compared · ':'')+stamp(saved.priceSnapshot);
        return none('Today’s tickets are saved. New prices won’t change them.');
      }
      if(!board)return none('Waiting for a live odds feed or a strategy price file. No tickets have been created today.');
      const maxAge=(board.imported?24:6)*3600000;
      if(!Number.isFinite(board.at)||board.at>now||now-board.at>maxAge)return none('No fresh board. The loaded odds expired or have an invalid time.');
      if(!board.events.some(e=>day(e.start)===today&&Date.parse(e.start)>now))
        return none('No upcoming games for today on the loaded board.');
      if(!rank)return none('Daily tracking is off. Preview today’s available games or enable automatic tracking.');
      const rows=MoonStrategies.preview(data.history,board,now);
      if(!rows.length)return none('No complete set today. All three tiers need distinct qualifying parlays with fresh pregame prices.');
      if(rows.length!==4||!valid(rows)||rows.some(r=>r.cohort!==today))throw new Error('Unexpected comparison. No records saved.');
      message='Three paper parlays and a single favorite are available for today.';
      return rows;
    }
    function enroll(next){
      write({...data,history:[...next,...data.history]});
      message='Today’s three parlays and single favorite are saved at $30 each on paper.';
    }
    function evaluate(){
      read();
      if(problem)return;
      const now=clock(),today=day(now),rows=inspect(now,data.enabled);
      if(rows.length)enroll(rows);
      if(data.startedAt!==null&&!data.history.some(r=>r.cohort===today)){
        const reason=data.enabled?'Last check · '+message:'Daily tracking was off at the last check.';
        if(data.checks[today]!==reason){
          const keys=Object.keys(data.checks).sort().slice(-365);
          const checks=Object.fromEntries(keys.map(k=>[k,data.checks[k]]));
          checks[today]=reason;
          write({...data,checks});
        }
      }
    }
    function refresh(){
      try{evaluate();}catch(e){message=e.message;}
      emit();
    }
    function setEnabled(enabled){
      read();
      const on=enabled===true;
      write({...data,enabled:on,startedAt:data.startedAt??(on?clock():null)});
      refresh();
    }
    function preview(){
      read();if(problem)throw new Error(problem);
      return inspect(clock(),true);
    }
    function confirm(prior){
      const next=preview();
      if(!next.length||!Array.isArray(prior)||comparison(next)!==comparison(prior))
        throw new Error('The board or date changed. Review today’s prices again.');
      enroll(next);emit();
    }
    async function check(force=false){
      refresh();
      if(busy||problem)return;
      const batch=data.history,now=clock(),work=MoonResults.plan(batch,now,force);
      if(!work.jobs.size){
        if(force){last='No started games awaiting results.';emit();}
        return;
      }
      busy=true;emit();
      try{
        const {changes,errors}=await MoonResults.check(batch,{now,work});
        // Same-object patches cannot replace newer dates or grades.
        const update=rows=>rows.map(r=>changes.get(r)??r);
        if(data.history.some(r=>changes.has(r)))write({...data,history:update(data.history)});
        last=errors?'Some scores unavailable. We’ll retry.':'Scores checked '+stamp(clock())+' · ESPN';
      }catch(e){last=e.message||'Could not check results.';}
      finally{busy=false;emit();}
    }
    function start(){
      if(started)return;
      started=true;
      const tick=()=>void check();
      const midnight=()=>{
        const now=clock(),next=new Date(now);next.setHours(24,0,0,0);
        setTimeout(()=>{tick();midnight();},Math.max(100,+next-now+50));
      };
      midnight();setInterval(tick,15*60000);
      window.addEventListener('online',tick);
      window.addEventListener('storage',event=>{
        if(event.key===key||event.key===null)refresh();
      });
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick();});
      tick();
    }
    read();
    return {state,start,refresh,check,preview,confirm,setEnabled,onChange:fn=>listeners.add(fn)};
  }
  globalThis.MoonDaily=Object.freeze({create});
})();
