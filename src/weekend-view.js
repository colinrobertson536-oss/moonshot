;(() => {
  'use strict';
  const date=d=>d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
  const clock=s=>new Date(s).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
  const pct=MoonPricing.percent;
  const price=d=>d>=2?'+'+Math.round(100*(d-1)):'−'+Math.round(100/(d-1));
  function mount(root,{esc,money,notify,report,read,save,currentBoard}){
    let stamp='',keys=[],stake=30,seed=0,group=null,custom=null,invalid='',expiry;
    const find=id=>root.querySelector('#'+id);
    const source=()=>custom?MoonWeekendBoard.parse(custom):currentBoard();
    const leagueTime=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'Local time';
    function card(t,i,events){
      const picks=t.legs.map(l=>({e:events.find(e=>e.id===l.id),i:l.index}));
      const label=date(new Date(picks[0].e.start));
      const legs=picks.map(({e,i})=>{
        const choice=MoonPricing.side(e,i);
        return `<div class="wk-leg"><time>${clock(e.start)}</time><span><strong>${esc(e.outcomes[i])}</strong>
          <small>${esc(e.league)} · ${i===2?esc(e.title):'vs '+esc(e.outcomes[1-i])}</small></span>
          <span>${price(e.odds[t.book][i])}<small>${esc(choice.label)}</small></span></div>`;
      }).join('');
      const saved=t.saved||read().some(r=>r.legs?.length===t.legs.length&&t.legs.every(l=>r.legs.some(g=>g?.id===l.id)));
      return `<article class="panel wk-card"><div class="between"><b>${label} · ${picks.length} legs</b><small>${esc(t.book)}</small></div>
        ${legs}<div class="wk-est"><span>Est. win <b>${pct(t.probability)}</b></span><span>Est. loss <b>${pct(1-t.probability)}</b></span>
        <span>Est. return <b>${money(t.gross)}</b></span></div>
        <p class="hint">${(t.gross/t.stake).toFixed(2)}× including stake · ${MoonStake.split(t.gross)} if won</p>
        <button class="${saved?'secondary':'primary'}" data-wk-track="${i}" ${saved?'disabled':''}>${saved?'Tracked on paper':'Track on paper'}</button></article>`;
    }
    function render(){
      clearTimeout(expiry);
      const now=Date.now(),days=MoonWeekend.days(now),windowKey=days.map(d=>d.key+d.ended).join(',');
      if(windowKey!==stamp){stamp=windowKey;keys=days.filter(d=>!d.ended).map(d=>d.key);group=null;}
      let b,message='';
      try{
        b=source();
        if(!b)message='Load odds or import a timestamped board to start.';
        else if(!MoonWeekendBoard.fresh(b.at,now)){b=null;message='Prices are over 24 hours old or dated in the future. Choose a recent snapshot.';}
      }catch(e){message=e.message;}
      if(!b||group&&(group.at!==b.at||group.books!==JSON.stringify(b.books)||
          group.tickets.some(t=>t.legs.some(l=>!b.events.some(e=>e.id===l.id&&Date.parse(e.start)>now)))))group=null;
      if(!root.hidden){
        const next=new Date(now);next.setHours(24,0,0,0);
        const wake=Math.min(+next,b?b.at+86400001:Infinity,...(b?.events||[]).map(e=>Date.parse(e.start)).filter(t=>t>now));
        expiry=setTimeout(()=>{if(!root.hidden)render();},Math.max(100,wake-now+10));
      }
      const good=MoonStake.valid(stake),enabled=good&&b&&keys.length;
      const summary=b?`${b.imported?'Imported':'Loaded'} odds · ${b.events.length} games on board · ${date(new Date(b.at))} at ${clock(b.at)}`:message;
      root.innerHTML=`<div class="heading"><div><h1>Weekend parlays</h1><p class="muted">Paper only · Local kickoffs and start times · ${esc(leagueTime())}</p></div>
        <div class="row">${custom?'<button class="secondary" id="wkUse">Use current board</button>':''}<button class="secondary" id="wkImport">Import board</button><input type="file" accept=".json" id="wkFile" hidden></div></div>
        <div class="panel wk-start">
          <div class="between"><div><b>Pick your days</b><p class="hint">${esc(summary)}</p></div>
          <label>Stake per ticket · $30 min<input id="wkStake" type="number" min="30" max="1000000" step=".01" value="${stake}" required></label></div>
          <div class="wk-controls"><div class="row">${days.map(d=>`<button class="secondary" data-wk-day="${d.key}" aria-pressed="${keys.includes(d.key)}" ${d.ended?'disabled':''}>${date(d.date)}</button>`).join('')}</div>
          <div class="row"><button class="primary" id="wkGenerate" ${enabled?'':'disabled'}>Generate 10</button>
          <button class="secondary" id="wkShuffle" ${enabled&&group?'':'disabled'}>Shuffle</button></div></div>
          <p id="wkSplit" class="hint">${good?MoonStake.split(stake):'Use $30 or more, in cents.'} · Each ticket risks its entire paper stake.</p>
        </div>
        <div class="wk-info">Two or three games, one day, one book. Estimated returns multiply individual moneylines. Actual parlay offers can differ. Win estimates remove each book’s margin and assume independent results. Shared games link losses across tickets.</div>
        <p class="alert" role="status" ${invalid?'':'hidden'}>${esc(invalid)}</p>
        <div id="wkOutput">${group?
          `<div class="between"><h2>${group.tickets.length} of 10 parlays</h2><small>${group.eligible} eligible games · Nothing saved until you choose</small></div>
          ${group.tickets.length<10?'<p class="note">Fewer than ten distinct parlays qualify. Each needs two upcoming games on the same day at one book, a new game combination and an estimated return up to $20,000. Select more days or use another board.</p>':''}
          <div class="wk-grid">${group.tickets.map((t,i)=>card(t,i,b.events)).join('')}</div>`:
          `<div class="panel empty"><h2>${b?'Build a weekend lineup':'Waiting for recent odds'}</h2><p class="muted">${!keys.length?'Select a day to generate parlays.':b?'Generate a mix of competitive matchups and longer shots, then choose which tickets to track.':'Use a board with prices from the past 24 hours.'} Generating uses no odds credits.</p></div>`}</div>`;
    }
    root.addEventListener('input',e=>{
      if(e.target.id!=='wkStake')return;
      stake=e.target.valueAsNumber;group=null;
      find('wkOutput').textContent='';
      find('wkSplit').textContent=MoonStake.valid(stake)?MoonStake.split(stake)+' · Entire stake at risk.':'Use $30 or more, in cents.';
      find('wkShuffle').disabled=true;
      let board;
      try{board=source();}catch{}
      find('wkGenerate').disabled=!keys.length||!MoonStake.valid(stake)||!MoonWeekendBoard.fresh(board?.at,Date.now());
    });
    root.addEventListener('click',e=>{
      const button=e.target.closest('button');
      if(!button||button.disabled)return;
      try{
        invalid='';
        if(button.id==='wkImport')return find('wkFile').click();
        if(button.id==='wkUse'){custom=null;group=null;}
        else if(button.hasAttribute('data-wk-day')){
          const key=button.dataset.wkDay;
          keys=keys.includes(key)?keys.filter(d=>d!==key):[...keys,key];group=null;
        }else if(['wkGenerate','wkShuffle'].includes(button.id)){
          const b=source(),now=Date.now();
          if(!MoonWeekendBoard.fresh(b?.at,now))throw new Error('Use a board from the past 24 hours.');
          seed=button.id==='wkShuffle'?seed+1:0;
          const result=MoonWeekend.generate(b.events,{now,keys,books:b.books,stake,seed,records:read()});
          group={...result,at:b.at,books:JSON.stringify(b.books)};
        }else if(button.hasAttribute('data-wk-track')){
          const t=group?.tickets[+button.dataset.wkTrack],b=source();
          if(!t||!b||b.at!==group.at||!keys.includes(t.day))throw new Error('This board has changed. Generate a new set.');
          const record=MoonWeekendBoard.record(t,b);
          save(record);t.saved=true;
        }else return;
        render();
      }catch(err){invalid=err.message;render();report(err);}
    });
    root.addEventListener('change',async e=>{
      if(e.target.id!=='wkFile')return;
      const file=e.target.files?.[0];if(!file)return;
      try{
        if(file.size>12582912)throw new Error('Choose an odds board under 12 MB.');
        const next=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
        MoonWeekendBoard.parse(next);
        group=null;custom=next;invalid='';
        notify('Board available in Weekend only. Your Builder draft is unchanged.');
      }catch(err){invalid=err instanceof SyntaxError?'Invalid JSON board.':err.message;}
      render();
    });
    return {render};
  }
  globalThis.MoonWeekendView=Object.freeze({mount});
})();
