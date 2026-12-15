// Paper strategies have their own ledger. Nothing in this view writes to Tracker.
;(() => {
  'use strict';
  const storageKey='moonshot.strategies.v1';
  const rules={
    ev:['Highest EV','All eligible tickets'],
    medium:['Medium risk','25%–50% estimated win'],
    high:['High risk','5% to under 20% estimated win']
  };
  const ids=Object.keys(rules);
  const local=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  const full=new Intl.DateTimeFormat('en-US',{weekday:'short',year:'numeric',month:'short',day:'numeric'});
  const dateLabel=key=>full.format(new Date(key+'T12:00:00'));
  const validTime=s=>typeof s==='string'&&Number.isFinite(Date.parse(s));
  const sign=n=>n<0?'negative':n>0?'positive':'';
  const pct=p=>p==null?'—':(100*p).toFixed(1)+'%';
  const differences=records=>JSON.stringify(records.map(({created,...quote})=>quote));

  function valid(records){
    if(!Array.isArray(records))return false;
    const slots=new Set(), dates=new Set();
    for(const r of records){
      if(!r||!Object.hasOwn(rules,r.strategy)||typeof r.cohort!=='string'||
         !/^\d{4}-\d\d-\d\d$/.test(r.cohort)||!MoonResults.validDate(r.cohort.replaceAll('-',''))||
         !validTime(r.created)||!validTime(r.priceSnapshot)||!['Open','Won','Lost','Void'].includes(r.status)||
         typeof r.book!=='string'||!r.book||r.stake!==30||!Number.isFinite(r.gross)||r.gross<r.stake||
         !Number.isFinite(r.probability)||r.probability<0||r.probability>1||
         !Array.isArray(r.legs)||![2,3].includes(r.legs.length)||!Array.isArray(r.picks)||r.picks.length!==r.legs.length||
         !r.legs.every(leg=>leg&&MoonTicketLegs.fromEvent(leg,leg.index))||
         !r.picks.every(x=>typeof x==='string'))return false;
      dates.add(r.cohort);
      slots.add(r.cohort+r.strategy);
    }
    return slots.size===records.length&&slots.size===dates.size*ids.length;
  }

  function mount(root,{esc,money,notify,report,currentBoard}){
    const signed=n=>(n>0?'+':'')+money(n);
    let history=[],raw=null,problem='',preview=null,message='',last='',busy=false,started=false;
    let limit=6;
    function read(){
      try{
        const text=localStorage.getItem(storageKey);
        const parsed=text===null?[]:JSON.parse(text);
        if(!valid(parsed))throw new Error();
        history=parsed;raw=text;problem='';
      }catch{
        problem='Could not open the strategy history safely. Saving and checks are paused. Existing data is untouched.';
      }
    }
    function save(list){
      if(problem||!valid(list))throw new Error('The comparison is incomplete. No records were saved.');
      if(localStorage.getItem(storageKey)!==raw){
        read();preview=null;
        throw new Error('Your strategy history changed in another window. Review it before continuing.');
      }
      const text=JSON.stringify(list);
      try{localStorage.setItem(storageKey,text);}
      catch{throw new Error('Could not save strategy history. Check available local storage.');}
      history=list;raw=text;
    }

    function summary(id,s){
      const net=s.settled?signed(s.profit):'—';
      return `<article class="panel st-summary st-${id}">
        <h3>${rules[id][0]}</h3><small>${rules[id][1]}</small>
        <div class="st-net"><strong class="${sign(s.profit)}">${net}</strong><small>Settled P&amp;L</small></div>
        <dl class="st-facts">
          <div><dt>Tickets · staked</dt><dd>${s.count} · ${money(s.stake)}</dd></div>
          <div><dt>Open · exposure</dt><dd>${s.open} · ${money(s.exposure)}</dd></div>
          <div><dt>Settled · staked</dt><dd>${s.settled} · ${money(s.settledStake)}</dd></div>
          <div><dt>Wins / losses</dt><dd>${s.wins} / ${s.losses}</dd></div>
          <div><dt>Settled ROI</dt><dd class="${sign(s.profit)}">${pct(s.roi)}</dd></div>
          <div><dt>Max drawdown</dt><dd>${s.settled?money(s.drawdown):'—'}</dd></div>
        </dl></article>`;
    }

    // Cumulative results change only on settlement. Keep zero visible, even
    // when the observations are all positive or the first ticket loses.
    function chart(stats){
      const all=ids.flatMap(k=>stats[k].points);
      if(!all.length)return `<div class="st-empty">
        <strong>${history.length?'Waiting for the first settled ticket':'No settled history yet'}</strong>
        <p class="muted">${history.length?'Open tickets count toward exposure. Profit changes only after a result.':'Preview a board and save a comparison to start collecting results.'}</p></div>`;
      const times=all.map(p=>p.time),values=all.map(p=>p.profit);
      const from=Math.min(...times),until=Math.max(...times);
      const lo=Math.min(0,...values),hi=Math.max(0,...values);
      const x=time=>from===until?450:8+884*(time-from)/(until-from);
      const y=value=>hi===lo?83:8+150*(hi-value)/(hi-lo);
      const marks=ids.map((id,i)=>{
        const points=stats[id].points;
        if(!points.length)return '';
        const first=points[0],final=points.at(-1);
        const path='M'+x(first.time)+' '+y(first.profit)+points.slice(1).map(p=>' H'+x(p.time)+' V'+y(p.profit)).join('')+' H'+x(until);
        return `<g class="st-${id}">
          <path d="${path}" fill="none" vector-effect="non-scaling-stroke" stroke-width="2.4" stroke-dasharray="${['none','9 4','2 4'][i]}"/>
          <circle cx="${x(final.time)}" cy="${y(final.profit)}" r="${7-i*2}" stroke-width="2" fill="none">
            <title>${rules[id][0]} · ${local.format(final.time)} · ${signed(final.profit)}</title>
          </circle></g>`;
      }).join('');
      const labels=[...new Set([hi,0,lo])].map(n=>`<small style="top:${100*y(n)/166}%">${money(n,0)}</small>`).join('');
      return `<div class="st-plot"><div class="st-labels">${labels}</div>
        <svg viewBox="0 0 900 166" preserveAspectRatio="none" role="img" aria-label="Cumulative settled paper profit, ${local.format(from)} to ${local.format(until)}">
          <path d="M0 ${y(0)} H900" stroke="#70757e" stroke-width="1"/>${marks}</svg>
        <div class="st-axis"><small>${local.format(from)}</small>${until!==from?`<small>${local.format(until)}</small>`:''}</div></div>`;
    }

    function card(r,isPreview){
      const net=r.status==='Lost'?-r.stake:r.status==='Won'?r.gross-r.stake:null;
      const ev=r.probability*r.gross-r.stake;
      const legs=r.legs.map((leg,j)=>{
        const state=leg.final?.status|| (leg.failed?'Score unavailable':Date.parse(leg.start)<=Date.now()?'Awaiting final':'');
        const team=leg.outcomes[leg.index];
        const opposing=leg.outcomes.slice(0,2).filter((_,i)=>i!==leg.index).join(' vs ');
        return `<li><b>${esc(team)}</b> vs ${esc(opposing)}
          <small>${local.format(new Date(leg.start))}${state?' · '+esc(state):''}${leg.final?.score?' · '+esc(leg.final.score):''}</small></li>`;
      }).join('');
      return `<article class="panel st-ticket st-${r.strategy}">
        <div class="between wrap"><h3>${rules[r.strategy][0]}</h3>${isPreview?'':`<strong class="${sign(net)}">${esc(r.status)}${net==null?'':' · '+signed(net)}</strong>`}</div>
        <small>${r.picks.length===1?'Single':r.picks.length+' legs'} · ${esc(r.book)} · ${money(r.stake)} paper</small>
        <ul>${legs}</ul>
        <div class="st-prices"><div><small>Est. win</small><b>${MoonPricing.percent(r.probability)}</b></div>
        <div><small>Est. loss</small><b class="negative">${MoonPricing.percent(1-r.probability)}</b></div>
        <div><small>Modeled EV</small><b class="${sign(ev)}">${signed(ev)}</b></div></div>
        <p>${money(r.gross)} estimated return if won</p>
        <details><summary>Prices · ${local.format(new Date(r.priceSnapshot))}</summary>
        ${r.picks.map(p=>`<small>${esc(p)}</small>`).join('')}</details>
      </article>`;
    }

    function groups(records,isPreview){
      const sets=new Map();
      for(const r of records){
        if(!sets.has(r.cohort))sets.set(r.cohort,[]);
        sets.get(r.cohort).push(r);
      }
      const ordered=[...sets].sort(([a],[b])=>isPreview?a.localeCompare(b):b.localeCompare(a));
      const shown=isPreview?ordered:ordered.slice(0,limit);
      return shown.map(([day,entries])=>`<div class="st-day">
        <h3>${dateLabel(day)}</h3><div class="st-grid">
        ${ids.map(id=>card(entries.find(r=>r.strategy===id),isPreview)).join('')}</div></div>`).join('')+
        (shown.length<sets.size?'<button class="secondary" id="strategyMore">Show earlier dates</button>':'');
    }

    function previewPanel(){
      const total=preview.length*30;
      return `<section class="st-preview">
        <div class="between wrap"><div><h2>Review ${preview.length} paper tickets</h2>
        <p class="muted">${preview.length/3} game date${preview.length===3?'':'s'} · ${money(total)} total at risk · ${money(total/3)} per person</p></div>
        <div class="row wrap"><button id="strategyCancel" class="secondary">Cancel</button>
        <button id="strategyCompare" class="primary">Compare ${preview.length} tickets</button></div></div>
        <p class="st-warning">You could lose the full amount. Strategies can pick the same games, so their results may move together. Saving fixes the prices and closes each date to new entries.</p>
        ${groups(preview,true)}
      </section>`;
    }
    function checkLabel(){
      const field=root.querySelector('#strategyStatus'),button=root.querySelector('#strategyCheck');
      if(field)field.textContent=busy?'Checking ESPN scores…':last||'Checks every 15 minutes while open · No odds credits';
      if(button)button.disabled=busy||!history.some(r=>MoonResults.active(r)&&r.legs.some(l=>!l.final));
    }
    function render(){
      if(root.hidden)return;
      if(problem){
        root.innerHTML=`<div class="heading"><h1>Strategies</h1></div><p class="negative" role="alert">${esc(problem)}</p>`;
        return;
      }
      let board,source='Load odds or import a recent board to preview upcoming games.';
      try{
        board=currentBoard();
        if(board)source=`${board.imported?'Imported board':'Live board'} · ${board.events.length} games · ${local.format(board.at)}`;
      }catch(error){source=error.message;board=null;}
      const stats=MoonStrategies.stats(history);
      const expanded=root.querySelector('#strategyMethod')?.open;
      root.innerHTML=`<div class="heading"><div><h1>Strategies <span>· Paper only</span></h1>
        <p class="muted">${esc(source)} · Local times</p></div>
        ${preview?'':`<button class="primary" id="strategyPreview" ${board?'':'disabled'}>Preview strategies</button>`}</div>
        <div class="st-note"><p>Compare three approaches on the same games. Each strategy gets one $30 paper parlay per date, split three ways at $10 each. All three can lose.</p>
        <details id="strategyMethod" ${expanded?'open':''}><summary>How the comparison works</summary>
          <p>Each day uses up to the first 24 eligible pregame events with recent two-sided moneylines. We compare two- and three-leg parlays using the best total return at a single selected book that quotes every leg. Estimated returns include the stake. Actual prices and parlay rules can differ.</p>
          <p>Expected value (EV) is the estimated chance of winning times the return, minus $30. A high EV can still mean a low chance of winning. Even the best EV may be negative. Each strategy chooses the highest EV within its range.</p>
          <p>We remove the margin from each complete price pair and average those estimates. Multiplying chances assumes independent outcomes. Shared factors can make that estimate inaccurate. Strategies may also make identical picks.</p>
          <p>Only dates with all three strategies can be saved. They stay on this device separately from Tracker. ESPN checks use no odds credits. Unverified games stay pending. Older games check less often. Use Check now after a week.</p>
          <p>Totals use tickets saved in the last 365 days. ROI divides settled profit by settled stakes. Drawdown is the largest drop from a previous peak. The chart uses the time each final result was first verified.</p>
        </details></div>
        <div id="strategyMessage" role="status">${esc(message)}</div>
        ${preview?previewPanel():''}
        <div class="between wrap st-heading"><h2>Last 365 days</h2>
        <div class="row wrap"><small id="strategyStatus" role="status"></small><button class="secondary" id="strategyCheck">Check now</button></div></div>
        <div class="st-grid">${ids.map(id=>summary(id,stats[id])).join('')}</div>
        <section class="panel strategy-chart">
        <div class="between wrap"><h2>Settled profit over time</h2><div class="row wrap">
          ${ids.map(id=>`<small class="st-${id} st-legend">${rules[id][0]}</small>`).join('')}</div></div>
        ${chart(stats)}</section>
        ${history.length?`<h2 class="st-heading">Saved comparisons · All dates</h2>${groups(history,false)}`:''}`;
      checkLabel();
    }

    function previewNow(){
      const board=currentBoard();
      if(!board)throw new Error('Choose a recent board before previewing.');
      if(!MoonWeekendBoard.fresh(board.at,Date.now()))throw new Error('These prices have expired. Load a board from the last 24 hours.');
      const next=MoonStrategies.preview(history,board);
      if(!valid(next))throw new Error('A complete comparison could not be prepared.');
      return next.length?next:null;
    }
    root.addEventListener('click',event=>{
      const button=event.target.closest('button');
      if(!button||button.disabled||problem)return;
      try{
        if(button.id==='strategyCheck')return void check(true);
        if(button.id==='strategyMore'){limit+=6;render();return;}
        message='';
        if(button.id==='strategyPreview'){
          preview=previewNow();
          if(!preview)message='No new complete dates. Each date needs all three strategies, upcoming games and recent prices. Saved dates stay fixed.';
        }else if(button.id==='strategyCancel')preview=null;
        else if(button.id==='strategyCompare'&&preview){
          const next=previewNow();
          if(!next||differences(next)!==differences(preview)){
            preview=next;
            message='The board changed. Nothing was saved. Review the current prices.';
          }else{
            save([...next,...history]);
            preview=null;
            notify(`${next.length} paper tickets saved in Strategies`);
          }
        }else return;
      }catch(error){
        preview=null;message=error.message;report(error);
      }
      render();
    });

    async function check(force=false){
      if(busy||problem)return;
      try{
        const now=Date.now(),batch=history,work=MoonResults.plan(batch,now,force);
        if(!work.jobs.size){
          if(force)last='No started games awaiting results.';
          checkLabel();return;
        }
        busy=true;checkLabel();
        const {changes,errors}=await MoonResults.check(batch,{now,work});
        const next=history.map(r=>changes.get(r)??r);
        if(next.some((r,i)=>r!==history[i]))save(next);
        last=errors?'Some results unavailable. We’ll retry.':'Checked '+local.format(Date.now())+' · ESPN';
      }catch(error){
        last='Could not update the strategy history.';
        if(force)report(error);
      }finally{
        busy=false;render();
      }
    }
    function start(){
      if(started)return;
      started=true;
      void check();
      setInterval(()=>void check(),15*60000);
      window.addEventListener('online',()=>void check());
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check();});
      window.addEventListener('storage',event=>{
        if(event.key===storageKey||event.key===null){read();preview=null;render();}
      });
    }
    read();
    return {render,start};
  }
  globalThis.MoonStrategiesView=Object.freeze({mount});
})();
