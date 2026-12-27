// Presentation only. The daily service owns opt-in, local storage and score checks.
;(() => {
  'use strict';
  const rules={
    low:['Low risk','Est. win ≥ 50%'],
    medium:['Medium risk','Est. win 25% to &lt;50%'],
    high:['High risk','Est. win 5% to &lt;25%'],
    single:['Single favorite','Strongest favorite · One game']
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
    let section='',days=365,filter='All',strategy='all',wakeAt;
    const sections={today:'Today',performance:'Performance',history:'History'};
    const filters=['All','Open','Settled','Void'];
    const profit=s=>s.settled?signed(s.profit):'—';

    function totals(s){
      const metric=(title,value,sub,color='')=>`<div><small>${title}</small><strong class="${color}">${value}</strong><small>${sub}</small></div>`;
      return `<div class="panel st-totals" role="group" aria-label="Combined paper results">
        ${metric('Settled profit',profit(s),s.settled+' settled',sign(s.profit))}
        ${metric('Settled ROI',pct(s.roi),money(s.settledStake)+' staked',sign(s.profit))}
        ${metric('Wins / losses',s.wins+' / '+s.losses,s.settled?pct(s.wins/s.settled)+' won':'No results yet')}
        ${metric('Open exposure',money(s.exposure),s.open+' open'+(s.voids?' · '+s.voids+' void':''))}
      </div>`;
    }

    function comparison(stats){
      return `<div class="panel st-results"><table aria-label="Results by strategy">
        <thead><tr><th scope="col">Strategy</th><th scope="col">Profit</th><th scope="col">ROI</th>
        <th scope="col">Wins / losses</th><th scope="col">Tickets</th><th scope="col">Open</th>
        <th scope="col">Settled</th><th scope="col">Max drawdown</th></tr></thead>
        <tbody>${ids.map(id=>{
          const s=stats[id];
          const count=(label,n,amount)=>`<td data-label="${label}">${n}<small>${money(amount)}</small></td>`;
          return `<tr class="st-${id}"><th scope="row">${rules[id][0]}<small>${rules[id][1]}${s.voids?' · '+s.voids+' void':''}</small></th>
            <td data-label="Profit" class="${sign(s.profit)}">${profit(s)}</td>
            <td data-label="ROI" class="${sign(s.profit)}">${pct(s.roi)}</td>
            <td data-label="Wins / losses">${s.wins} / ${s.losses}<small>${s.settled?pct(s.wins/s.settled)+' won':'—'}</small></td>
            ${count('Tickets',s.count,s.stake)}${count('Open',s.open,s.exposure)}${count('Settled',s.settled,s.settledStake)}
            <td data-label="Max drawdown">${s.settled?money(s.drawdown):'—'}</td></tr>`;
        }).join('')}</tbody>
      </table></div>`;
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

    function card(r,now,isPreview=false){
      const {status,netCents,winCents}=MoonStrategies.result(r,now);
      const legs=r.legs.map(leg=>{
        const state=leg.final?.status|| (leg.failed?'Score unavailable':Date.parse(leg.start)<=now?'Awaiting final':'Upcoming');
        const team=leg.outcomes[leg.index];
        const opposing=leg.outcomes.slice(0,2).filter((_,i)=>i!==leg.index).join(' vs ');
        return `<li><b>${esc(team)}</b> vs ${esc(opposing)}
          <small>${local.format(new Date(leg.start))} · ${esc(state)}${leg.final?.score?' · '+esc(leg.final.score):''}</small></li>`;
      }).join('');
      return `<article class="panel st-ticket st-${r.strategy}">
        <div class="between wrap"><h3>${rules[r.strategy][0]}</h3>${isPreview?'':`<strong class="st-state ${sign(netCents)}">${status}${netCents==null?'':' · '+signed(netCents/100)}</strong>`}</div>
        <small>${r.picks.length===1?'Single':r.picks.length+' legs'} · ${esc(r.book)} · ${money(r.stake)} paper</small>
        <ul>${legs}</ul>
        <div class="st-prices"><div><small>Est. win</small><b>${chance(r.probability)}</b></div>
        <div><small>Est. loss</small><b class="negative">${chance(1-r.probability)}</b></div>
        <div><small>Break-even</small><b>${MoonPricing.percent(r.stake/r.gross)}</b></div></div>
        <div class="st-bar" aria-hidden="true"><span style="width:${100*r.probability}%"></span></div>
        <p>${status==='Won'?'':'If won · '}<b>${money(r.gross)}</b> return · ${signed(winCents/100)} net</p>
        <details id="st-${isPreview?'preview':'daily'}-${esc(r.cohort)}-${esc(r.strategy)}"><summary>Prices · ${local.format(new Date(r.priceSnapshot))}</summary>
        <small>${esc(r.marketSource||r.source||'Saved snapshot')}${r.gamesCompared?' · '+esc(String(r.gamesCompared))+' games compared':''}</small>
        ${r.picks.map(p=>`<small>${esc(p)}</small>`).join('')}</details>
      </article>`;
    }

    function cards(entries,now,isPreview=false){
      return `<div class="st-grid" data-count="${entries.length}">
        ${ids.map(id=>entries.find(r=>r.strategy===id)).filter(Boolean).map(r=>card(r,now,isPreview)).join('')}</div>`;
    }

    function historyPanel(history,now){
      const sets=new Map(),counts={All:0,Open:0,Settled:0,Void:0};
      for(const r of history){
        if(strategy!=='all'&&strategy!==r.strategy)continue;
        const {status,netCents}=MoonStrategies.result(r,now);
        const bucket=netCents===null?status:'Settled';
        counts.All++;counts[bucket]++;
        if(filter!=='All'&&filter!==bucket)continue;
        if(!sets.has(r.cohort))sets.set(r.cohort,[]);
        sets.get(r.cohort).push(r);
      }
      const shown=[...sets].sort(([a],[b])=>b.localeCompare(a)).slice(0,limit);
      return `<section><div class="between wrap st-heading"><h2>Saved tickets</h2>
        <div class="row wrap st-filters"><label>Strategy<select id="strategyKind">
        <option value="all">All strategies</option>${ids.map(id=>`<option value="${id}" ${strategy===id?'selected':''}>${rules[id][0]}</option>`).join('')}</select></label>
        <div class="st-switch" role="group" aria-label="Ticket status">
        ${filters.filter(name=>name!=='Void'||counts.Void||filter==='Void').map(name=>`<button id="stFilter${name}" data-filter="${name}" aria-pressed="${filter===name}">${name} (${counts[name]})</button>`).join('')}</div></div></div>
        <p class="muted" role="status">${sets.size?`Showing ${shown.length} of ${sets.size} saved ${sets.size===1?'date':'dates'} · All time`:!history.length?'No paper tickets saved yet.':'No tickets match these filters.'}</p>
        ${shown.map(([day,entries])=>`<div class="st-day"><h3>${dateLabel(day)}</h3>${cards(entries,now)}</div>`).join('')}
        ${shown.length<sets.size?`<button class="secondary" id="strategyMore">Show earlier dates (${sets.size-shown.length} left)</button>`:''}</section>`;
    }

    // A repeated game can have the same pick or opposite sides. Count games
    // across the complete set, independently of any history filters.
    function overlap(rows){
      const games=new Map();
      for(const r of rows){
        for(const leg of r.legs){
          if(!games.has(leg.id))games.set(leg.id,{tickets:new Set(),sides:new Set()});
          const game=games.get(leg.id);
          game.tickets.add(r.strategy);
          game.sides.add(leg.index);
        }
      }
      const all=[...games.values()];
      const shared=all.filter(g=>g.tickets.size>1).length;
      const split=all.filter(g=>g.sides.size>1).length;
      return `<small>${games.size} games · ${shared} on multiple tickets${split?' · Opposing picks in '+split+(split===1?' game':' games'):''}</small>`;
    }

    function todayPanel(current,now){
      if(preview){
        const total=preview.reduce((sum,r)=>sum+r.stake,0);
        return `<section class="st-preview">
          <div class="between wrap"><div><h2>Review today’s four paper tickets</h2>
          <p class="muted">${money(total)} total at risk · ${money(total/3)} per person</p>${overlap(preview)}</div>
          <div class="row wrap"><button id="strategyCancel" class="secondary">Cancel</button>
          <button id="strategyCompare" class="primary">Save 4 paper tickets</button></div></div>
          <p class="st-warning">You could lose the full amount. Shared games can affect several results. Saving locks today’s prices and prevents a second set.</p>
          ${cards(preview,now,true)}
        </section>`;
      }
      if(current.length){
        return `<section class="st-today"><div class="between wrap st-heading"><h2>Today’s strategy tickets</h2>${overlap(current)}</div>
          ${totals(MoonStrategies.performance(current,now).total)}
          ${cards(current,now)}</section>`;
      }
      return `<section><h2 class="st-heading">Today’s comparison</h2>
        <p class="muted">A complete set needs three parlays and one single. Each strategy takes the highest estimated win chance in its range. Games can overlap.</p>
        <div class="st-grid st-guide">${ids.map(id=>`<article class="panel st-${id}"><h3>${rules[id][0]}</h3>
          <small>${rules[id][1]}</small></article>`).join('')}</div></section>`;
    }

    function benchmark({low,single,participating,saved}){
      return `<section class="panel st-benchmark">
        <div><h2>Single favorite vs. low-risk parlay</h2>
          <p>Single on <b>${participating} of ${saved}</b> saved game dates</p>
          <p class="muted">Only dates when both tickets settled count here. Earlier dates keep their original three parlays.</p>
        </div>
        <table aria-label="Results for matching game dates in the last ${days} days">
          <thead><tr><th scope="col">Matched dates</th><th scope="col" class="st-low">Low-risk parlay</th><th scope="col" class="st-single">Single favorite</th></tr></thead>
          <tbody><tr><th scope="row">Settled tickets</th><td>${low.settled}</td><td>${single.settled}</td></tr>
          <tr><th scope="row">Profit</th><td class="${sign(low.profit)}">${profit(low)}</td><td class="${sign(single.profit)}">${profit(single)}</td></tr>
          <tr><th scope="row">ROI</th><td>${pct(low.roi)}</td><td>${pct(single.roi)}</td></tr></tbody>
        </table>
      </section>`;
    }

    function portfolio(records,now){
      const {stats,total,matched}=MoonStrategies.performance(records,now,days);
      const controls=`<div class="between wrap st-heading">
        <div><h2>Paper performance</h2><small role="status">${total.count} ${total.count===1?'ticket':'tickets'} saved in the last ${days} days</small></div>
        <div class="st-switch" role="group" aria-label="Performance period">
        ${MoonStrategies.periods.map(n=>`<button id="stDays${n}" data-days="${n}" aria-pressed="${n===days}">${n} days</button>`).join('')}</div></div>`;
      if(!total.count)return controls+`<div class="panel st-empty"><strong>No tickets saved in this period</strong>
        <p class="muted">${records.length?'History includes every saved date.':'Save a comparison in Today to start tracking results.'}</p></div>`;
      return controls+totals(total)+comparison(stats)+`<section class="panel strategy-chart">
        <div class="between wrap"><h2>Settled profit over time</h2><div class="row wrap">
          ${ids.map(id=>`<small class="st-${id} st-legend">${rules[id][0]}</small>`).join('')}</div></div>
        ${chart(stats)}</section>${benchmark(matched)}`;
    }
    function missedDays({missed,startedAt}){
      if(startedAt==null&&!missed.length)return '';
      return `<details id="strategyMissed">
        <summary>${missed.length} missed ${missed.length===1?'day':'days'} · Last 365 days</summary>
        ${startedAt==null?'':`<p class="muted">First enabled ${full.format(startedAt)}. Past days without a saved comparison stay empty.</p>`}
        ${missed.length?`<ul>${missed.map(m=>`<li><b>${dateLabel(m.date)}</b><span>${esc(m.reason)}</span></li>`).join('')}</ul>`:''}
      </details>`;
    }
    function scoreControls(history,now,{busy,problem,last}){
      if(!history.length)return '';
      let next=Infinity,ready=false;
      for(const r of history){
        if(!MoonResults.active(r))continue;
        for(const leg of r.legs){
          if(leg.final||!MoonResults.supported(leg))continue;
          const start=Date.parse(leg.start);
          if(start<=now)ready=true;
          else if(start<next)next=start;
        }
      }
      // Update button availability at game time without requesting a score.
      if(Number.isFinite(next)&&next-now<=86400000)wakeAt=setTimeout(render,next-now+50);
      const status=busy?'Checking ESPN scores…':!ready&&Number.isFinite(next)?'Scores after '+local.format(next):last||'ESPN scores · No odds credits';
      return `<div class="row wrap st-score"><small id="strategyStatus" role="status">${esc(status)}</small>
        <button class="secondary" id="strategyCheck" ${busy||problem||!ready?'disabled':''}>Check scores</button></div>`;
    }

    function render(){
      clearTimeout(wakeAt);
      if(root.hidden)return;
      const state=daily.state();
      const {history,enabled,problem,source,message}=state;
      const now=Date.now(),today=MoonSchedule.day({start:now});
      const current=history.filter(r=>r.cohort===today);
      const saved=current.length>0;
      if(enabled||saved||problem||preview?.[0]?.cohort!==today)preview=null;
      const expanded=new Set([...root.querySelectorAll('details[open]')].map(el=>el.id));
      const focused=root.contains(document.activeElement)?document.activeElement.id:'';
      const active=section||(saved||!history.length||preview?'today':'performance');
      const fallback=saved?'Today’s comparison is saved.':enabled?'Waiting for a complete set for today.':'Preview a complete set to compare today’s tickets.';
      root.innerHTML=`<div class="heading"><div><h1>Strategies <span>· Paper only</span></h1>
        <p class="muted">${full.format(now)} · Local times · ${esc(source||'No recent board loaded')}</p></div>
        ${saved||problem?'':`<div class="row wrap"><button class="secondary" id="strategyImport">Import strategy odds</button>
          ${enabled?'':preview?(active==='today'?'':'<button class="primary" id="strategyReview">Review preview</button>'):'<button class="primary" id="strategyPreview">Preview today</button>'}</div>`}</div>
        <div class="panel st-daily">
          <div><label class="check" for="strategyAuto"><input type="checkbox" id="strategyAuto" aria-describedby="strategyTerms"
           ${enabled?'checked':''} ${problem?'disabled':''}> Track daily automatically</label>
           <p class="muted" id="strategyTerms">While Moonshot is open, tracking can save a complete set from live or imported odds. Strategies uses no odds credits. Startup refresh may use credits.</p>
          </div>
          <div class="st-budget"><b>$30 per ticket · $10 per person</b>
           <p class="muted">All four can lose. That costs $120 on paper, or $40 per person.</p></div>
        </div>
        <div id="strategyMessage" class="${problem||errorText?'negative':saved?'positive':'muted'}" role="status">${esc(problem||errorText||message||fallback)}</div>
        <div class="st-note">
        <details id="strategyMethod"><summary>How the comparison works</summary>
          <p>Each strategy builds its own ticket from pregame odds. Tracker, Weekend picks and book filters have no influence. Strategies can pick the same team.</p>
          <p>Each parlay has the highest estimated win chance in its range. Low starts at 50%, medium runs from 25% to under 50%, and high runs from 5% to under 25%. The single picks the strongest favorite.</p>
          <p>Moonshot checks at startup, at local midnight, every 15 minutes, when this window becomes visible and when odds arrive. Live prices expire after six hours and timestamped imports after 24 hours.</p>
          <p>Import strategy odds accepts a timestamped JSON moneyline board for Strategies only. A file’s source and timestamp come from the file itself.</p>
          <p>We consider up to 24 eligible pregame events today in start order and compare two- and three-leg parlays. Moonshot checks every book on the feed and picks the best return at one book quoting all legs. Estimated returns include the stake. Actual prices and parlay rules can differ.</p>
          <p>We remove each book’s margin from both moneylines and average the estimates. Multiplying chances assumes independent outcomes. Correlated games can make that inaccurate. The tiers can share games.</p>
          <p>The single is a separate $30 paper ticket. Break-even is the win rate needed to cover the stake at that price. A higher win rate can still produce a loss.</p>
          <p>Each new set has four tickets. Earlier three-ticket dates stay unchanged. Prices stay fixed and each date can be saved once. This device keeps Strategies separate from Tracker. ESPN score checks use no odds credits. Unverified games stay pending.</p>
          <p>Performance uses the last 7, 30, 90 or 365 days by ticket save time. Open and void tickets stay out of profit and ROI. ROI divides settled profit by settled stakes. Drawdown is the largest drop from a previous peak. The chart uses the time each result was first verified.</p>
        </details>${missedDays(state)}</div>
        <div class="between wrap st-toolbar">
          <div class="st-switch" role="group" aria-label="Strategy views">
            ${Object.entries(sections).map(([id,label])=>`<button id="stView-${id}" data-view="${id}" aria-pressed="${active===id}">${label}</button>`).join('')}</div>
          ${scoreControls(history,now,state)}
        </div>
        ${active==='performance'?portfolio(history,now):active==='history'?historyPanel(history,now):todayPanel(current,now)}`;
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
        preview=null;section='today';
        daily.refresh();
        notify('Prices loaded for Strategies only');
      }catch(error){fail(error);}
    });
    root.addEventListener('change',event=>{
      if(event.target.id==='strategyKind'){
        strategy=event.target.value;limit=6;render();return;
      }
      if(event.target.id!=='strategyAuto')return;
      errorText='';preview=null;
      try{daily.setEnabled(event.target.checked);render();}catch(error){fail(error);}
    });
    root.addEventListener('click',async event=>{
      const button=event.target.closest('button');
      if(!button||button.disabled)return;
      const data=button.dataset;
      if(Object.hasOwn(sections,data.view)){section=data.view;render();return;}
      if(MoonStrategies.periods.includes(Number(data.days))){days=Number(data.days);render();return;}
      if(filters.includes(data.filter)){filter=data.filter;limit=6;render();return;}
      try{
        errorText='';
        switch(button.id){
          case 'strategyImport':input.click();return;
          case 'strategyCheck':await daily.check(true);break;
          case 'strategyMore':limit+=6;break;
          case 'strategyReview':section='today';break;
          case 'strategyPreview':{
            section='today';
            const next=daily.preview();
            if(next.length===4&&ids.every(id=>next.some(r=>r.strategy===id)))preview=next;
            else errorText=daily.state().message||'No complete set for today. Check for recent pregame prices.';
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
