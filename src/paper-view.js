;(() => {
  'use strict';
  const date=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  const pct=p=>p<.001||p>.999?MoonPricing.percent(p):(100*p).toFixed(1)+'%';
  function mount(root,api){
    const {esc,icon,btn,money,notify,report}=api;
    const field=name=>root.querySelector('#paper'+name);
    const signed=n=>n===0?'$0.00':Math.abs(n)<.005?(n<0?'−':'+' )+'<$0.01':(n>0?'+':'')+money(n);
    const us=d=>d>=2?'+'+Math.round((d-1)*100):'−'+Math.round(100/(d-1)).toLocaleString('en-US');
    let timer,rows=[],limit=12,initialized=false;
    root.innerHTML=`<div class="heading"><div>
      <h1>Free Money <span>· Paper simulation</span></h1>
      <p class="muted" id="paperSource"></p></div>
      ${btn('page','Paper tracker','notebook-text','secondary','tracker')}</div>
      <div class="paper-warning">${icon('circle-alert')}<div><strong>Favorites can lose.</strong>
      <span id="paperRisk"></span> A high win rate can still produce a loss over time.</div></div>
      <div class="panel paper-controls">
        <label>Sport<select id="paperGroup"><option value="">All sports</option>
          <option value="ncaab">College basketball</option><option value="mma">UFC / MMA</option>
          <option value="nfl">NFL</option><option value="ncaaf">College football</option></select></label>
        <label>Start time<select id="paperPeriod"><option value="all">All upcoming</option>
          <option value="today">Today · local time</option><option value="24h">Next 24 hours</option></select></label>
        <label>Min. estimated win<select id="paperFloor">
          ${[75,80,85,90,95].map(n=>`<option value="${(n/100).toFixed(2)}">${n}%</option>`).join('')}</select></label>
        <label>Paper stake ($)<input id="paperStake" type="number" min="${MoonStake.min}" max="19999.99" step="0.01" inputmode="decimal" required value="${MoonStake.min}" aria-describedby="paperRisk"></label>
        <label class="check"><input type="checkbox" id="paperPositive">Positive modeled value only</label>
      </div>
      <div class="paper-top"><h2 id="paperCount" aria-live="polite"></h2>
        <span class="muted">Singles · 3+ books · Highest estimated win first</span></div>
      <details class="paper-method"><summary>How to read these numbers</summary>
        <p>Implied probability is the break-even rate at the listed price. We remove each book’s margin from its full moneyline, then average the estimates. The range shows how much the books disagree. Books can share information and be wrong together.</p>
        <p>Average net is the estimated win chance times the total return, less the stake. The value filter also requires every other book’s estimate to be at least 75% and above break-even. The result depends on the prices and does not predict a profit.</p>
        <p>Downside assumes a settled loss. A void, tie or changed price can affect the result. Paper tracking only saves a hypothetical single on this device.</p>
      </details>
      <div class="paper-grid" id="paperRows"></div>
      <button type="button" class="secondary" id="paperMore" hidden>Show more favorites</button>`;

    function isTracked(t){
      return api.records().some(r=>{
        const leg=r.legs?.[0];
        return r.status==='Open'&&r.legs?.length===1&&leg?.start===t.event.start&&leg.index===t.index&&
          r.book===t.book&&r.stake===t.stake&&r.gross===t.gross&&
          JSON.stringify(leg.outcomes)===JSON.stringify(t.event.outcomes);
      });
    }
    function card(t,i){
      const {event:e,decimal,probability,loss,implied,stake,gross,ev,book,index}=t;
      const saved=isTracked(t);
      const title=esc(e.outcomes[index]),when=date.format(new Date(e.start));
      const gap=probability-implied;
      return `<article class="panel paper-pick">
        <div class="between"><span class="eyebrow">${esc(e.league)}</span><small>${when}</small></div>
        <div class="paper-match"><div><h3>${title}</h3><span class="muted">${esc(e.title)}</span></div>
          <div><b>${us(decimal)}</b><small>${esc(book)}</small></div></div>
        <div class="paper-metrics">
          <div><small>Est. win</small><b>${pct(probability)}</b></div>
          <div><small>Est. loss</small><b class="negative">${pct(loss)}</b></div>
          <div><small>Implied</small><b>${pct(implied)}</b></div>
        </div>
        <div class="paper-bar" aria-hidden="true"><span style="width:${100*probability}%"></span></div>
        <p class="paper-range">Favorite · ${t.minSources} books · ${pct(t.low)}–${pct(t.high)} estimated win range</p>
        <div class="paper-metrics paper-payoff">
          <div><small>Win profit</small><b>${signed(gross-stake)}</b></div>
          <div><small>Loss</small><b class="negative">${money(-stake)}</b></div>
          <div><small>Avg. net</small><b class="${ev<0?'negative':''}">${signed(ev)}</b></div>
        </div>
        <div class="paper-bottom">
          <small>${Math.abs(gap)<.0005?'Near break-even':gap<0?'Below break-even':'Above break-even'}<br>${money(gross)} return if won<br>${esc(MoonStake.split(gross))}</small>
          <button type="button" class="secondary" data-paper-track="${i}" aria-label="${saved?'Tracked':'Track on paper'} · ${title}" ${saved?'disabled':''}>
            ${icon(saved?'check':'bookmark')} ${saved?'Tracked':'Track on paper'}</button>
        </div>
      </article>`;
    }
    function settings(){
      return {stake:field('Stake').valueAsNumber,group:field('Group').value,period:field('Period').value,
        floor:Number(field('Floor').value),positive:field('Positive').checked,books:api.getBooks()};
    }
    function pause(){clearTimeout(timer);}
    function render(){
      pause();
      if(root.hidden)return;
      if(!initialized){field('Stake').value=String(MoonStake.normalize(api.getStake()));initialized=true;}
      const events=api.getEvents(),config=settings();
      const valid=field('Stake').validity.valid&&MoonStake.valid(config.stake);
      field('Source').textContent=api.getSource()+' · Local start times';
      field('Risk').textContent=valid?'A loss costs the full '+money(config.stake)+' paper stake ('+MoonStake.split(config.stake)+').':'Each loss costs the entire paper stake.';
      rows=valid?MoonPaperScreen.list(events,config):[];
      field('Count').textContent=rows.length===1?'1 favorite':rows.length+' favorites';
      field('More').hidden=rows.length<=limit;
      const message=!valid?'Enter a paper stake from $30 to $19,999.99.':!events.length?'Load odds or import a snapshot to compare upcoming favorites.':
        config.positive?'No picks pass the positive value filter at these prices.':'No upcoming singles match these filters with three complete quotes and a total return of $20,000 or less.';
      field('Rows').innerHTML=rows.length?rows.slice(0,limit).map(card).join(''):
        `<div class="panel empty">${icon('list-filter')}<h3>${valid?'No matching favorites':'Check the paper stake'}</h3><p class="muted">${message}</p>${valid&&!events.length?btn('data','Odds source','database'):''}</div>`;
      const now=Date.now(),midnight=new Date(now);midnight.setHours(24,0,0,0);
      let next=midnight.getTime();
      for(const e of events){
        const time=Date.parse(e.start);
        if(time>now)next=Math.min(next,time);
        if(config.period==='24h'&&time-86400000>now)next=Math.min(next,time-86400000);
      }
      timer=setTimeout(render,Math.max(100,next-now+20));
    }
    root.addEventListener('change',e=>{
      if(e.target.matches('select,input[type=checkbox]')){limit=12;render();}
    });
    field('Stake').addEventListener('input',render);
    field('More').addEventListener('click',()=>{limit+=12;render();});
    root.addEventListener('click',e=>{
      const button=e.target.closest('[data-paper-track]');
      if(!button||button.disabled)return;
      const t=rows[Number(button.dataset.paperTrack)];
      if(!t||!field('Stake').validity.valid||!api.getEvents().includes(t.event)||Date.parse(t.event.start)<=Date.now()){
        render();return notify('This event is no longer available.');
      }
      const current=MoonPaperScreen.list([t.event],settings())[0];
      if(!current||current.index!==t.index||current.gross!==t.gross||current.book!==t.book||current.probability!==t.probability){
        render();return notify('The prices changed. Check the updated pick.');
      }
      try{
        const game=t.event;
        const picks=[`${game.league} · ${game.outcomes[t.index]} (${game.title}) ${us(t.decimal)} · Favorite`];
        api.onTrack({...t,picks,paperScreen:true});
        if(isTracked(t)){
          button.disabled=true;
          button.innerHTML=icon('check')+' Tracked';
          button.setAttribute('aria-label','Tracked · '+game.outcomes[t.index]);
        }
      }catch(error){report(error);}
    });
    return {render,pause};
  }
  globalThis.MoonPaperView=Object.freeze({mount});
})();
