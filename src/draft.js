// Odds board and local draft. A card highlights the best price on each
// side. A ticket always uses a single book for all its selections.
;(() => {
'use strict';
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const num = x => x.toLocaleString('en-US',{ maximumFractionDigits:0 });
const money = x => Math.abs(x)>=1e21?'$'+String(x):x.toLocaleString('en-US',{style:'currency',currency:'USD'});
const pct = p => MoonPricing.percent(p);
const date = new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const fold = s => String(s).trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/\s+/g,' ');
const button = (key,name,symbol='',cls='secondary',extra='') =>
  `<button type="button" class="${cls}" data-draft="${key}" ${extra}>${symbol?icon(symbol):''}${name}</button>`;
const primary = [
  ['ncaab','College basketball'],['mma','UFC / MMA'],['nfl','NFL'],['ncaaf','College football'],['all','All sports']
];
function category(e) {
  const text = fold(e.sport+' '+e.league).replace(/[_-]/g,' ');
  if(/\b(?:ncaab|ncaamb|wncaab|ncaawb|college basketball)\b/.test(text) ||
    (text.includes('basketball') && /\b(?:college|ncaa)\b/.test(text))) return 'ncaab';
  if(/\b(?:mma|mixed martial arts|ufc)\b/.test(text)) return 'mma';
  if(/\bnfl\b/.test(text)) return 'nfl';
  if(/\b(?:ncaaf|cfb|college football)\b/.test(text) ||
    (text.includes('football') && /\b(?:college|ncaa)\b/.test(text))) return 'ncaaf';
  return '';
}

// Room snapshots can assign new event IDs. Store the selected participant
// and full matchup including scheduled time, never carry an index across syncs.
function fingerprint(e) {
  return JSON.stringify([e.sport,e.league,Date.parse(e.start),e.outcomes.slice().sort()]);
}
function selection(event,index) {
  return { fingerprint:fingerprint(event), name:event.outcomes[index], title:event.title,
    league:event.league, event, index };
}
function reconcile(rows,events) {
  const candidates=new Map();
  for (const e of events) {
    const key=fingerprint(e);
    candidates.set(key,candidates.has(key)?null:e);
  }
  return rows.map(r=>{
    const event=candidates.get(r.fingerprint);
    const index=event?.outcomes.indexOf(r.name) ?? -1;
    return index<0?{...r,event:null,index:-1}:selection(event,index);
  });
}

let root, opts, selected=[], items=[], allowed=[], categoryName='all', query='', limit=36;
let stake, ticket, callbackBusy=false, openCards=new Set(), pending=null;
const by = sel => root.querySelector(sel);
const defaultStake = () => MoonStake.normalize(opts?.getStake?.());
const validStake = () => MoonStake.valid(+stake) && /^\d+(?:\.\d{0,2})?$/.test(stake);
const price = x => opts.getDecimal?.() ? x.toFixed(2) :
  x>=2 ? '+'+num((x-1)*100) : '−'+num(100/(x-1));
const error = msg => {by('.draft-error').textContent=msg;by('.draft-error').hidden=!msg;};
const source = () => String(opts.getSource?.() || 'Current board');
function again() {
  if(!root) return;
  by('#draftSameDay').checked=!!opts.sameDay?.();
  const raw=opts.getEvents()||[];
  const schedule=MoonSchedule.cardAvailable();
  const hasLiveCard=!raw.length&&schedule&&opts.getFightBoard?.()?.autoDisplay;
  if(hasLiveCard&&categoryName==='all')categoryName='mma';
  const view=raw.length>0||categoryName==='mma'&&schedule;
  by('.draft-connect').hidden=view;
  by('.draft-connect [data-draft=openCard]').hidden=!schedule;
  by('.draft-loaded').hidden=!view;
  if(!view){
    // A refresh can briefly empty the board. Retain pick identities for
    // reconciliation when prices return, but never offer a stale quote.
    selected=reconcile(selected,[]);
    ticket=null; items=[]; allowed=[];
    for(const part of ['.draft-grid','.draft-content','.draft-overview','.draft-filters','.draft-description','.draft-count','.draft-ufc']){
      by(part).replaceChildren();
    }
    error('');
    return;
  }
  allowed=opts.getBooks?.()??Array.from(new Set(raw.flatMap(e=>Object.keys(e.odds))));
  const includePast=/import|histor|snapshot/i.test(source());
  const current=raw.filter(e=>includePast || Date.parse(e.start)>Date.now());
  selected=reconcile(selected,current);
  items=current.map(event=>{
    const books=allowed.filter(b=>Object.hasOwn(event.odds,b));
    const best=event.outcomes.map((_,i)=>books.reduce((winner,b)=>
      winner==null || event.odds[b][i]>event.odds[winner][i]?b:winner,null));
    return {event,books,best,kind:category(event),fingerprint:fingerprint(event),
      search:fold([event.league,event.sport,event.title,...event.outcomes,...books,MoonSchedule.dallas(event)?'ufc dallas jan 16 january 2027':''].join(' '))};
  }).filter(row=>row.books.length).sort((a,b)=>Number(!!b.kind)-Number(!!a.kind)||Date.parse(a.event.start)-Date.parse(b.event.start));
  const sports=[...new Set(items.map(i=>i.event.sport))].sort();
  if(categoryName.startsWith('sport:')&&!sports.includes(categoryName.slice(6))) categoryName='all';
  by('.draft-description').textContent=source()+' · '+items.length+' priced events · '+allowed.length+' books · Local start times';
  by('[data-draft=refresh]').hidden=!raw.length&&!hasLiveCard;
  by('.draft-filters').innerHTML=primary.map(([key,label])=>{
    const count=items.filter(row=>key==='all'||row.kind===key).length;
    return button('tab',label+' <span>'+count+'</span>','','draft-tab',
      `data-cat="${key}" aria-pressed="${categoryName===key}"`);
  }).join('')+`<select aria-label="Filter by sport" class="draft-sports ${categoryName.startsWith('sport:')?'active':''}"><option value="all">More sports</option>${sports.map(s=>{
    const id='sport:'+s;return `<option value="${esc(id)}" ${id===categoryName?'selected':''}>${esc(s)}</option>`;
  }).join('')}</select>`+(schedule&&categoryName!=='mma'?button('openCard','UFC Dallas · Jan 16','chevron-right','secondary ufc-link'):'');
  by('.draft-search input').value=query;
  by('#draft-stake').value=stake;
  renderCards();
  renderTicket();
}

function card(item,index) {
  const {event:e,books,best,fingerprint:key}=item;
  const rows=e.outcomes.map((name,i)=>{
    const book=best[i],market=MoonPricing.side(e,i),line=e.odds[book][i];
    const chosen=selected.some(r=>r.event===e&&r.index===i);
    return `<button class="draft-option" type="button" data-draft="choose" data-pos="${index}" data-side="${i}" aria-pressed="${chosen}">
      <span class="draft-team">${esc(name)}<span class="draft-caption"><em class="${market.favorite?'favorite-label':''}">${market.label}</em> · ${market.probability<.001?pct(market.probability):(market.probability*100).toFixed(1)+'%'} est.</span></span>
      <span class="draft-pay"><b>${price(line)}</b> <small>${esc(book)}</small>
      <span class="draft-caption" data-profit="${line}"></span></span>${icon(chosen?'check':'plus')}</button>`;
  }).join('');
  return `<article class="panel draft-game">
    <div class="between"><span class="tag">${esc(e.league)}</span><small>${esc(date.format(new Date(e.start)))}</small></div>
    <div class="draft-options">${rows}</div>
    <details data-comparison="${index}" ${openCards.has(key)?'open':''}>
      <summary>${books.length} ${books.length===1?'book':'books'} · View prices ${icon('chevron-down')}</summary>
      <div class="draft-prices"></div>
    </details></article>`;
}
function priceTable(el) {
  const item=items[+el.dataset.comparison];
  if(!item||!el.open) return;
  const {event:e,books,best}=item;
  const body=el.querySelector('.draft-prices');
  if(body.childElementCount)return;
  body.innerHTML=`<table aria-label="Prices for ${esc(e.title)}"><thead><tr><th>Book</th>${e.outcomes.map(name=>'<th>'+esc(name)+'</th>').join('')}</tr></thead><tbody>${books.map(b=>
    `<tr><td>${esc(b)}</td>${e.odds[b].map((x,i)=>`<td class="${x===e.odds[best[i]][i]?'positive':''}">${price(x)}${x===Math.min(...e.odds[b])&&new Set(e.odds[b]).size>1?'<span class="book-favorite">Favorite</span>':''}</td>`).join('')}</tr>`
  ).join('')}</tbody></table>`;
}
const statuses={
  absent:'Awaiting odds',stale:'Price over 6h old',incomplete:'Incomplete line',
  unsupported:'Unsupported book',filtered:'Book filtered out',threeway:'Three-way only',
  conflict:'Check date or pairing',started:'Already started'
};
function renderLineup(terms){
  const section=by('.draft-ufc'), shown=new Set();
  section.replaceChildren();
  if(categoryName!=='mma'&&!(categoryName==='all'&&query.trim()))return shown;
  const board=opts.getFightBoard?.();
  if(!board)return shown;
  const {rows,priced,note,filtered,canLoad}=board;
  const prices=[],waiting=[];
  for(const {names,state,event} of rows){
    const index=event?items.findIndex(item=>item.event===event):-1;
    const lookup=fold(['UFC Dallas MMA Fight Night Jan 16 January 2027',names.join(' vs '),items[index]?.search||''].join(' '));
    if(!terms.every(q=>lookup.includes(q)))continue;
    if(index>=0){
      prices.push(card(items[index],index));
      shown.add(event);
    }else{
      waiting.push(`<li class="ufc-pending"><span>${esc(names[0])} <em>vs</em> ${esc(names[1])}</span><small>${esc(statuses[state]||'Awaiting odds')}</small></li>`);
    }
  }
  if(!prices.length&&!waiting.length)return shown;
  const action=filtered?'<button type="button" class="secondary" data-action="filters">Books &amp; odds</button>':
    canLoad?'<button type="button" class="secondary" data-action="data">Odds source</button>':'';
  section.innerHTML=`<section class="ufc-lineup panel" aria-label="UFC Dallas fight card">
    <div class="ufc-header">
      <div><div class="eyebrow">UFC Fight Night · Dallas</div>
        <h2>Rodriguez vs Garcia</h2>
        <small>Sat, Jan 16, 2027 · Prelims 5 PM ET · Main card 8 PM ET</small>
      </div>
      <strong class="ufc-tally">${priced} of ${rows.length} priced</strong>
    </div>
    <div class="ufc-note"><span>${esc(note)}</span>${action}</div>
    ${prices.length?'<div class="ufc-priced">'+prices.join('')+'</div>':''}
    ${waiting.length?'<ul class="ufc-schedule">'+waiting.join('')+'</ul>':''}
    <small class="ufc-source">Lineup from UFC.com · Checked Dec 13, 2026 · Bouts can change</small>
  </section>`;
  return shown;
}
function renderCards() {
  const matches=[];
  const q=fold(query).split(/\s+/);
  const featured=renderLineup(q);
  const lineup=!!by('.ufc-lineup');
  items.forEach((row,index)=>{
    if(featured.has(row.event))return;
    if(categoryName!=='all'&&categoryName!==row.kind&&categoryName!=='sport:'+row.event.sport)return;
    if(q.every(term=>row.search.includes(term)))matches.push(index);
  });
  const n=matches.length+featured.size;
  by('.draft-count').textContent=`${n} priced ${n===1?'event':'events'} · Best price per pick`;
  by('.other-events').hidden=!lineup||!matches.length;
  by('.other-events').textContent=categoryName==='mma'?'Other MMA markets':'Other matching events';
  by('.draft-grid').innerHTML=matches.length?matches.slice(0,limit).map(i=>card(items[i],i)).join(''):lineup?'':
    `<div class="panel empty">${icon('search')}<h2>No matching events</h2>
      <p class="muted">${categoryName==='mma'?'MMA coverage can include several promotions. ':''}Check your loaded leagues and search terms.</p>
      ${button('all','Show all events')}</div>`;
  for(const el of root.querySelectorAll('details[data-comparison][open]'))priceTable(el);
  by('[data-draft=more]').hidden=matches.length<=limit;
  restrictDays();
  updateProfit();
}
function draftDays(){
  return new Set(selected.filter(r=>r.event).map(r=>MoonSchedule.day(r.event)));
}
function restrictDays(){
  const enabled=by('#draftSameDay').checked,dates=draftDays();
  const first=selected.find(r=>r.event);
  const note=by('.draft-date');
  note.hidden=!enabled;
  note.textContent=!first?'First pick sets the local date.':dates.size>1?'Remove picks until all start on the same local date.':
    new Date(first.event.start).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})+' · Local time';
  for(const btn of root.querySelectorAll('[data-draft=choose]')){
    const e=items[+btn.dataset.pos].event;
    const locked=enabled&&dates.size>0&&btn.getAttribute('aria-pressed')!=='true'&&(dates.size>1||!dates.has(MoonSchedule.day(e)));
    btn.disabled=locked;
    if(locked)btn.title='Same day only is on. Remove other dates or change the setting in Your ticket.';
    else btn.removeAttribute('title');
  }
}
function updateProfit(){
  const valid=validStake();
  for(const el of root.querySelectorAll('[data-profit]')){
    el.textContent=valid?money(+stake*(+el.dataset.profit-1))+' profit':'';
  }
}
function updateSelection() {
  for(const btn of root.querySelectorAll('[data-draft=choose]')){
    const item=items[+btn.dataset.pos];
    const picked=selected.some(r=>r.event===item.event&&r.index===+btn.dataset.side);
    btn.setAttribute('aria-pressed',String(picked));
    btn.querySelector('use').setAttribute('href',picked?'#i-check':'#i-plus');
  }
  restrictDays();
  renderTicket();
}
function renderTicket() {
  const n=selected.length;
  const summary=by('.draft-overview'), content=by('.draft-content');
  const label=n===1?'1 pick':n+' picks';
  by('.draft-size').textContent=label;
  by('[data-draft=clear]').hidden=!n;
  by('.draft-jump').hidden=!n;
  const valid=validStake(),split=by('#draft-split');
  split.textContent=valid?'Paper stake · '+MoonStake.split(+stake):'Enter $30 to $1,000,000 with up to two decimals.';
  split.classList.toggle('alert',!valid);
  let issue='';
  ticket=null;
  if(n) {
    if(!valid) {
      issue='Check the paper stake to see the return.';
    } else if(selected.some(r=>!r.event)) {
      issue='A game changed or left the board. Remove the unavailable pick before repricing.';
    } else if(by('#draftSameDay').checked&&draftDays().size>1) {
      issue='This ticket spans multiple dates. Remove a pick or turn off Same day only.';
    } else {
      try {
        const legs=selected.map(r=>({id:r.event.id,index:r.index}));
        const quote=MoonPricing.quote(items.map(row=>row.event),legs,+stake,allowed);
        const picks=selected.map(r=>r.league+' · '+r.name+' ('+r.title+') '+price(r.event.odds[quote.book][r.index])+' · '+MoonPricing.side(r.event,r.index).label);
        ticket={...quote,stake:+stake,source:source(),picks};
      } catch(err){issue=err.message;}
    }
  }
  by('.draft-jump').textContent='View ticket · '+label+(ticket?' · '+money(ticket.gross):'');
  if(!n){
    summary.innerHTML='';
    content.innerHTML=`<div class="draft-placeholder">${icon('ticket')}<h3>Choose your first pick</h3>
      <p class="muted">Select a team or player from any sport. You can mix up to 12 events. We’ll compare the full ticket at each book.</p></div>`;
    return;
  }
  const metric=(name,value,cls='')=>`<div><small>${name}</small><b class="${cls}">${value}</b></div>`;
  const decimal=ticket ? ticket.gross/ticket.stake : null;
  const notice=ticket && MoonPricing.capNotice(ticket.gross,decimal,MoonStake.min);
  const warning=notice ? `<div class="draft-cap alert">${icon('circle-alert')}<span>${esc(notice)}</span>
    ${MoonPricing.maxStake(decimal)>=MoonStake.min ? button('limit','Use maximum stake','check','secondary') : ''}</div>` : '';
  summary.innerHTML=ticket?`<div class="hero"><div class="eyebrow">Estimated return</div><div class="total">${money(ticket.gross)}</div>
    <div class="row">If won · ${esc(MoonStake.split(ticket.gross))}</div>
    <div class="row">${esc(ticket.book)} · ${price(decimal)} odds</div></div>${warning}
    <div class="stats">${metric('Est. chance',pct(ticket.probability))}${metric('Break-even',pct(+stake/ticket.gross))}${metric('Avg. net',money(ticket.ev),ticket.ev>0?'positive':ticket.ev<0?'negative':'')}</div>`:
    `<p class="note alert draft-issue">${esc(issue)}</p>`;
  const picks=selected.map((r,i)=>`<div class="draft-pick">
    <div><strong>${esc(r.name)}</strong>${r.event?sideTag(r.event,r.index):''}<small class="${r.event?'':'alert'}">${esc(r.league)} · ${r.event?esc(r.title)+' · '+date.format(new Date(r.event.start)):'Unavailable'}</small></div>
    <b>${ticket?price(r.event.odds[ticket.book][r.index]):'—'}</b>
    ${button('remove','','x','iconbtn',`data-n="${i}" aria-label="Remove ${esc(r.name)}"`)}</div>`).join('');
  const actions=ticket?`<div class="inline">
    ${button('track','Track ticket','bookmark','primary flex')}
    ${button('copy','Copy','copy','secondary')}
    ${Number.isSafeInteger(Math.round(ticket.gross*100))?button('compare','Compare return','arrow-right','secondary'):''}</div>
    <details class="draft-other"><summary>Full ticket by book · ${Object.keys(ticket.returns).length}</summary>
    ${Object.entries(ticket.returns).sort((a,b)=>b[1]-a[1]).map(([b,gross])=>
      `<div class="between ${b===ticket.book?'positive':''}"><span>${esc(b)}</span><b>${money(gross)}</b></div>`).join('')}</details>
    <div class="hint">All picks use ${esc(ticket.book)}’s prices. Return includes stake. Estimates assume independent results. The final price and eligibility can vary.</div>`:'';
  content.innerHTML=`<div class="draft-picklist">${picks}</div>${actions}`;
}
function reset() {
  const stayOnCard=categoryName==='mma'&&MoonSchedule.cardAvailable()&&by('.ufc-lineup');
  pending=null; selected=[];openCards.clear(); query='';categoryName=stayOnCard?'mma':'all';limit=36;stake=defaultStake();
  if(root){error('');again();}
}
function openCard(){
  if(!MoonSchedule.cardAvailable())return;
  categoryName='mma';query='';limit=36;
  again();
  by('.draft-controls').scrollIntoView({block:'nearest'});
}
function set(legs,amount) {
  if(!root){pending={legs,amount};return;}
  const all=opts.getEvents();
  if(!Array.isArray(legs)||!legs.length||legs.length>12||new Set(legs.map(l=>l.id)).size!==legs.length)
    throw new Error('Use one pick per event and up to 12 events.');
  const next=legs.map(l=>{
    const e=all.find(e=>e.id===l.id);
    if(!e||!Number.isInteger(l.index)||!e.outcomes[l.index])throw new Error('Check these picks against the latest board.');
    return selection(e,l.index);
  });
  selected=next;stake=MoonStake.normalize(amount);query='';categoryName='all';limit=36;error('');again();
}
async function action(ev) {
  const target=ev.target.closest('[data-draft]');
  if(!target||target.disabled)return;
  error('');
  try{
    const current=new Set(opts.getEvents());
    if(['choose','copy','track','compare','limit'].includes(target.dataset.draft)&&items.some(r=>!current.has(r.event))){
      again();error('The board changed. Check your picks and prices before continuing.');return;
    }
    switch(target.dataset.draft) {
      case 'openCard':openCard();break;
      case 'all':categoryName='all';query='';limit=36;again();break;
      case 'tab':categoryName=target.dataset.cat;limit=36;again();break;
      case 'more':limit+=36;renderCards();break;
      case 'jump':by('.draft-aside').scrollIntoView({block:'start'});break;
      case 'top':root.scrollIntoView({block:'start'});break;
      case 'refresh':
        if(callbackBusy)return;
        callbackBusy=true;target.disabled=true;target.textContent='Refreshing…';
        try{await opts.onRefresh();again();}
        finally{callbackBusy=false;target.disabled=false;target.innerHTML=icon('rotate-ccw')+' Refresh';}
        break;
      case 'choose':{
        const item=items[+target.dataset.pos], side=+target.dataset.side;
        if(!item)return;
        const i=selected.findIndex(r=>r.fingerprint===item.fingerprint);
        if(i>=0 && selected[i].name===item.event.outcomes[side]) selected.splice(i,1);
        else if(i>=0)selected[i]=selection(item.event,side);
        else if(selected.length<12)selected.push(selection(item.event,side));
        else {error('Remove a pick to stay within 12 events.');return;}
        updateSelection();break;
      }
      case 'remove':selected.splice(+target.dataset.n,1);updateSelection();break;
      case 'clear':selected=[];updateSelection();break;
      case 'limit':{
        if(!ticket || !MoonPricing.overCap(ticket.gross))return;
        const max=MoonPricing.maxStake(ticket.gross/ticket.stake);
        if(!(max>=MoonStake.min && max<ticket.stake))return;
        stake=max.toFixed(2);by('#draft-stake').value=stake;
        renderTicket();updateProfit();break;
      }
      case 'track':if(ticket)await opts.onTrack(ticket);break;
      case 'copy':if(ticket)await opts.onCopy(ticket);break;
      case 'compare':if(ticket)await opts.onCompare(ticket.stake,Math.round(ticket.gross*100)/100);break;
    }
  }catch(err){error(err.message);}
}
function connection() {
  return `<section class="draft-connect panel" aria-labelledby="draft-intro" hidden>
    <div class="hero">
      <div class="eyebrow">${icon('radio')} Odds board</div>
      <h1 id="draft-intro">Compare odds across sportsbooks</h1>
      <p>Build a ticket across sports. Connect with your key from The Odds API or import a saved odds file in JSON format.</p>
      <div class="inline"><button type="button" class="primary" data-action="data">Load odds ${icon('arrow-right')}</button>
      ${button('openCard','UFC Dallas · Jan 16','chevron-right','secondary ufc-link')}</div>
    </div>
    <div class="draft-shortcuts">
      <button type="button" data-action="room">${icon('orbit')}
        <span>Join room<small>Use an invite code to see your group’s odds.</small></span>${icon('chevron-right')}
      </button>
      <button type="button" data-action="page" data-idx="slip">${icon('scan-line')}
        <span>Read a slip<small>Check a screenshot on this device.</small></span>${icon('chevron-right')}
      </button>
    </div>
  </section>`;
}
function mount(element,options) {
  opts=options;
  if(root===element){again();return;}
  root=element;
  stake=defaultStake();
  root.innerHTML=`${connection()}<div class="draft-loaded" hidden>
    <div class="heading"><div><h1>Odds board</h1>
    <p class="muted draft-description"></p></div>${button('refresh','Refresh','rotate-ccw')}</div>
    <div class="draft-filters" role="group" aria-label="Sports"></div>
    <div class="draft-guide"><strong>Favorite</strong> = highest market estimate. Profit shows what one pick earns if it wins at your stake. <details><summary>How +/− works</summary><p>Positive odds show the profit on a $100 stake. Negative odds show the stake needed to earn $100 in profit. Each book can have a different favorite. On a three-way market even the favorite can be below 50%.</p></details></div>
    <div class="draft-error note alert" role="status" hidden></div>
    <div class="draft-layout"><div class="draft-main">
      <div class="between wrap draft-controls"><label class="draft-search">${icon('search')}<input type="search" placeholder="Fighter, team, league or book" aria-label="Find events" maxlength="120"></label>
      <small class="draft-count" aria-live="polite"></small></div>
      <div class="draft-ufc"></div>
      <h3 class="other-events" hidden></h3>
      <div class="draft-grid"></div>
      ${button('more','Show more events','chevron-down','secondary draft-load','hidden')}
      ${button('jump','View ticket','','primary draft-jump','hidden')}
    </div><aside class="draft-aside panel">
      <div class="section"><div class="between"><h2>Your ticket <small class="draft-size"></small></h2>
      ${button('clear','Clear','','iconbtn')}</div>
      <label class="draft-stake">Stake<span class="control"><span>$</span>
      <input id="draft-stake" type="number" required min="${MoonStake.min}" max="1000000" step=".01" aria-describedby="draft-split"></span></label>
      <small id="draft-split" aria-live="polite"></small>
      <label class="check draft-day"><input type="checkbox" id="draftSameDay">Same day only</label>
      <small class="draft-date" aria-live="polite" hidden></small></div>
      <div class="draft-overview" aria-live="polite"></div><div class="draft-content section"></div>
    </aside>${button('top','Back to games','','secondary draft-back')} </div></div>`;
  root.addEventListener('click',action);
  by('#draftSameDay').addEventListener('change',ev=>{
    opts.setSameDay?.(ev.target.checked);
    restrictDays();renderTicket();
  });
  by('#draft-stake').addEventListener('input',ev=>{stake=ev.target.value;renderTicket();updateProfit();});
  by('.draft-search input').addEventListener('input',ev=>{query=ev.target.value;limit=36;renderCards();});
  by('.draft-filters').addEventListener('change',ev=>{categoryName=ev.target.value;limit=36;again();});
  root.addEventListener('toggle',ev=>{
    const el=ev.target;
    if(!el.isConnected||!el.matches('details[data-comparison]'))return;
    const key=items[+el.dataset.comparison].fingerprint;
    if(el.open){openCards.add(key);priceTable(el);}
    else openCards.delete(key);
  },true);
  if(pending){const data=pending;pending=null;set(data.legs,data.amount);}else again();
}
globalThis.MoonDraft=Object.freeze({mount,refresh:again,clear:reset,set,openCard});
})();
