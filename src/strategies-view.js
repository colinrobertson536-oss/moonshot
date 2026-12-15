// Presentation only. The daily service owns opt-in, local storage and score checks.
;(() => {
  'use strict';
  const rules={
    low:['Low risk','50% or higher estimated win'],
    medium:['Medium risk','25% to under 50% estimated win'],
    high:['High risk','5% to under 25% estimated win'],
    single:['Single favorite','One game · Benchmark']
  };
  const ids=Object.keys(rules);
  const local=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  const full=new Intl.DateTimeFormat('en-US',{weekday:'short',year:'numeric',month:'short',day:'numeric'});
  const dateLabel=key=>full.format(new Date(key+'T12:00:00'));
  const sign=n=>n<0?'negative':n>0?'positive':'';
  const pct=p=>p==null?'—':(100*p).toFixed(1)+'%';

  // Preserve which side of a tier boundary the estimate falls on when rounding.
  function chance(p){
    const label=MoonPricing.percent(p);
    if(['5%','25%','50%','75%','95%'].includes(label)){
      const rounded=parseFloat(label)/100;
      if(p!==rounded)return (p<rounded?'&lt;':'&gt;')+label;
    }
    return label;
  }

  function mount(root,{esc,money,notify,report,daily,loadPrices}){
    const signed=n=>(n>0?'+':'')+money(n);
    const input=document.getElementById('strategyFile');
    let preview=null,errorText='',limit=6;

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
        <strong>No settled results in this period</strong>
        <p class="muted">Open tickets count toward exposure. Profit changes only after a result.</p></div>`;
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
          <path d="${path}" fill="none" vector-effect="non-scaling-stroke" stroke-width="2.4" stroke-dasharray="${['none','9 4','2 4','12 3 2 3'][i]}"/>
          <circle cx="${x(final.time)}" cy="${y(final.profit)}" r="${8-i*2}" stroke-width="2" fill="none">
            <title>${rules[id][0]} · ${local.format(final.time)} · ${signed(final.profit)}</title>
          </circle></g>`;
      }).join('');
      const ticks=[...new Set([hi,0,lo])].filter(n=>n!==0||[hi,lo].every(v=>v===0||Math.abs(y(v)-y(n))>18)).map(n=>`<small style="top:${100*y(n)/166}%">${money(n,Math.abs(n)>0&&Math.abs(n)<1?2:0)}</small>`).join('');
      return `<div class="st-plot"><div class="st-labels">${ticks}</div>
        <svg viewBox="0 0 900 166" preserveAspectRatio="none" role="img" aria-label="Cumulative settled paper profit, ${local.format(from)} to ${local.format(until)}">
          <path d="M0 ${y(0)} H900" stroke="#70757e" stroke-width="1"/>${marks}</svg>
        <div class="st-axis"><small>${local.format(from)}</small>${until!==from?`<small>${local.format(until)}</small>`:''}</div></div>`;
    }

    function card(r,isPreview){
      const net=r.status==='Lost'?-r.stake:r.status==='Won'?r.gross-r.stake:null;
      const legs=r.legs.map(leg=>{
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
        <div class="st-prices"><div><small>Est. win</small><b>${chance(r.probability)}</b></div>
        <div><small>Est. loss</small><b class="negative">${chance(1-r.probability)}</b></div>
        <div><small>Break-even</small><b>${MoonPricing.percent(r.stake/r.gross)}</b></div></div>
        <p>${money(r.gross)} estimated return if won</p>
        <details id="st-${isPreview?'preview':'daily'}-${esc(r.cohort)}-${esc(r.strategy)}"><summary>Prices · ${local.format(new Date(r.priceSnapshot))}</summary>
        <small>${esc(r.marketSource||r.source||'Saved snapshot')}${r.gamesCompared?' · '+esc(String(r.gamesCompared))+' games compared':''}</small>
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
        <h3>${dateLabel(day)}</h3><div class="st-grid${entries.length===3?' st-three':''}">
        ${ids.map(id=>entries.find(r=>r.strategy===id)).filter(Boolean).map(r=>card(r,isPreview)).join('')}</div></div>`).join('')+
        (shown.length<sets.size?`<button class="secondary" id="strategyMore">Show earlier dates</button>`:'');
    }

    function previewPanel(){
      const total=preview.reduce((sum,r)=>sum+r.stake,0);
      return `<section class="st-preview">
        <div class="between wrap"><div><h2>Review today’s four paper tickets</h2>
        <p class="muted">${money(total)} total at risk · ${money(total/3)} per person</p></div>
        <div class="row wrap"><button id="strategyCancel" class="secondary">Cancel</button>
        <button id="strategyCompare" class="primary">Compare 4 tickets</button></div></div>
        <p class="st-warning">You could lose the full amount. Shared games can affect several results. Saving fixes the prices and closes today to new entries.</p>
        ${groups(preview,true)}
      </section>`;
    }
    // Compare the two approaches only on the same saved game dates, after
    // both tickets have settled. A missing single never counts as a loss.
    function benchmark(records,now){
      const dates=new Map();
      for(const r of records){
        const at=Date.parse(r.created);
        if(!(at>now-365*86400000&&at<=now))continue;
        if(!dates.has(r.cohort))dates.set(r.cohort,new Map());
        dates.get(r.cohort).set(r.strategy,r);
      }
      let participating=0;
      const pairs=[];
      for(const day of dates.values()){
        if(!day.has('single')||!day.has('low'))continue;
        participating++;
        const pair=[day.get('low'),day.get('single')];
        const result=MoonStrategies.stats(pair,now);
        if(result.single.settled&&result.low.settled)pairs.push(...pair);
      }
      const {low,single}=MoonStrategies.stats(pairs,now);
      const net=s=>s.settled?signed(s.profit):'—';
      return `<section class="panel st-benchmark">
        <div><h2>Single favorite vs. low-risk parlay</h2>
          <p>Single on <b>${participating} of ${dates.size}</b> saved game dates</p>
          <p class="muted">Results here include only dates when both tickets settled. Earlier dates keep their original three parlays.</p>
        </div>
        <table aria-label="Results for matching game dates in the last 365 days">
          <thead><tr><th scope="col">Matched dates</th><th scope="col" class="st-low">Low-risk parlay</th><th scope="col" class="st-single">Single favorite</th></tr></thead>
          <tbody><tr><th scope="row">Settled tickets</th><td>${low.settled}</td><td>${single.settled}</td></tr>
          <tr><th scope="row">Profit</th><td class="${sign(low.profit)}">${net(low)}</td><td class="${sign(single.profit)}">${net(single)}</td></tr>
          <tr><th scope="row">ROI</th><td>${pct(low.roi)}</td><td>${pct(single.roi)}</td></tr></tbody>
        </table>
      </section>`;
    }
    function portfolio(records,now){
      const stats=MoonStrategies.stats(records,now);
      return `<div class="st-grid">${ids.map(id=>summary(id,stats[id])).join('')}</div>
        ${benchmark(records,now)}
        <section class="panel strategy-chart">
        <div class="between wrap"><h2>Settled profit over time</h2><div class="row wrap">
          ${ids.map(id=>`<small class="st-${id} st-legend">${rules[id][0]}</small>`).join('')}</div></div>
        ${chart(stats)}</section>`;
    }
    function missedDays({missed,startedAt}){
      if(startedAt==null&&!missed.length)return '';
      return `<details id="strategyMissed">
        <summary>${missed.length} missed ${missed.length===1?'day':'days'} · Last 365 days</summary>
        ${startedAt==null?'':`<p class="muted">First enabled ${full.format(startedAt)}. Past days without a saved comparison stay empty.</p>`}
        ${missed.length?`<ul>${missed.map(m=>`<li><b>${dateLabel(m.date)}</b><span>${esc(m.reason)}</span></li>`).join('')}</ul>`:''}
      </details>`;
    }
    function render(){
      if(root.hidden)return;
      const state=daily.state();
      const {history,enabled,busy,problem,source,message,last}=state;
      const now=Date.now(),today=MoonSchedule.day({start:now});
      const current=history.filter(r=>r.cohort===today),past=history.filter(r=>r.cohort!==today);
      const saved=current.length>0;
      if(enabled||saved||problem||preview?.[0]?.cohort!==today)preview=null;
      const expanded=new Set([...root.querySelectorAll('details[open]')].map(el=>el.id));
      const focused=root.contains(document.activeElement)?document.activeElement.id:'';
      const checkable=history.some(r=>MoonResults.active(r)&&r.legs.some(l=>!l.final));
      const fallback=saved?'Today’s comparison is saved.':enabled?'Waiting for a complete set for today.':'Preview a complete set to compare today’s tickets.';
      root.innerHTML=`<div class="heading"><div><h1>Strategies <span>· Paper only</span></h1>
        <p class="muted">${full.format(now)} · Local times · ${esc(source||'No recent board loaded')}</p></div>
        ${saved||problem?'':`<div class="row wrap"><button class="secondary" id="strategyImport">Import strategy odds</button>
          ${preview||enabled?'':'<button class="primary" id="strategyPreview">Preview today</button>'}</div>`}</div>
        <div class="panel st-daily">
          <div><label class="check" for="strategyAuto"><input type="checkbox" id="strategyAuto" aria-describedby="strategyTerms"
           ${enabled?'checked':''} ${problem?'disabled':''}> Track daily automatically</label>
           <p class="muted" id="strategyTerms">Keep Moonshot open. With tracking on, fresh odds from the live feed or a strategy file can save today’s set automatically. Strategies never requests paid odds. Startup refresh may use credits.</p>
          </div>
          <div class="st-budget"><b>$30 per ticket · $10 each</b>
           <p class="muted">All four can lose. That costs $120 on paper, or $40 per person.</p></div>
        </div>
        <div id="strategyMessage" role="status">${esc(problem||errorText||message||fallback)}</div>
        <div class="st-note"><p>Each strategy builds its own ticket from pregame odds. Your Tracker, Weekend picks and book filters have no influence. Different strategies can pick the same team.</p>
        <details id="strategyMethod"><summary>How the comparison works</summary>
          <p>Each parlay has the highest estimated win chance in its range. Low starts at 50%, medium runs from 25% to under 50%, and high runs from 5% to under 25%. The single picks the strongest favorite.</p>
          <p>Moonshot checks at startup, at local midnight, every 15 minutes, when this window becomes visible and when odds arrive. Live prices expire after six hours and timestamped imports after 24 hours.</p>
          <p>Import strategy odds accepts a timestamped JSON moneyline board for Strategies only. A file’s source and timestamp come from the file itself.</p>
          <p>We consider up to 24 eligible pregame events today in start order and compare two- and three-leg parlays. Moonshot checks every book on the feed and picks the best return at one book quoting all legs. Estimated returns include the stake. Actual prices and parlay rules can differ.</p>
          <p>We remove each book’s margin from both moneylines and average the estimates. Multiplying chances assumes independent outcomes. Correlated games can make that inaccurate. The tiers can share games.</p>
          <p>The single is a separate $30 paper ticket. Break-even is the win rate needed to cover the stake at that price. A higher win rate can still produce a loss.</p>
          <p>Each new set has four tickets. Earlier three-ticket dates stay unchanged. Prices stay fixed and each date can be saved once. This device keeps Strategies separate from Tracker. ESPN score checks use no odds credits. Unverified games stay pending.</p>
          <p>Stats include tickets saved in the last 365 days. ROI divides settled profit by settled stakes. Drawdown is the largest drop from a previous peak. The chart uses the time each result was first verified.</p>
        </details>${missedDays(state)}</div>
        ${preview?previewPanel():''}
        ${saved?`<section class="st-today"><h2 class="st-heading">Today’s strategy tickets</h2>
          <div class="st-grid${current.length===3?' st-three':''}">${ids.map(id=>current.find(r=>r.strategy===id)).filter(Boolean).map(r=>card(r,false)).join('')}</div></section>`:''}
        <div class="between wrap st-heading"><h2>Last 365 days</h2>
          <div class="row wrap"><small id="strategyStatus" role="status">${esc(busy?'Checking ESPN scores…':last||'ESPN results · No odds credits')}</small>
          <button class="secondary" id="strategyCheck" ${busy||problem||!checkable?'disabled':''}>Check now</button></div></div>
        ${portfolio(history,now)}
        ${past.length?`<h2 class="st-heading">Earlier comparisons</h2>${groups(past,false)}`:''}`;
      for(const el of root.querySelectorAll('details'))if(expanded.has(el.id))el.open=true;
      if(focused)document.getElementById(focused)?.focus({preventScroll:true});
    }
    function fail(error){
      preview=null;
      errorText=error.message||'The strategy comparison could not be updated.';
      report(error);
      render();
    }
    input.addEventListener('change',async()=>{
      const file=input.files?.[0];
      if(!file)return;
      input.value='';
      try{
        if(file.size>12*1024*1024)throw new Error('Select a strategy odds file under 12 MB.');
        loadPrices(await file.text());
        preview=null;
        daily.refresh();
        notify('Prices loaded for Strategies only');
      }catch(error){fail(error);}
    });
    root.addEventListener('change',event=>{
      if(event.target.id!=='strategyAuto')return;
      errorText='';preview=null;
      try{daily.setEnabled(event.target.checked);render();}catch(error){fail(error);}
    });
    root.addEventListener('click',async event=>{
      const button=event.target.closest('button');
      if(!button||button.disabled)return;
      try{
        errorText='';
        switch(button.id){
          case 'strategyImport':input.click();return;
          case 'strategyCheck':await daily.check(true);break;
          case 'strategyMore':limit+=6;break;
          case 'strategyPreview':{
            const next=daily.preview();
            if(next.length===4&&ids.every(id=>next.some(r=>r.strategy===id)))preview=next;
            else errorText='No complete set for today. All three parlays and a single favorite need upcoming games with recent two-sided prices. Saved dates stay fixed.';
            break;
          }
          case 'strategyCancel':preview=null;break;
          case 'strategyCompare':
            if(!preview)return;
            daily.confirm(preview);
            preview=null;
            notify('Four paper tickets saved in Strategies');
            break;
          default:return;
        }
        render();
      }catch(error){fail(error);}
    });
    daily.onChange(()=>{errorText='';render();});
    return {render};
  }
  globalThis.MoonStrategiesView=Object.freeze({mount});
})();
