// UI and local scheduling for hypothetical tickets. No connection to a sportsbook.
;(() => {
  'use strict';
  const prefsKey='moonshot.checkScores.v1';
  const results=MoonResults;
  const iso=day=>day?day.slice(0,4)+'-'+day.slice(4,6)+'-'+day.slice(6):'';
  const stamp=value=>new Date(value).toLocaleString('en-US',{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  function create({$,html,esc,btn,icon,metric,money,moment,sign,read,board,write,notify,show,close,report,download}){
    let enabled=true,busy=false,last='',generation=0,repeat=false;
    let preview=null,reading=0,lastBatch=null,journal=null;
    const journalKey='moonshot.weekend.backup.v1';
    const identity=r=>JSON.stringify([r.created,r.book,r.picks,r.stake,r.gross]);
    try{
      const saved=JSON.parse(localStorage.getItem(journalKey));
      if(saved?.packet?.format==='moonshot-weekend-v1'&&Array.isArray(saved.before)){
        journal=saved;
        lastBatch=new Set(saved.packet.replacements.map(identity));
      }
    }catch{}
    const ticketLabel=r=>{
      const leg=r.legs?.[0];
      if(r.picks.length>1)return r.legs?.every(l=>l?.outcomes?.[l.index])?
        r.legs.map(l=>l.outcomes[l.index]).join(' + '):r.book+' · '+r.picks.length+' picks';
      return leg?.outcomes?.[leg.index]||r.picks[0];
    };
    const localStart=r=>{
      const leg=r.legs?.[0];
      return leg?.start?moment(leg.start)+r.legs.slice(1).filter(l=>l?.start).map(l=>' · '+new Date(l.start).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})).join(''):
        leg?.date?iso(leg.date)+' ET':r.book;
    };
    const backupFile=at=>'Moonshot-before-weekend-'+new Date(at).toISOString().replace(/[:.]/g,'-')+'.json';
    const weekendBoard=()=>journal?.packet.board;
    function undoResult(){
      if(!journal)throw new Error('No saved replacement to undo.');
      return MoonWeekendBoard.review(journal.before,journal.packet,journal.at).undo(read());
    }
    function previewReplacement(packet){
      const before=read(),at=Date.now();
      const result=MoonWeekendBoard.review(before,packet,at);
      const fresh=result.records.slice(0,10);
      const total=fresh.reduce((n,r)=>n+r.stake,0);
      const lines=rows=>rows.map(r=>`<li><span>${esc(ticketLabel(r))}<small>${esc(localStart(r))} · ${esc(r.book)}</small></span><b>${money(r.stake)}</b></li>`).join('');
      preview={packet,at,before,exported:false};
      show('Review Weekend replacement',`<p id="previewCounts">10 matching imports → 10 new parlays · ${before.length-10} other tickets unchanged</p>
        <details><summary>Review the 10 imports to archive</summary><ul class="ticket-preview">${lines(packet.previous)}</ul></details>
        <ul class="ticket-preview">${lines(fresh)}</ul>
        <p>${money(total)} total paper exposure · ${MoonStake.split(total)}. All 10 could lose. Joint returns are estimates.</p>
        <p id="backupNote">Export your ${before.length} saved tickets first. A local copy also supports undo until the new tickets are edited or graded.</p>
        <div class="row">${btn('close','Cancel')}${btn('backupWeekend','Export backup','download')}
        <button type="button" id="replaceWeekend" class="primary" data-action="replaceWeekend" disabled>Replace 10 tickets</button></div>`);
    }
    function batchPanel(records){
      const controls=journal?`<div class="row archive-tools">${btn('backupSaved','Export original backup','download')}${btn('undoPreview','Undo replacement','rotate-ccw')}</div>`:'';
      if(!lastBatch)return controls;
      const items=[];
      records.forEach((r,i)=>{
        if(!lastBatch.has(identity(r)))return;
        items.push(`<button class="batch-row" data-action="showImported" data-idx="${i}">
          <span><b>${esc(ticketLabel(r))}</b><small>${esc(localStart(r))} · ${esc(r.status)}</small></span>
          <span><b>${money(r.gross)}</b><small>${Number.isFinite(r.probability)?esc(MoonPricing.percent(1-r.probability))+' est. loss':'Return'}</small></span>${icon('chevron-right')}</button>`);
      });
      if(!items.length)return controls;
      const weekend=journal&&journal.packet.replacements.every(t=>lastBatch.has(identity(t)));
      const sameStake=weekend&&journal.packet.replacements.every(t=>t.stake===journal.packet.replacements[0].stake);
      return `<details class="panel batch-results" open><summary>${weekend?'Weekend':'Last import'} · ${items.length} paper ${weekend?'parlays':items.length===1?'ticket':'tickets'}${sameStake?' · '+money(journal.packet.replacements[0].stake)+' per ticket · '+MoonStake.split(journal.packet.replacements[0].stake):''}</summary>
        <p class="hint">Local starts · Estimated returns include the stake. Shared games link outcomes. Select a ticket to see its picks.</p>
        <div class="batch-grid">${items.join('')}</div></details>${controls}`;
    }
    function previewImport(text,name){
      const current=read();
      if(text.trimStart().startsWith('{')){
        const packet=JSON.parse(text.replace(/^\uFEFF/,''));
        if(packet?.format==='moonshot-weekend-v1')return previewReplacement(packet);
      }
      const result=MoonTrackerImport.merge(current,text);
      const {added,duplicates,records}=result;
      preview=added?{text,name,added,duplicates}:null;
      const count=added===1?'1 ticket':added+' tickets';
      const list=records.slice(0,Math.min(added,10)).map(r=>
        `<li><span>${esc(ticketLabel(r))}<small>${esc(localStart(r))} · ${esc(r.status)}</small></span><b>${money(r.stake)}</b></li>`).join('');
      show(added?'Review paper tickets':'No new tickets',
        `<p id="previewCounts">${esc(name)} · ${added} new · ${duplicates} duplicate${duplicates===1?'':'s'} skipped</p>
        ${added?`<p>Total paper stake · ${MoonStake.split(records.slice(0,added).reduce((total,r)=>total+r.stake,0))}</p>`:''}
        <p>${current.length} saved now · ${records.length} after import. Your existing picks and results stay intact.</p>
        ${added?`<ul class="ticket-preview">${list}</ul>
        ${added>10?`<small>Showing the first 10 of ${added} tickets.</small>`:''}
        <p>New paper tickets start at $30 split three ways. Imported results stay manual. Open picks are eligible for score checks.</p>
        <div class="row">${btn('close','Cancel')}${btn('mergeTracker','Import '+count,'upload','primary')}</div>`:
        btn('close','Done')}`);
    }
    async function selectFile(){
      const input=$('trackerFile'),file=input.files?.[0];
      if(!file)return;
      input.value='';
      const current=++reading;
      preview=null;
      try{
        if(file.size>MoonTrackerImport.maxBytes)throw new Error('Choose a Tracker JSON file of 4 MB or less.');
        const text=await file.text();
        if(current!==reading||$('tracker').hidden||$('modal').open)return;
        previewImport(text,file.name);
      }catch(error){
        if(current!==reading)return;
        show('Import unavailable',`<p>${esc(error.message)}</p><p>No changes were made to the Tracker. Choose a Moonshot Tracker JSON export.</p>${btn('close','Done')}`);
      }
    }
    try{enabled=localStorage.getItem(prefsKey)!=='off';}catch{}
    const hasDates=r=>r.legs.some(leg=>leg?.legacy&&results.supported(leg));
    const needsDate=r=>r.legs.some(leg=>leg?.legacy&&results.supported(leg)&&!leg.date);
    const editable=r=>r.manual||r.status!=='Open'&&!r.auto;
    // A game in progress: is this pick ahead right now? Tied and UFC stay plain Live.
    const liveState=leg=>leg.live.leading===true?'Currently Winning':leg.live.leading===false?'Currently Losing':'Live';
    const liveStates=['Currently Winning','Currently Losing','Live'];
    function describe(leg){
      if(!results.supported(leg))return ['Manual','No automatic score coverage'];
      if(leg.legacy&&!leg.date)return ['Set date','Older ticket · Confirm the event date'];
      const time=leg.legacy?iso(leg.date)+' ET':stamp(leg.start);
      if(leg.final)return [leg.final.status,time+' · '+leg.final.score];
      if(leg.live)return [liveState(leg),leg.live.score+(leg.live.detail?' · '+leg.live.detail:'')];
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
        const prefix=String(pick).split(' · ')[0],tagged=legs[j]?.sportKey||MoonTicketLegs.sportKey({league:prefix});
        const text=tagged&&String(pick).includes(' · ')?String(pick).slice(prefix.length+3):pick;
        return `<div class="score-leg"><div>${tagged?MoonSportTag.html(legs[j]?.sportKey?legs[j]:prefix,esc):''}${legs[j]?.outcomes?MoonLogos.img(legs[j].sportKey,legs[j].outcomes[legs[j].index]):''}${esc(text)}<small>${esc(detail)}</small></div>
          <strong class="grade" data-grade="${esc(status)}">${esc(status)}</strong></div>`;
      }).join('');
      const legMeta=legs.map(l=>describe(l));
      const won=legs.filter(l=>l?.final?.status==='Won').length;
      const lost=legs.filter(l=>l?.final?.status==='Lost').length;
      const upcoming=legMeta.filter(([st])=>st==='Upcoming').length;
      const review=legMeta.filter(([st])=>['Manual','Set date','Review'].includes(st)).length;
      const pending=legs.length-won-lost-upcoming-review;
      const progress=[[won,'won'],[lost,'lost'],[pending,'live/pending'],[upcoming,'upcoming'],[review,'to review']]
        .filter(([n])=>n>0).map(([n,name])=>' · '+n+' '+name).join('');
      const dateNeeded=needsDate(r),covered=legs.some(results.supported);
      const manualNeeded=legs.some((l,j)=>!results.supported(l)||legMeta[j]?.[0]==='Review');
      const nextStartMs=legs.reduce((min,l)=>{
        if(!l||l.final)return min;
        const ms=l.legacy?(l.date?Date.parse(iso(l.date)+'T17:00:00Z'):NaN):Date.parse(l.start);
        return Number.isFinite(ms)&&(min===null||ms<min)?ms:min;
      },null);
      const nextDateShort=nextStartMs!==null?new Date(nextStartMs).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}):'';
      const liveNow=legMeta.some(([st])=>liveStates.includes(st));
      // The ticket is losing if any game in progress is losing, winning if every one is winning.
      const liveTicket=!liveNow||r.status!=='Open'?'':legMeta.some(([st])=>st==='Currently Losing')?'Currently Losing':
        legMeta.filter(([st])=>liveStates.includes(st)).every(([st])=>st==='Currently Winning')?'Currently Winning':'Live';
      const allUpcoming=r.status==='Open'&&upcoming>0&&pending===0&&won===0&&lost===0&&review===0;
      const state=manual?'Manual result':r.auto?(r.status==='Won'?'Would have won':'Would have lost'):dateNeeded?'Game date needed':manualNeeded?'Review picks':allUpcoming?(nextDateShort?'Upcoming · '+nextDateShort:'Upcoming'):enabled?'Awaiting finals':'Auto-check off';
      const payout=r.status==='Won'?money(r.gross-r.stake)+' net':r.status==='Lost'?money(-r.stake)+' net':
        r.status==='Void'?'Stake returned':money(r.gross)+' potential return';
      return `<article class="panel section score-ticket">
        <div class="between"><h3>${esc(r.book)} · ${r.picks.length===1?'Single':r.picks.length+' legs'}</h3>
          <div class="row"><small>${state}</small>
          <strong class="grade" data-grade="${esc(liveTicket||r.status)}">${esc(liveTicket||(r.status==='Open'?'Pending':r.status))}</strong>
          ${btn('remove','Remove','trash-2','iconbtn',i)}</div></div>
        <p class="note">Saved ${stamp(r.created)} · ${esc(r.source)} · ${money(r.stake)} stake · <strong class="${r.status==='Won'?'positive':r.status==='Lost'?'negative':''}">${payout}</strong>${r.status==='Lost'?' · '+money(r.gross)+' if all picks had won':''}</p>
        ${!manual&&allUpcoming&&nextDateShort?`<p class="hint">Starts ${esc(localStart(r))} · Games haven’t started yet — auto-grades once final scores post on ESPN.</p>`:''}
        <p class="hint">Group split · ${MoonStake.split(r.stake)} · Return if won · ${MoonStake.split(r.gross)}</p>
        ${r.picks.length>1&&Number.isFinite(r.probability)?`<p class="hint">${r.priceSnapshot?'Prices as of '+stamp(r.priceSnapshot)+' · ':''}${esc(MoonPricing.percent(1-r.probability))} estimated loss · Combined price assumes independent games and multiplies moneylines.</p>`:''}
        ${r.paperScreen?`<p class="hint">Free Money · Paper simulation · At save time, ${esc(MoonPricing.percent(r.implied))} implied · ${esc(MoonPricing.percent(r.loss))} estimated loss risk</p>`:''}
        ${!manual&&dateNeeded?'<p class="hint">This ticket was saved without start times. Confirm the dates once to check these picks.</p>':''}
        ${!manual&&r.status==='Open'&&manualNeeded?`<p class="hint">Some picks can't be graded automatically. Settle this ticket yourself: ${['Won','Lost','Void'].map(s=>btn('setResult',s,'','secondary',i+':'+s)).join(' ')}</p>`:''}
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
      html('tracker',`<div class="heading"><div><h1>Paper tracker</h1><p class="muted">${records.length} paper ${records.length===1?'ticket':'tickets'} on this device</p></div>
        <div class="row">${btn('history','Backtest','flask-conical')}${btn('importTracker','Import JSON','upload')}${records.length?btn('export','Export JSON','download'):''}</div></div>
        <div class="panel score-summary">
          <div class="stats">${metric('Open tickets',records.filter(r=>r.status==='Open').length)}${metric('Wins / losses',win.length+' / '+lost.length)}${metric('Settled net',money(net),sign(net))}</div>
          <div class="score-settings">
            <label class="check"><input type="checkbox" id="autoGrades" ${enabled?'checked':''}>Auto-check results</label>
            <span class="muted" id="scoreStatus" role="status"></span>
            <button class="secondary" data-action="checkGrades" id="checkGrades" ${!canCheck?'hidden':''}>${icon('rotate-ccw')} Check now</button>
          </div>
          <details id="scoreInfo" ${expanded?'open':''}><summary>How results work</summary>
            <p>Moonshot checks ESPN scoreboards when you open the app, every 2 minutes while your games are on and every 15 minutes otherwise. Only the league and date are requested. Checks use no odds credits. Older games are checked less often. After a week, use Check now.</p>
            <p>Coverage includes NFL, college football, men’s and women’s college basketball, UFC, NBA, WNBA, MLB and NHL. A verified loss settles a parlay immediately. A win requires every leg to win. Ties, unclear matches and unsupported picks need review.</p>
            <p>Games in progress show a live score, refreshed every 2 minutes. Tickets ESPN can't grade show Won, Lost and Void buttons. Manual results stay fixed until you resume checks. Open and void tickets are excluded from net. Sportsbook rules and official payouts can differ.</p>
          </details>
        </div>`+batchPanel(records)+
        (records.length?records.map((r,i)=>card(r,i,open.has(i))).join(''):
        `<div class="panel empty">${icon('ticket')}<h2>No paper tickets yet</h2><p class="muted">Choose Track ticket in Builder or Optimizer. Supported picks update when final results are available.</p>${btn('back','Go to optimizer','arrow-right','primary')}</div>`));
      status();
    }
    function status(){
      if(!$('scoreStatus'))return;
      $('checkGrades').disabled=busy;
      $('scoreStatus').textContent=busy?'Checking final scores…':last||(enabled?'Live scores every 2 minutes during games · No odds credits':'Automatic checks paused');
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
      backupWeekend(){
        if(!preview?.packet)return;
        download(preview.before,backupFile(preview.at));
        preview.exported=true;
        $('backupNote').textContent='Check that the backup finished saving before replacing. A local undo copy will also be kept.';
        $('replaceWeekend').disabled=false;
      },
      backupSaved(){if(journal)download(journal.before,backupFile(journal.at));},
      replaceWeekend(){
        if(!preview?.exported||!preview.packet||!$('modal').open)return;
        const {packet,before}=preview;
        if(before!==read())return previewReplacement(packet);
        const at=Date.now(),result=MoonWeekendBoard.review(before,packet,at);
        const saved={packet,before,at},raw=JSON.stringify(saved);
        const old=localStorage.getItem(journalKey);
        if(old!==JSON.stringify(journal)&&!(old===null&&!journal))throw new Error('Backup changed. Reopen Tracker before continuing.');
        if(journal&&journal.packet.replacements.some(t=>before.some(r=>identity(r)===identity(t))))
          throw new Error('Undo the active replacement before replacing another batch.');
        try{
          localStorage.setItem(journalKey,raw);
          if(localStorage.getItem(journalKey)!==raw)throw new Error('Backup failed.');
          write(result.records);
        }catch(error){
          if(localStorage.getItem(journalKey)===raw){
            if(old===null)localStorage.removeItem(journalKey);
            else localStorage.setItem(journalKey,old);
          }
          throw error;
        }
        journal=saved;lastBatch=new Set(result.records.slice(0,10).map(identity));
        preview=null;close();render();window.scrollTo(0,0);
        notify('10 paper parlays saved · Original tickets backed up');
        void check();
      },
      undoPreview(){
        const {records}=undoResult();
        preview={undo:true};
        show('Restore the 10 original tickets?',`<p>Only the 10 unedited Weekend parlays will be replaced. Your other ${records.length-10} records will keep their current results.</p>
          <div class="row">${btn('close','Cancel')}${btn('undoWeekend','Restore originals','rotate-ccw','primary')}</div>`);
      },
      undoWeekend(){
        if(!preview?.undo||!$('modal').open)return;
        const {records}=undoResult();
        write(records);lastBatch=new Set(journal.packet.previous.map(identity));
        localStorage.removeItem(journalKey);journal=null;preview=null;close();render();
        notify('Original 10 tickets restored');
      },
      importTracker(){$('trackerFile').click();},
      mergeTracker(){
        if(!preview||!$('modal').open)return;
        const {text,name,added,duplicates}=preview;
        const result=MoonTrackerImport.merge(read(),text);
        if(result.added!==added||result.duplicates!==duplicates)return previewImport(text,name);
        write(result.records);
        lastBatch=new Set(result.records.slice(0,added).map(identity));
        preview=null;
        close();
        $('tracker').querySelectorAll('[data-ticket][open]').forEach(d=>d.open=false);
        render();window.scrollTo(0,0);
        notify(added+' paper '+(added===1?'ticket':'tickets')+' added · '+duplicates+' skipped');
        void check();
      },
      showImported(i){
        const item=$('tracker').querySelector('[data-ticket="'+Number(i)+'"]');
        if(item){item.open=true;item.closest('article').scrollIntoView({block:'center'});item.querySelector('summary').focus({preventScroll:true});}
      },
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
      setResult(value){
        const [i,status]=String(value).split(':');
        write(read().map((r,j)=>j===Number(i)?results.manual(r,status):r));render();
      },
      resumeGrades(i){
        write(read().map((r,j)=>j===Number(i)?results.resume(r):r));
        render();return check();
      }
    };
    function start(){
      $('trackerFile').addEventListener('change',selectFile);
      $('modal').addEventListener('close',()=>{if(!$('modal').open)preview=null;});
      void check();
      // Cheap when nothing is live: only legs that are due are requested.
      setInterval(()=>void check(),2*60000);
      window.addEventListener('online',()=>void check());
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check();});
    }
    return {render,check,start,change,actions,weekendBoard};
  }
  globalThis.MoonTracker=Object.freeze({create});
})();
