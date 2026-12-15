// UI and local scheduling for hypothetical tickets. No connection to a sportsbook.
;(() => {
  'use strict';
  const prefsKey='moonshot.checkScores.v1';
  const results=MoonResults;
  const iso=day=>day?day.slice(0,4)+'-'+day.slice(4,6)+'-'+day.slice(6):'';
  const stamp=value=>new Date(value).toLocaleString('en-US',{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  function create({$,html,esc,btn,icon,metric,money,moment,sign,read,board,write,notify,show,close,report}){
    let enabled=true,busy=false,last='',generation=0,repeat=false;
    try{enabled=localStorage.getItem(prefsKey)!=='off';}catch{}
    const hasDates=r=>r.legs.some(leg=>leg?.legacy&&results.supported(leg));
    const needsDate=r=>r.legs.some(leg=>leg?.legacy&&results.supported(leg)&&!leg.date);
    const editable=r=>r.manual||r.status!=='Open'&&!r.auto;
    function describe(leg){
      if(!results.supported(leg))return ['Manual','No automatic score coverage'];
      if(leg.legacy&&!leg.date)return ['Set date','Older ticket · Confirm the event date'];
      const time=leg.legacy?iso(leg.date)+' ET':stamp(leg.start);
      if(leg.final)return [leg.final.status,time+' · '+leg.final.score];
      if(leg.failed)return ['Retry','Scores unavailable · '+time];
      if(leg.legacy?leg.date>results.day(Date.now()):Date.parse(leg.start)>Date.now())return ['Upcoming',time];
      if(leg.checked&&(leg.legacy?leg.date<results.day(leg.checked):leg.checked-Date.parse(leg.start)>12*3600000))
        return ['Review','No verified final · '+time];
      return ['Pending',time+' · Waiting for a final'];
    }
    function card(r,i,open){
      const legs=r.legs,manual=editable(r);
      const picks=r.picks.map((pick,j)=>{
        const [status,detail]=describe(legs[j]);
        return `<div class="score-leg"><div>${esc(pick)}<small>${esc(detail)}</small></div>
          <strong class="grade" data-grade="${esc(status)}">${esc(status)}</strong></div>`;
      }).join('');
      const won=legs.filter(l=>l?.final?.status==='Won').length;
      const lost=legs.filter(l=>l?.final?.status==='Lost').length;
      const review=legs.filter(l=>['Manual','Set date','Review'].includes(describe(l)[0])).length;
      const pending=legs.length-won-lost-review;
      const progress=[[won,'won'],[lost,'lost'],[pending,'pending'],[review,'to review']]
        .filter(([n])=>n>0).map(([n,name])=>' · '+n+' '+name).join('');
      const dateNeeded=needsDate(r),covered=legs.some(results.supported);
      const manualNeeded=legs.some(l=>!results.supported(l)||describe(l)[0]==='Review');
      const state=manual?'Manual result':r.auto?(r.status==='Won'?'Would have won':'Would have lost'):dateNeeded?'Game date needed':manualNeeded?'Review picks':enabled?'Awaiting finals':'Auto-check off';
      const payout=r.status==='Won'?money(r.gross-r.stake)+' net':r.status==='Lost'?money(-r.stake)+' net':
        r.status==='Void'?'Stake returned':money(r.gross)+' potential return';
      return `<article class="panel section score-ticket">
        <div class="between"><h3>${esc(r.book)} · ${r.picks.length===1?'Single':r.picks.length+' legs'}</h3>
          <div class="row"><small>${state}</small>
          <select class="grade" data-grade="${esc(r.status)}" aria-label="Ticket ${i+1} result" data-result="${i}">${['Open','Won','Lost','Void'].map(s=>`<option ${s===r.status?'selected':''}>${s}</option>`).join('')}</select>
          ${btn('remove','Remove','trash-2','iconbtn',i)}</div></div>
        <p class="note">Saved ${stamp(r.created)} · ${esc(r.source)} · ${money(r.stake)} stake · <strong class="${r.status==='Won'?'positive':r.status==='Lost'?'negative':''}">${payout}</strong>${r.status==='Lost'?' · '+money(r.gross)+' if all picks had won':''}</p>
        ${r.paperScreen?`<p class="hint">Free Money · Paper simulation · At save time, ${esc(MoonPricing.percent(r.implied))} implied · ${esc(MoonPricing.percent(r.loss))} estimated loss risk</p>`:''}
        ${!manual&&dateNeeded?'<p class="hint">This ticket was saved without start times. Confirm the dates once to check these picks.</p>':''}
        ${!manual&&r.status==='Open'&&manualNeeded?'<p class="hint">Some picks have no verified winner. Use the result menu to settle this ticket yourself.</p>':''}
        <div class="row score-controls">${manual&&covered?btn('resumeGrades','Resume auto-check','rotate-ccw','secondary',i):''}
        ${!manual&&hasDates(r)?btn('ticketDates',dateNeeded?'Set dates':'Edit dates','','secondary',i):''}</div>
        <details data-ticket="${i}" ${open?'open':''}><summary>View selections${progress}</summary>${picks}</details>
      </article>`;
    }
    function render(){
      const records=read();
      const win=records.filter(r=>r.status==='Won'),lost=records.filter(r=>r.status==='Lost');
      const net=win.reduce((s,r)=>s+r.gross-r.stake,0)-lost.reduce((s,r)=>s+r.stake,0);
      const open=new Set([...$('tracker').querySelectorAll('[data-ticket][open]')].map(d=>+d.dataset.ticket));
      const expanded=$('scoreInfo')?.open;
      const canCheck=records.some(r=>results.active(r)&&r.legs.some(l=>results.supported(l)&&!l.final&&(!l.legacy||l.date)));
      html('tracker',`<div class="heading"><div><h1>Paper tracker</h1><p class="muted">Hypothetical tickets saved on this device</p></div>
        <div class="row">${btn('history','Backtest','flask-conical')}${records.length?btn('export','Export JSON','download'):''}</div></div>
        <div class="panel score-summary">
          <div class="stats">${metric('Open tickets',records.filter(r=>r.status==='Open').length)}${metric('Wins / losses',win.length+' / '+lost.length)}${metric('Settled net',money(net),sign(net))}</div>
          <div class="score-settings">
            <label class="check"><input type="checkbox" id="autoGrades" ${enabled?'checked':''}>Auto-check results</label>
            <span class="muted" id="scoreStatus" role="status"></span>
            <button class="secondary" data-action="checkGrades" id="checkGrades" ${!canCheck?'hidden':''}>${icon('rotate-ccw')} Check now</button>
          </div>
          <details id="scoreInfo" ${expanded?'open':''}><summary>How results work</summary>
            <p>Moonshot checks ESPN scoreboards when you open the app and every 15 minutes while it’s open. Only the league and date are requested. Checks use no odds credits. Older games are checked less often. After a week, use Check now.</p>
            <p>Coverage includes NFL, college football, men’s and women’s college basketball, UFC, NBA, WNBA, MLB and NHL. A verified loss settles a parlay immediately. A win requires every leg to win. Ties, unclear matches and unsupported picks need review.</p>
            <p>Use the result menu to override a ticket. Manual results stay fixed until you resume checks. Open and void tickets are excluded from net. Sportsbook rules and official payouts can differ.</p>
          </details>
        </div>`+
        (records.length?records.map((r,i)=>card(r,i,open.has(i))).join(''):
        `<div class="panel empty">${icon('ticket')}<h2>No paper tickets yet</h2><p class="muted">Choose Track ticket in Builder or Optimizer. Supported picks update when final results are available.</p>${btn('back','Go to optimizer','arrow-right','primary')}</div>`));
      status();
    }
    function status(){
      if(!$('scoreStatus'))return;
      $('checkGrades').disabled=busy;
      $('scoreStatus').textContent=busy?'Checking final scores…':last||(enabled?'Every 15 minutes while open · No odds credits':'Automatic checks paused');
    }
    async function check(force=false){
      if(!enabled&&!force)return;
      if(busy){if(force)repeat=true;return;}
      const records=read(),now=Date.now(),work=results.plan(records,now,force);
      if(!work.jobs.size){
        if(force){last='No started games to check yet.';status();}
        return;
      }
      const epoch=generation;
      busy=true;status();
      try{
        const {changes,errors}=await results.check(records,{now,work,canceled:()=>generation!==epoch});
        if(generation!==epoch)return;
        let count=0,modified=false;
        const next=read().map(r=>{
          if(!changes.has(r))return r;
          modified=true;
          const result=changes.get(r);
          if(result.status!==r.status)count++;
          return result;
        });
        if(modified)write(next);
        last=errors?(typeof globalThis.moonScores==='function'?'Some scores unavailable · Try again later':'Scores unavailable · Retry or use the desktop app'):'Checked '+moment(now)+' · ESPN';
        if(count)notify(count===1?'1 paper ticket settled':count+' paper tickets settled');
        if(!$('tracker').hidden)render();
      }catch(e){last='Could not update results.';report(e);}
      finally{
        busy=false;status();
        if(repeat){repeat=false;void check(true);}
      }
    }
    function change(el){
      if(el.id==='autoGrades'){
        try{localStorage.setItem(prefsKey,el.checked?'on':'off');}
        catch{el.checked=enabled;throw new Error('Could not save automatic check preference.');}
        enabled=el.checked;generation++;last='';repeat=false;
        render();if(enabled)void check();
      }
      if('result' in el.dataset){
        write(read().map((r,i)=>i===Number(el.dataset.result)?results.manual(r,el.value):r));render();
      }
    }
    function showDates(i){
      const r=read()[i];
      const inputs=r.legs.map((leg,j)=>{
        if(!leg?.legacy||!results.supported(leg))return '';
        const suggested=!leg.date&&MoonScoreboard.boardDate(leg,board());
        const day=leg.date||results.day(suggested||r.created);
        const hint=leg.date?'Previously confirmed':suggested?'Matched on your odds board':'Defaults to the day saved · Check this date';
        return `<div class="score-date"><label for="legDate${j}">${esc(r.picks[j])}</label>
          <div class="row"><input type="date" id="legDate${j}" data-scoredate="${j}" value="${iso(day)}" required>
          ${btn('legToday','Today','','secondary',j)}</div><small>${hint}</small></div>`;
      }).join('');
      show('Confirm game dates',`<p>Older tickets didn’t save start times. Check each game date in Eastern time. For new tickets, Moonshot saves the date automatically.</p>
        ${inputs}<div class="row">${btn('close','Cancel')}${btn('confirmDates','Confirm & check','check','primary',i)}</div>`);
    }
    const actions={
      checkGrades:()=>check(true),
      ticketDates:showDates,
      legToday(i){
        const input=$('legDate'+i);
        input.value=iso(results.day(Date.now()));
        input.closest('.score-date').querySelector('small').textContent='Today in Eastern time';
      },
      confirmDates(i){
        const dates=[];
        for(const el of $('contents').querySelectorAll('[data-scoredate]'))dates[Number(el.dataset.scoredate)]=el.value.replaceAll('-','');
        write(read().map((r,j)=>j===Number(i)?results.confirmDates(r,dates):r));
        close();render();return check(true);
      },
      resumeGrades(i){
        write(read().map((r,j)=>j===Number(i)?results.resume(r):r));
        render();return check();
      }
    };
    function start(){
      void check();
      setInterval(()=>void check(),15*60000);
      window.addEventListener('online',()=>void check());
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check();});
    }
    return {render,check,start,change,actions};
  }
  globalThis.MoonTracker=Object.freeze({create});
})();
