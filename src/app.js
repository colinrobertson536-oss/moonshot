(() => {
'use strict';
const $=id=>document.getElementById(id);
const html=(id,value)=>$(id).innerHTML=value;
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=name=>`<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const btn=(action,text,ico='',cls='secondary',idx='')=>`<button type="button" class="${cls}" data-action="${action}" data-idx="${idx}">${ico?icon(ico):''}${text}</button>`;
const number=n=>Math.abs(n)>=1e10?n.toExponential(2):n.toLocaleString('en-US',{maximumFractionDigits:0});
const money=(n,d=2)=>Math.abs(n)>=1e10?'$'+number(n):n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:d,minimumFractionDigits:d});
const percent=MoonPricing.percent;
const odds=n=>decimal?n.toFixed(2):n>=2?'+'+number((n-1)*100):'−'+number(100/(n-1));
const moment=s=>new Date(s).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const dateLabel=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric'});
const ticketDate=t=>dateLabel.format(new Date(lookup.get(t.legs[0].id).start));
let previousType=null,midnightTimer;
const metric=(label,value,cls='')=>`<div><small>${label}</small><b class="${cls}">${value}</b></div>`;
const sign=n=>n<0?'negative':n>0?'positive':'';
const unique=data=>Array.from(new Set(data));
const modes={payout:'Highest payout',chance:'Best chance',value:'Best value',near:'Near $15K'};
const pages={tonight:['Tonight','trophy'],degen:['Max payout','orbit'],tail:['Whales','radio'],board:['Builder','ticket'],weekend:['Weekend','orbit'],optimizer:['Optimizer','orbit'],picks:['Picks & hedges','trophy'],
  paper:['Free Money <span class="paper-flag">Paper</span>','chart-no-axes-column-increasing'],
  slip:['Slip reader','scan-line'],strategies:['Strategies','chart-no-axes-column-increasing'],tracker:['Results','notebook-text']};
const priority={basketball_ncaab:'College basketball',mma_mixed_martial_arts:'UFC / MMA',americanfootball_nfl:'NFL',americanfootball_ncaaf:'College football',basketball_wncaab:'College basketball (W)'};
const priorityIndex=k=>Object.hasOwn(priority,k)?Object.keys(priority).indexOf(k):99;
const favoriteKeys=['basketball_ncaab','mma_mixed_martial_arts','americanfootball_nfl','americanfootball_ncaaf'];
let hosted=null,managed=null,roomBusy=false,remember=true,restoring=true,replayNumber=0,startTimer;
const currentGames=()=>events.filter(e=>kind!=='Live'||Date.parse(e.start)>Date.now());
const description=()=>kind==='None'?'No odds loaded':sourceName()+' · '+(kind==='Import'?'Saved snapshot':'As of '+updated);
const key='moonshot.paper.v1';
let records=[],savedText=null,storageReadable=false,importBoard=null;
try {
  savedText=localStorage.getItem(key);
  const list=JSON.parse(savedText);
  if(Array.isArray(list)){
    // Old versions tagged locally generated tickets with these exact sources.
    records=list.filter(r=>!['Demo data','Room demo','Demo'].includes(r?.source)).map(MoonResults.prepare).map(MoonTicketLegs.align);
    if(records.length!==list.length||records.some((r,i)=>r.legs!==list[i]?.legs&&Array.isArray(list[i]?.legs))){
      const cleaned=JSON.stringify(records);
      localStorage.setItem(key,cleaned);savedText=cleaned;
    }
  }
  storageReadable=savedText===null||Array.isArray(list);
} catch {}
let page='tonight',mode='payout',selected=0,events=[],kind='None',updated='',warnings=[];
let books=[],slate={events:[],requiredGroups:[]},lines,settings,decimal=false,lookup,worker,pending=0;
let mmaCoverage=null;
// Preferences are for the next load. Only a successful odds fetch can change
// the leagues and region attached to the current board or a hosted room.
let prefs=MoonPreferences.read(),opening=null,stored=true,catalogReady=false,mayAutoLoad=false;
let sessionKey='',catalog=[],chosen=[],region='us',toastTimer,snapshotAt=0;
let searchTimer,visibleCount=20,autoTimer,autoLeft=0,refreshing=false,roomMessage='',received=false;
const active=()=>slate.events;
const allBooks=()=>unique(events.flatMap(e=>Object.keys(e.odds))).sort();
const selectedTicket=()=>lines?.[mode]?.[selected];
const sourceName=()=>hosted?'Hosted odds':received?'Room odds':kind==='Import'?'Imported odds':kind==='Live'?(free?(apiBoard?.events.length?'ESPN + Odds API · '+books.length+' books':'Free odds · ESPN'):'Live odds'):'Odds source';
// Free odds come from ESPN's public scoreboards: no key and no credits. It is
// the default source; a saved key is only used when this is switched off.
const sourceKey='moonshot.source';
let free=false,freeNext=false,freeTimer;
// Free ESPN lines plus the books your Odds API key returns, side by side.
let espnEvents=[],apiBoard=null,apiBusy=false;
const freeDefault=()=>{try{return localStorage.getItem(sourceKey)!=='key';}catch{return true;}};
const setFreeDefault=on=>{try{localStorage.setItem(sourceKey,on?'free':'key');}catch{}};
const detail=t=>t.legs.map(leg=>({e:lookup.get(leg.id),i:leg.index}));
const trackedLegs=t=>detail(t).map(({e,i})=>MoonTicketLegs.fromEvent(e,i));
const bookTag=name=>{
  const palette=['#91b9ff','#e6b0ff','#7de2cf','#ffca83','#eaa4bc'];
  const tone=palette[allBooks().indexOf(name)%palette.length]||palette[0];
  return `<span class="book"><span aria-hidden="true" style="--badge:${tone}" class="emblem">${esc(name[0].toUpperCase())}</span>${esc(name)}</span>`;
};
function notify(text,duration=3000){
  $('toast').textContent=text;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,duration);
}
function show(title,body){
  html('contents',`<div class="between"><h2 id="dialogtitle">${title}</h2><button class="iconbtn" data-action="close" aria-label="Close">${icon('x')}</button></div>${body}<div id="error" class="alert" role="alert"></div>`);
  if(!$('modal').open)$('modal').showModal();
}
const close=()=>$('modal').close();
const report=err=>{if($('modal').open)$('error').textContent=err.message;else notify(err.message);};
function summary(){
  const count=active().filter(e=>kind!=='Live'||Date.parse(e.start)>Date.now()).length;
  const hasGames=currentGames().length>0;
  $('summary').textContent=hasGames?`${count} events  ·  ${unique(active().map(e=>e.group)).length} leagues  ·  ${books.length} sportsbooks  ·  ${kind==='Import'?'Imported snapshot':'As of '+updated}`:'Choose your stake and chance, then load odds to compare tickets.';
  $('filters').hidden=!hasGames;
  $('optimize').disabled=!hasGames;
  const filtered=books.length<allBooks().length;
  $('updatePrices').hidden=kind!=='Live'||received||!!hosted||!!rooms.status();
  html('filters',icon('sliders-horizontal')+(filtered?'Books filtered':'Books & odds'));
  html('source',`<span class="dot ${kind==='Live'?'live':''}"></span>${sourceName()} ${icon('chevron-down')}`);
  const notices=warnings.slice();
  if(kind==='Live'&&events.some(e=>Date.parse(e.start)<=Date.now())) notices.push('Some events have started. Update the lines before comparing.');
  html('alerts',notices.map(w=>`<p class="note alert">${esc(w)}</p>`).join(''));
}
function nav(to){
  page=to;
  // Three tabs: tonight's tickets, multi-sport max payouts and tracked results. The other
  // screens stay in the build and still open from links, hashes and launch flags.
  const entry=([id,[label,symbol]])=>`<button data-action="page" data-idx="${id}" ${page===id?'aria-current="page"':''}>${icon(symbol)}${label}</button>`;
  html('nav',['tonight','degen','tail','tracker'].map(id=>entry([id,pages[id]])).join(''));
  Object.keys(pages).forEach(id=>$(id).hidden=id!==page);
  refreshPanels();
  if(page==='tracker'){tracker();void paper.check();}
  if(page!=='paper')paperView.pause();
  summary();window.scrollTo(0,0);
}
function load(data,source,alerts=[],coverage=null){
  stopOpening();
  free=freeNext;freeNext=false;
  mmaCoverage=coverage;
  events=data;kind=source;warnings=alerts;snapshotAt=Date.now();updated=moment(snapshotAt);
  lookup=new Map(events.map(e=>[e.id,e]));books=allBooks();
  MoonDraft.clear();
  scheduleStart();close();run();nav(page==='optimizer'&&events.length?'optimizer':['board','degen','tail','tracker'].includes(page)?page:'tonight');
  if(source==='Live'){strategyMarkets.live(events,snapshotAt);daily.refresh();}
}
function task(payload,options,replay=false){
  const url=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'}));
  const child=new Worker(url);URL.revokeObjectURL(url);
  const promise=new Promise((resolve,reject)=>{
    child.onmessage=({data})=>{child.terminate();data.error?reject(new Error(data.error)):resolve(data.result);};
    child.onerror=()=>{child.terminate();reject(new Error('Calculation unavailable. Open the desktop app or reload to try again.'));};
    child.postMessage({payload,settings:options,replay});
  });
  return {child,promise};
}
function syncChance(){
  const aim=mode==='near',stake=+$('stake').value;
  $('stakeSplit').textContent=MoonStake.valid(stake)?'Three-way split · '+MoonStake.split(stake):'Minimum $30 per ticket · $10 each';
  $('goalHint').hidden=!aim;
  $('nearSwitch').setAttribute('aria-pressed',String(aim));
  if(!aim)$('longShot').checked=false;
  const extreme=aim&&$('longShot').checked;
  $('hitFloor').disabled=extreme;
  const pct=extreme?0.1:+$('hitFloor').value;
  if(aim){
    $('goalMath').textContent=stake>0&&stake<15000?
      money(stake)+' to $15,000 needs '+Number((15000/stake).toPrecision(5)).toLocaleString('en-US',{maximumFractionDigits:4})+'× total odds. Break-even is '+percent(stake/15000)+'. The closest match can still fall far short.':
      'Closest ranks by distance from $15,000, including the stake. Your chance filter still applies.';
  }
  $('floorReadout').textContent=pct+'% or higher';
  $('hitFloor').setAttribute('aria-valuetext',pct+' percent or higher');
  $('hitFloor').style.setProperty('--point',Math.max(0,pct-1)*100/98+'%');
  for(const b of $('floorPresets').children)b.setAttribute('aria-pressed',String(+b.dataset.idx===pct));
  const mixed=slate.requiredGroups.length>1;
  for(const opt of $('legs').options)opt.disabled=mixed&&+opt.value<slate.requiredGroups.length;
  const type=$('ticketType');
  if(mixed||$('sameDay').checked){
    if(previousType===null)previousType=type.value;
    type.value='parlays';
    if(slate.requiredGroups.length<=12 && +$('legs').value<slate.requiredGroups.length)$('legs').value=slate.requiredGroups.length;
  }else if(previousType!==null){
    type.value=previousType;previousType=null;
  }
  type.disabled=mixed||$('sameDay').checked;
  const single=type.value==='singles';
  $('legs').disabled=single;
  $('legs').closest('label').hidden=single;
  $('params').classList.toggle('singles-only',single);
  const loss=100-pct;
  $('floorNote').textContent=`At the cutoff, the estimated chance of losing is ${loss}%. A higher cutoff usually means smaller payouts.`;
}
function readSettings(limit=100){
  return {stake:+$('stake').value,minChance:mode==='near'&&$('longShot').checked ? .001 : +$('hitFloor').value/100,
    requiredGroups:slate.requiredGroups,nearGoal:mode==='near'?15000:null,sameDay:$('sameDay').checked,
    minLegs:$('ticketType').value==='parlays'?2:1,maxLegs:$('ticketType').value==='singles'?1:+$('legs').value,
    books:books.slice(),limit};
}
async function run(limit=100){
  const fights=fightBoard();
  clearTimeout(searchTimer);slate=mix.read(currentGames(),kind,fights?.rows);syncChance();
  clearTimeout(midnightTimer);
  if($('period').value==='today'){
    const next=new Date();next.setHours(24,0,0,0);
    midnightTimer=setTimeout(()=>run(),Math.max(50,next.getTime()-Date.now()+20));
  }
  $('viewCard').hidden=!fights;
  if(fights){
    $('viewCard').textContent='View UFC Dallas · '+fights.priced+'/'+fights.rows.length+' priced';
    if($('verifiedCard').checked&&!fights.priced)$('mixNote').textContent=fights.note;
  }
  worker?.terminate();const seq=++pending;
  const expanding=limit>100;
  const oldTop=expanding?$('ranks').scrollTop:0;
  if(!expanding){visibleCount=20;selected=0;}
  lines=null;
  if(!$('params').checkValidity()||!MoonStake.valid(+$('stake').value)){
    $('layout').hidden=true;
    html('prompt','<p class="note">Enter a stake between $30 and $1,000,000 in cents.</p>');
    return;
  }
  settings=readSettings(limit);
  $('layout').hidden=true; $('prompt').innerHTML='<p class="note">Comparing tickets…</p>';
  summary();
  if(!currentGames().length){
    html('ticket','');html('ranks','');html('modes','');
    html('prompt',`<div class="panel empty" style="margin-top:20px">${icon('orbit')}<h2>Waiting for odds</h2><p class="muted">Connect a provider, join your group or import a board to see ranked tickets.</p><div class="inline">${btn('data','Load odds','radio','primary')}${btn('room','Group room','orbit')}</div></div>`);
    return;
  }
  if(slate.issue||!active().length){
    const reason=slate.issue||($('period').value==='today'?'No more events today for these sports.':'No events match these dates and sports.');
    if(fights&&!fights.priced&&$('verifiedCard').checked&&slate.missing.includes('mma')){
      html('prompt',`<div class="panel empty" style="margin-top:20px">${icon('list-filter')}<h2>${esc(reason)}</h2><p class="muted">${esc(fights.note)} Only fights with eligible odds can be combined with other picks.</p><div class="inline">${btn('showCard','View all '+fights.rows.length+' fights','ticket','primary')}${btn('clearMix','Clear sport and date filters')}</div></div>`);
      return;
    }
    html('prompt','<div class="panel empty" style="margin-top:20px">'+icon('list-filter')+'<h2>'+esc(reason)+'</h2><p class="muted">Check the selected dates and loaded leagues. Refresh when books publish new lines.</p><div class="inline">'+btn('clearMix','Clear sport and date filters')+btn('data',hosted||rooms.status()?'Room details':'Odds source','radio','primary')+'</div></div>');
    return;
  }
  if(settings.stake>=20000){
    html('prompt','<p class="note alert">The $20,000 return cap includes the stake. No winning ticket at that stake can fit under the cap.</p>');return;
  }
  if(!MoonMix.commonBook(active(),settings.requiredGroups,settings.books)){
    html('prompt',`<div class="panel empty" style="margin-top:20px">${icon('list-filter')}<h2>No single book covers all selected sports</h2><p class="muted">The prices you loaded are split across books. Check your book filters, widen the dates or refresh later.</p>${btn('filters','Choose sportsbooks')}</div>`);
    return;
  }
  if(settings.sameDay&&!MoonMix.sameDayBook(active(),settings.requiredGroups,settings.books)){
    html('prompt',`<div class="panel empty" style="margin-top:20px">${icon('list-filter')}<h2>No same-day parlays available</h2><p class="muted">A single book needs at least two events on one local date, including every required sport. Check the dates or sportsbooks.</p><div class="inline">${btn('allowDates','Allow different dates')}${btn('filters','Choose sportsbooks')}</div></div>`);
    return;
  }
  try {
    const job=task(active(),settings);
    worker=job.child;
    const response=await job.promise;
    if(seq!==pending)return;
    lines=response;render();$('ranks').scrollTop=oldTop;
  }catch(err){if(seq===pending)$('prompt').textContent=err.message;}
}
function render(){
  const rows=lines[mode];
  $('layout').hidden=!rows.length;
  if(!rows.length){
    const type=settings.sameDay?'same-day parlays':settings.minLegs===2?'parlays':settings.maxLegs===1?'singles':'tickets';
    const note=settings.sameDay?'No same-day ticket met your current filters. Try another date or check the chance cutoff.':settings.requiredGroups.length>1?'Every selected sport must have a pick at the same sportsbook. The chance cutoff and $20,000 return cap still apply.':settings.minLegs===2?'Each parlay needs at least two events at a single book. You can include singles or adjust the chance control.':'Try a different chance or choose more leagues and books.';
    html('prompt',`<div class="panel empty" style="margin-top:20px">${icon('list-filter')}<h2>No ${type} found at ${percent(settings.minChance)} or higher</h2><p class="muted">${note}${lines.stats.approximate?' This search covered a subset of possible tickets.':''}</p><div class="inline">${settings.sameDay?btn('allowDates','Allow different dates'):settings.requiredGroups.length>1?btn('clearMix','Clear sport and date filters'):settings.minLegs===2?btn('includeSingles','Include singles','plus'):''}${btn('filters','Edit filters')}</div></div>`);
    return;
  }
  $('prompt').textContent='';
  html('modes',Object.entries(modes).map(([k,v])=>`<button data-action="mode" aria-pressed="${k===mode}" data-idx="${k}">${v}</button>`).join(''));
  const approx=lines.stats.approximate;
  const count=Math.min(visibleCount,rows.length);
  const more=count<rows.length||lines.stats.truncated&&settings.limit<1000&&rows.length>=settings.limit;
  const showing=lines.stats.truncated?'Showing '+count+' ranked tickets':'Showing '+count+' of '+rows.length;
  const qualifier=approx?'Large board · approximate ranking':lines.stats.truncated?'Top results':'Ranked by '+modes[mode].toLowerCase();
  $('rankSummary').textContent=`${showing} · ${percent(settings.minChance)}+ estimated · ${qualifier}`;
  if(settings.sameDay)$('rankSummary').textContent+=' · Same day only';
  const rankBook=t=>settings.sameDay?`<span class="rank-book">${bookTag(t.book)}<small>${ticketDate(t)}</small></span>`:bookTag(t.book);
  const metricName=mode==='value'?'Avg. net':'Est. chance';
  const explain=approx?'Some qualifying tickets may be missing':'Sorted for these prices';
  const noValue=lines.value[0].ev<=0?' No positive expected value found.':'';
  if(noValue)$('rankSummary').textContent+='.'+noValue;
  html('ranks',`<div class="rank labels"><span>#</span><span>Sportsbook</span><span>Legs</span><span>Return</span><span>${metricName}</span><span></span></div>`+
    rows.slice(0,count).map((r,i)=>`<button class="rank" data-action="select" data-idx="${i}" aria-pressed="${i===selected}"><span>${String(i+1).padStart(2,'0')}</span>${rankBook(r)}<span>${r.legs.length}</span><span class="gross">${money(r.gross)}</span><span>${mode==='value'?money(r.ev):percent(r.probability)}</span>${icon('chevron-right')}</button>`).join('')+
    (more?btn('moreTickets','Show more tickets','plus','secondary more-results'):'')+
    `<div class="hint">${number(lines.stats.evaluated)} comparisons · ${explain}.${lines.stats.truncated&&settings.limit===1000?' Up to 1,000 tickets per ranking. Narrow your filters for a smaller search.':''}</div>`);
  const t=selectedTicket(),stake=settings.stake;
  const distance=Math.round(t.gross*100)-1500000;
  const gap=mode!=='near'?'':'<div class="goalDistance">'+(distance===0?'At the $15,000 goal':money(Math.abs(distance)/100)+(distance<0?' below $15,000':' above $15,000'))+'</div>';
  const picks=detail(t).map(({e,i})=>`<div class="leg"><span class="tag">${esc(e.league)}</span><div class="body"><strong>${esc(e.outcomes[i])}</strong>${sideTag(e,i)}<small>${esc(e.title)} · ${moment(e.start)}</small></div><span class="price">${odds(e.odds[t.book][i])}</span></div>`).join('');
  const quotes=Object.entries(t.returns).sort((a,b)=>b[1]-a[1]).map(([name,value])=>`<div class="quote ${name===t.book?'top':''}">${bookTag(name)}<b>${money(value)}</b></div>`).join('');
  html('ticket',`<div class="hero"><div class="eyebrow">Estimated return · ${(t.gross/stake).toFixed(2)}× stake</div><div class="total">${money(t.gross)}</div>${gap}<div class="row">${money(t.gross-stake)} profit if it wins · ${money(stake)} at risk · ${odds(t.gross/stake)}</div></div>
    <div class="stats">${metric('Est. chance',percent(t.probability))}${metric('Break-even',percent(stake/t.gross))}${metric('Avg. net',money(t.ev),sign(t.ev))}</div>
    <div class="section"><div class="between spacer"><h3>${t.legs.length===1?'Single':t.legs.length+'-leg parlay'}</h3><div class="row">${btn('copy','Copy','copy','iconbtn')}${btn('save','Track ticket','bookmark','primary')}</div></div>${settings.sameDay?'<p class="ticket-day">'+ticketDate(t)+' · Local time</p>':''}${picks}${btn('editTicket','Edit in builder','ticket','secondary ticket-edit')}</div>
    <div class="section"><h3>Same picks across books</h3><div class="quotes">${quotes}</div>
    <div class="hint">Group stake · `+MoonStake.split(stake)+`<br>Estimated return if won · `+MoonStake.split(t.gross)+`<br>Includes the stake. Prices and eligibility can change.</div></div>`);
}
function filters(){
  const group=(title,name,values,current)=>`<div class="between"><h3>${title}</h3>${btn('toggle','All / none','','iconbtn',name)}</div><div class="options">${values.map((v,i)=>`<label class="check"><input type="checkbox" name="${name}" value="${i}" ${current.includes(v)?'checked':''}>${esc(v)}</label>`).join('')}</div>`;
  show('Books & odds',group('Sportsbooks','books',allBooks(),books)+
    `<label>Odds display<select id="format"><option value="us">American (+150)</option><option value="decimal" ${decimal?'selected':''}>Decimal (2.50)</option></select></label><p>All available books inform the probability estimate. Only selected books qualify for the ranking.</p>${btn('apply','Apply filters','check','primary')}`);
}
const checks=name=>Array.from(document.querySelectorAll('input[name="'+name+'"]:checked'),el=>el.value);
function apply(){
  const bb=checks('books').map(i=>allBooks()[i]);
  if(!bb.length)throw new Error('Select at least one book.');
  books=bb;decimal=$('format').value==='decimal';
  close();run();refreshPanels();
}
function openDraft(legs,stake){
  try{MoonDraft.set(legs,stake);nav('board');}catch{refreshPanels();notify('A pick is no longer available. Check the latest board.');}
}
function openCompare(stake,gross){
  nav('picks');MoonPicks.compare(stake,gross);
}
function scheduleStart(){
  clearTimeout(startTimer);
  if(kind!=='Live')return;
  const next=Math.min(...currentGames().map(e=>Date.parse(e.start)));
  if(!Number.isFinite(next))return;
  startTimer=setTimeout(()=>{
    scheduleStart();refreshPanels();run();
  },Math.min(2147483000,Math.max(50,next-Date.now()+20)));
}
// The announced lineup is a separate view. These rows never enter the
// optimizer, ticket builder's event list, shared prices or saved tickets.
function fightBoard(){
  if(!MoonSchedule.cardAvailable())return null;
  const rows=MoonSchedule.coverage(events,books,mmaCoverage);
  const priced=rows.filter(r=>r.state==='priced').length;
  const filtered=rows.some(r=>r.state==='filtered');
  const shared=!!hosted||received;
  const requested=!!mmaCoverage||events.some(e=>MoonSchedule.group(e)==='mma');
  const board=shared?'this shared board':kind==='Import'?'this import':'the selected feed';
  let note;
  if(filtered)note='Your sportsbook filters hide some fight prices. Check Books & odds.';
  else if(priced)note='Only priced fights can be added to a ticket. Refresh as more books post lines.';
  else if(mmaCoverage?.failed)note='The MMA request failed. Refresh to check for fight prices.';
  else if(rows.some(r=>r.state!=='absent'))note='No eligible two-way prices for this card. Check the status beside each bout.';
  else if(!shared&&kind!=='Import'&&!requested)note='Load UFC / MMA in Odds source to check for prices on this card.';
  else if(mmaCoverage)note='The '+(MoonPreferences.areas[region]||'selected')+' feed returned no matching fights for this card. Try refreshing later.';
  else note='No prices for this card in '+board+'.';
  return {rows,priced,note,filtered,autoDisplay:!!mmaCoverage&&!events.length,
    canLoad:!shared&&!rooms.status()&&kind!=='Import'&&!requested};
}
const panelOptions={
  getFightBoard:fightBoard,
  sameDay:()=>$('sameDay').checked,setSameDay:checked=>{$('sameDay').checked=checked;run();},
  getEvents:currentGames,getBooks:()=>books,getStake:()=>settings?.stake||30,getSource:description,
  onDraft:openDraft,onCompare:openCompare,getDecimal:()=>decimal,
  onTrack:t=>save(t),onCopy:t=>copy(t),onRefresh:refreshBoard
};
function refreshPanels(){
  if(page==='tonight')tonightView.render();
  if(page==='degen')degenView.render();
  if(page==='tail')tailView?.render();
  if(page==='strategies')daily.refresh();
  if(page==='weekend')weekendView.render();
  if(page==='paper')paperView.render();
  if(page==='board')MoonDraft.refresh();
  if(page==='picks')MoonPicks.refresh();
  if(page==='slip')MoonSlip.mount($('slip'),{...panelOptions,stake:panelOptions.getStake()});
}
async function loadFree(quiet=false,withBooks=false){
  if(hosted||received||rooms.status()||roomBusy)return notify('Leave the room to use free odds.');
  if(opening)return;
  const controller=opening=new AbortController();
  if(!quiet)openingMessage('Loading free odds from ESPN… no key or credits used');
  try{
    const result=await MoonFreeOdds.load({signal:controller.signal});
    if(opening!==controller)return;
    opening=null;
    if(!result.events.length)throw new Error(result.warnings[0]||'ESPN has no upcoming lines right now.');
    const notices=result.warnings.slice();
    espnEvents=result.events;
    freeNext=true;
    const board=MoonBothOdds.combine(espnEvents,apiBoard?.events);
    if(kind==='Live'&&free)sync(board,'Live',Date.now(),notices,true);
    else load(board,'Live',notices);
    close();
    if(!quiet)notify(result.events.length+' games loaded free from ESPN · '+result.book+' lines');
    clearInterval(freeTimer);
    // Keep free lines current while the app is open. This costs nothing.
    freeTimer=setInterval(()=>{if(free&&document.visibilityState==='visible')void loadFree(true);},10*60*1000);
    if(withBooks||!apiBoard)void addBooks(withBooks);
  }catch(err){
    if(opening===controller)opening=null;
    if(!quiet)openingMessage('Could not load free odds. '+err.message,true);
  }
}
// Add every book your saved Odds API key covers, for the leagues ESPN has
// games in soon. Costs one credit per league, once per launch and on Refresh.
async function addBooks(force=false){
  if(!sessionKey||apiBusy||!free||!espnEvents.length||hosted||received||rooms.status())return;
  if(apiBoard&&!force)return;
  apiBusy=true;
  try{
    const keys=MoonBothOdds.leagues(espnEvents,await MoonOdds.catalog(sessionKey));
    if(!keys.length)return;
    const result=await MoonOdds.live(sessionKey,keys,(prefs.region||'us').split(','));
    if(!free)return;
    apiBoard={events:result.events,at:Date.now()};
    freeNext=true;
    sync(MoonBothOdds.combine(espnEvents,apiBoard.events),'Live',Date.now(),warnings,false);
    books=allBooks();summary();run();refreshPanels();
    notify(allBooks().length+' books loaded · ESPN + Odds API'+(result.remaining!==null?' · '+result.remaining+' credits left':''));
  }catch(err){apiBoard=apiBoard||{events:[],at:Date.now(),failed:true};notify('Other books could not load: '+err.message+' Showing ESPN only. Refresh to try again.');}
  finally{apiBusy=false;}
}
async function refreshBoard(){
  if(free&&!hosted&&!received&&!rooms.status())return loadFree(false,!!sessionKey);
  if(hosted)return fetchHosted(hosted.code);
  if(roomBusy)return;
  if(rooms.status())return rooms.status().role==='host'?refreshRoom():notify('Your host controls room updates.');
  if(kind!=='Live'||!sessionKey||!chosen.length)return data();
  if(refreshing)return;
  const current=events,requestedKey=sessionKey,requestedRegion=region,requestedLeagues=chosen;
  refreshing=true;
  try{
    const result=await MoonOdds.live(sessionKey,chosen,region.split(','));
    if(events!==current||received||hosted||rooms.status()||requestedKey!==sessionKey||requestedRegion!==region||requestedLeagues!==chosen)return;
    if(!result.events.length&&(!result.mmaCoverage||result.mmaCoverage.failed))throw new Error(result.warnings[0]||'No upcoming prices available.');
    sync(result.events,'Live',Date.now(),result.warnings,false,result.mmaCoverage);
    notify(result.remaining===null?'Prices refreshed':result.remaining+' provider credits left');
  }finally{refreshing=false;}
}
function sheet(t){
  return {source:sourceName(),created:new Date().toISOString(),legs:trackedLegs(t),stake:settings.stake,book:t.book,gross:t.gross,
    probability:t.probability,status:'Open',picks:detail(t).map(({e,i})=>`${e.league} · ${e.outcomes[i]} (${e.title}) ${odds(e.odds[t.book][i])} · ${MoonPricing.side(e,i).label}`)};
}
function write(list){
  if(!storageReadable)throw new Error('Saved tickets could not be read safely. Your existing data was left untouched.');
  if(localStorage.getItem(key)!==savedText)throw new Error('Your tracker changed in another window. Reopen Moonshot to load that history before saving.');
  try{
    const next=JSON.stringify(list);
    localStorage.setItem(key,next);
    savedText=next;records=list;
  }catch{throw new Error('Could not save the tracker. Check local storage or export existing records.');}
}
function tracked(t){
  if(!t)return sheet(selectedTicket());
  const {stake,book,gross,probability,picks}=t;
  return {source:sourceName(),created:new Date().toISOString(),legs:trackedLegs(t),stake,book,gross,probability,picks,status:'Open',
    ...(t.paperScreen?{paperScreen:true,implied:t.implied,loss:t.loss}:{})};
}
function save(t){
  const sample=tracked(t);
  saveRecord(sample);
}
function saveRecord(sample){
  if(!MoonStake.valid(sample.stake))throw new Error('New paper tickets require at least $30, split three ways.');
  const signature=r=>JSON.stringify(r.legs.map((l,i)=>l?.start?[l.sportKey,l.start,l.outcomes,l.index]:r.picks[i]));
  if(records.some(r=>r.status==='Open'&&r.book===sample.book&&r.stake===sample.stake&&r.gross===sample.gross&&signature(r)===signature(sample)))return notify('Already saved in Paper tracker');
  write([sample,...records]);notify('Saved to Paper tracker');
  void paper.check();
}
async function copy(t){
  const r=tracked(t);
  const content=[`Moonshot · ${r.source} · ${r.book}`, ...r.picks, `${money(r.stake)} stake · ${MoonStake.split(r.stake)} · ${money(r.gross)} estimated return · ${percent(r.probability)} estimated chance`,'Paper analysis only'].join('\n');
  try{await navigator.clipboard.writeText(content);notify('Ticket copied');}
  catch{show('Copy ticket','<pre>'+esc(content)+'</pre>');}
}
function download(data,file){
  const a=document.createElement('a');
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  a.href=url;a.download=file;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
let tailView=null;
const paper=MoonTracker.create({$,html,esc,btn,icon,metric,money,moment,sign,read:()=>records,
  board:()=>kind==='Live'?currentGames():[],write,notify,show,close,report,download});
const tracker=paper.render;
function weekendBoard(){
  if(kind==='Live')return {events:currentGames(),at:snapshotAt,books,imported:false};
  if(kind==='Import')return {...MoonWeekendBoard.parse(importBoard),books};
  const raw=paper.weekendBoard();
  return raw?MoonWeekendBoard.parse(raw):null;
}
const weekendView=MoonWeekendView.mount($('weekend'),{esc,money,notify,report,read:()=>records,save:saveRecord,currentBoard:weekendBoard});
const strategyMarkets=MoonStrategyMarkets.create();
const daily=MoonDaily.create({currentBoard:strategyMarkets.current});
MoonStrategiesView.mount($('strategies'),{esc,money,notify,report,daily,loadPrices:strategyMarkets.load});
const paperView=MoonPaperView.mount($('paper'),{...panelOptions,esc,btn,money,icon,odds,notify,report,records:()=>records});
function history(){
  show('Backtest',`<p>Replay the top ticket on each historical slate using pregame prices and recorded winners. This uses all sports and books in the file.${settings?.sameDay?' Same day only is active.':''}</p>
  <p>${money(settings.stake)} stake · ${percent(settings.minChance)}+ estimated chance · ${settings.maxLegs===1?'Singles':settings.minLegs+'–'+settings.maxLegs+' legs'}</p>
  <div class="stack"><label>Ranking<select id="objective">${Object.entries(modes).map(([k,v])=>`<option value="${k}" ${k===mode?'selected':''}>${v}</option>`).join('')}</select></label>
  <small>Use a JSON file with a slates array. Each slate needs pregame odds and a winners object keyed by event ID.</small>
  <label>Load results and pregame prices (.json)<input type="file" accept=".json" id="historical"></label>
  <div id="replay" aria-live="polite"></div></div>`);
}
async function replay(raw,source){
  const seq=++replayNumber,box=$('replay'),method=$('objective').value;
  box.textContent='Replaying slates…';$('error').textContent='';
  const minChance=method==='near'?settings.minChance:+$('hitFloor').value/100;
  const {promise}=task(raw,{...settings,minChance,mode:method},true);
  try{
    const r=await promise;
    if(seq!==replayNumber||box!==$('replay'))return;
    box.innerHTML=`<h3>${source} · ${modes[method]}</h3><div class="stats">${metric('Tickets',r.played)}${metric('Wins',r.wins)}${metric('Net',money(r.net),sign(r.net))}</div><p>${r.count} slates · ${r.skipped} skipped · ${money(r.staked)} total stake${r.approximate?' · Approximate ranking':''}</p>`;
  }catch(e){if(seq===replayNumber&&box===$('replay')){box.textContent='';report(e);}}
}
const leagueName=id=>priority[id]||catalog.find(row=>row.key===id)?.league||id.replaceAll('_',' ');
const leagueList=ids=>ids.map(leagueName).join(', ');
const credits=(n,code)=>n*code.split(',').length;
const creditText=n=>n+' API credit'+(n===1?'':'s');
function stopOpening(){
  mayAutoLoad=false;
  opening?.abort();
  opening=null;
  $('opening').hidden=true;
  if($('picker'))busyButtons(false);
}
function busyButtons(busy){
  for(const button of $('contents').querySelectorAll('[data-action=catalog],[data-action=live]'))button.disabled=busy;
}
function startupOptions(){
  if($('prefWarning'))$('prefWarning').hidden=stored;
  const count=prefs.leagues.length;
  if($('savedSummary'))$('savedSummary').textContent=count?(stored?'Saved on this device · ':'Selected · ')+leagueList(prefs.leagues):'Your selections will be saved on this device. Favorites include college basketball, UFC / MMA, NFL and college football.';
  if(!$('autoLoad'))return;
  const enabled=$('rememberKey').checked;
  $('autoLoad').disabled=!enabled;
  $('launchCost').textContent=!enabled?'Needs a key saved on this computer.':!prefs.autoLoad?'Manual loads only. Your league choices stay saved.':
    count?'Up to '+creditText(credits(count,prefs.region))+' per launch. Inactive leagues are skipped.':'Loads your selected leagues once per launch using your API credits.';
}
function setCatalog(rows){
  const {missing}=MoonPreferences.partition(prefs.leagues,rows);
  catalog=rows.slice().sort((a,b)=>priorityIndex(a.key)-priorityIndex(b.key));
  for(const key of missing)catalog.push({key,league:leagueName(key),inactive:true});
  catalogReady=true;
}
function changePreferences(el){
  const leagues=$('leagues')?checks('league').map(i=>catalog[i].key):prefs.leagues;
  if(leagues.length>20){
    if(el?.name==='league')el.checked=false;
    $('error').textContent='Save up to 20 leagues. Deselect one before adding another.';
    return;
  }
  saveChoices(leagues);
}
function saveChoices(leagues){
  stopOpening();
  $('error').textContent='';
  prefs={leagues,region:$('region').value,autoLoad:$('autoLoad')?.checked??prefs.autoLoad};
  stored=MoonPreferences.write(undefined,prefs);
  startupOptions();cost();
}
function preset(keys){
  saveChoices(keys);
  setCatalog(catalog.filter(l=>!l.inactive));
  leaguePicker();
}
async function rememberChanged(field){
  startupOptions();
  if(field.checked)return;
  // Opting out must take effect even if the dialog closes before the next fetch.
  stopOpening();restoring=false;remember=false;
  field.disabled=true;
  try{
    await window.moonKey.clear();
    notify('Saved key removed. The current session can still use it.');
  }catch{
    remember=true;field.checked=true;
    throw new Error('Could not remove the saved key. Turn off automatic loading or use Clear key.');
  }finally{
    field.disabled=false;
    if(field.isConnected)startupOptions();
  }
}
function openingMessage(message,retry=false){
  $('opening').hidden=false;
  html('opening','<span>'+icon('radio')+esc(message)+'</span>'+(retry?'<div class="inline">'+btn(free||freeDefault()?'loadFree':'loadSaved','Try again','rotate-ccw')+btn('data','Odds source')+'</div>':btn('stopOpening','Stop')));
}
async function loadSaved(){
  if(opening||!sessionKey||!prefs.leagues.length||kind!=='None'||hosted||received||roomBusy||rooms.status())return;
  const controller=opening=new AbortController(),current=prefs;
  const {signal}=controller;
  const stillCurrent=()=>opening===controller&&prefs===current&&kind==='None'&&!hosted&&!received&&!rooms.status()&&!roomBusy;
  openingMessage('Checking your saved leagues…');
  busyButtons(true);
  try{
    const prices=await MoonStartup.load(sessionKey,current,{signal,onCatalog(rows,active){
      setCatalog(rows);
      if($('picker')&&$('modal').open)leaguePicker();
      openingMessage('Loading fresh odds for '+leagueList(active)+'…');
    }});
    if(!prices||!stillCurrent())return;
    chosen=prices.active;region=current.region;
    const notices=prices.warnings.slice();
    if(prices.missing.length)notices.push('Currently inactive · '+leagueList(prices.missing)+'. Still saved for future launches.');
    sync(prices.events,'Live',Date.now(),notices,true,prices.mmaCoverage);
    if(prices.remaining!==null)notify(`${prices.events.length?'Live odds loaded':'No eligible prices'} · ${prices.remaining} API credits remaining`);
  }catch(err){
    if(stillCurrent())openingMessage('Could not load saved odds. '+err.message,true);
  }finally{
    if(opening===controller){opening=null;busyButtons(false);}
  }
}
function data(){
  if(rooms.status()||hosted)return room();
  const areas=MoonPreferences.areas;
  show('Odds source',`<div class="stack"><h3>Free odds</h3><div class="muted">Every major league from ESPN's public scoreboards: NFL, college football, NBA, college hoops, NHL, MLB, UFC and top soccer. No key, no credits. ESPN shows one sportsbook's line (DraftKings), so chances use that book alone.</div>
    <div class="between wrap"><label class="check"><input id="freeDefault" type="checkbox" ${freeDefault()?'checked':''}>Load free odds when Moonshot opens</label>${btn('loadFree','Load free odds','radio','primary')}</div>
    <hr><div class="between wrap"><span>Have a group code?</span>${btn('room','Join room','orbit')}</div><h3>More books with an API key</h3>
    <div class="muted">Use your key from <strong>the-odds-api.com</strong>. Only creating a hosted room sends your key to the room service.</div>
    <label>API key<input id="api" type="password" autocomplete="off" spellcheck="false" placeholder="Paste your key"></label>
    ${window.moonKey?`<label class="check"><input id="rememberKey" type="checkbox" ${remember?'checked':''}>Remember key securely on this computer</label>
    <div id="startupOptions"><label class="check"><input id="autoLoad" type="checkbox" ${prefs.autoLoad?'checked':''}>Load fresh odds when Moonshot opens</label><small id="launchCost"></small></div>`:'<small>Your leagues and region stay on this device. The browser keeps the key in memory only. Use the desktop app for automatic loading.</small>'}
    <label>Sportsbook region<select id="region">${Object.entries(areas).map(([code,name])=>`<option value="${code}" ${prefs.region===code?'selected':''}>${name}</option>`).join('')}</select></label>
    <div class="row">${btn('catalog','Load leagues','radio','secondary flex')}${btn('clear','Clear key','','iconbtn')}</div>
    <small id="prefWarning" role="alert" hidden>Could not save your choices. Check local storage before restarting.</small>
    <div id="picker"><small id="savedSummary"></small></div></div>
    <hr><h3>Saved odds</h3><p>Import an odds response or historical snapshot from The Odds API in JSON format. Imported lines can include past events.</p>
    <input type="file" id="import" accept=".json" hidden><div class="inline">${btn('import','Import JSON','upload')}</div>`);
  $('api').value=sessionKey;
  if(catalogReady)leaguePicker();
  startupOptions();busyButtons(!!opening);
}
function leaguePicker(){
  html('picker',`<div class="between wrap"><h3>Your leagues</h3>${btn('favorites','Select favorites','trophy')}</div>
  <small id="savedSummary"></small>
  <label>Choose up to 20 leagues<input type="search" placeholder="Search sports and leagues" id="query"></label>
  <div class="inline">${btn('cardLeagues','Select UFC / MMA + college basketball','ticket')}</div>
  <div class="options" id="leagues">${catalog.map((l,i)=>`<label class="check ${l.inactive?'inactive':priorityIndex(l.key)<99?'priority':''}"><input type="checkbox" name="league" value="${i}" ${prefs.leagues.includes(l.key)?'checked':''}>${l.inactive?esc(l.league)+' · Inactive':esc(priorityIndex(l.key)<99?priority[l.key]:l.sport)+' · '+esc(l.league)}</label>`).join('')}</div>
  <div class="between wrap" id="getPrices"><small id="cost"></small>${btn('live','Get odds','radio','primary')}</div>`);
  startupOptions();cost();busyButtons(!!opening);
}
function cost(){
  if(!$('cost'))return;
  const picked=checks('league').map(i=>catalog[i]);
  const n=picked.filter(l=>!l.inactive).length;
  $('cost').textContent=n+' active'+(picked.length>n?' · '+(picked.length-n)+' inactive':'')+' · Up to '+creditText(credits(n,$('region').value));
}
async function request(kind){
  if(opening)return;
  restoring=false;
  stopOpening();
  const field=$('api');const key=field.value.trim();
  const box=$('picker');
  const selectedKeys=checks('league').map(i=>catalog[i]).filter(l=>!l.inactive).map(l=>l.key);
  if(kind==='live'&&!selectedKeys.length)throw new Error('Select at least one active league. Inactive leagues stay saved.');
  const requestedRegion=$('region').value;
  $('error').textContent='';
  const controls=[...$('contents').querySelectorAll('input,select,button:not([data-action=close])')];
  controls.forEach(c=>c.disabled=true);
  const activeButton=$('contents').querySelector('[data-action="'+kind+'"]');
  const before=activeButton.innerHTML;activeButton.textContent='Loading…';
  try{
    const result=kind==='catalog'?await MoonOdds.catalog(key):await MoonOdds.live(key,selectedKeys,requestedRegion.split(','));
    if(!$('modal').open||box!==$('picker'))return;
    if(kind==='live'&&!result.events.length&&(!result.mmaCoverage||result.mmaCoverage.failed))throw new Error(result.warnings.join(' ')||'No upcoming events found.');
    if(window.moonKey){
      const persist=$('rememberKey').checked;
      try{
        if(persist)await window.moonKey.save(key);
        else if(remember&&sessionKey)await window.moonKey.clear();
        remember=persist;
      }catch{throw new Error('Secure storage is unavailable. Check your system keychain or clear the saved key and try again.');}
    }
    if(!$('modal').open||box!==$('picker'))return;
    if(key!==sessionKey)chosen=[];
    sessionKey=key;
    if(kind==='catalog'){
      setCatalog(result);
      if(!catalog.length)throw new Error('No active leagues are available.');
      leaguePicker();
    }else{
      chosen=selectedKeys;region=requestedRegion;
      load(result.events,'Live',result.warnings,result.mmaCoverage);
      if(!stored)notify('Odds loaded, but settings could not be saved on this device.');
      else if(result.remaining!==null)notify(`${result.remaining} API credits remaining`);
    }
  }finally{
    field.value='';field.value=sessionKey;
    activeButton.innerHTML=before;controls.forEach(c=>c.disabled=false);
    if(box===$('picker'))startupOptions();
  }
}
function help(){
  show('How Moonshot works',`<p>Draft one to twelve selections on different events at a single sportsbook. Refresh to reprice the ticket. Prices are pregame moneylines. Use Slip reader to check a screenshot locally, then verify every price. The optimizer keeps the highest estimated return available for each unique set of picks.</p>
    <h3>Combining sports</h3><p>Choose sports and dates in Optimizer. Keep Include every selected sport checked for a pick from each at one sportsbook. Near $15K sorts by distance from $15,000. All ranked tickets stay at or below $20,000 including your stake. You can refresh as lines change.</p>
    <h3>Reading the odds</h3><p>Favorite means the side with the highest estimated chance across the books. This can be less than 50% in a three-way market. In View prices, the shortest odds mark that book’s favorite. At +150, a $30 win earns $45 profit. At −150, it earns $20. Total return also includes the $30 stake.</p>
    <h3>Choose sports and dates</h3><p>Same day only keeps all legs on one local calendar date, even if your search spans a week. Choose Today for events before local midnight. Select the leagues to include. With two or more selected, each one must appear unless you uncheck that option. Dallas matches the January 16, 2027 UFC card by fighter pairs and Dallas date. Other sports can be on different dates. Choose Jan 16 in the date menu for the same Dallas day. A changed fight may no longer match.</p>
    <h3>Compare the rankings</h3><p>Choose a minimum estimated chance from 1% to 99%. Near $15K ranks by distance to $15,000 without changing your cutoff. Its optional 0.1% setting allows tickets with up to a 99.9% modeled loss chance. Leaving that mode restores the slider. All automated results have a $20,000 gross cap. <b>Highest payout</b> sorts qualifying tickets by total return including the stake. <b>Best chance</b> sorts by estimated win probability. <b>Best value</b> ranks by estimated average net, which can still be negative.</p>
    <h3>Read the estimates</h3><p>For each event, Moonshot converts each price to an implied probability and divides by the sum across outcomes to remove the book’s margin proportionally. It averages across available books, sometimes just one, then multiplies across legs assuming independence. Correlation, market bias and stale prices can distort these estimates.</p>
    <p>Break-even chance equals stake divided by gross return. Average net equals estimated chance times gross return minus stake. Neither measure predicts the outcome of a ticket.</p>
    <h3>Know the limits</h3><p>Large searches can miss qualifying tickets, including the highest-paying one. Moonshot flags approximate rankings. The probability cutoff still applies to every displayed ticket. Books may reject a combination, change odds or cap a payout. The model assumes every leg settles with no voids. There is no betting or account integration.</p>
    <h3>Track results</h3><p>Choose Track ticket to save the picks and prices on this device. The tracker checks supported ESPN scoreboards by league and date without using odds credits. Select Set dates on older tickets or use the result menu for manual corrections. Check the book for voids and official settlement.</p>
    <h3>Free Money · Paper simulation</h3><p>This tab shows upcoming singles with at least three complete quotes and a market estimate of 75% or more. A favorite can lose the full paper stake. Implied probability is the break-even rate at the displayed price. An estimate below that rate gives a negative average net.</p>
    <p>Live odds require a key from The Odds API on the host only. Guests join with an invite code.</p>
    <h3>Hosted rooms</h3><p>Share the private MS2 invite only with your group. Anyone with it can request updates. The service encrypts the provider key, limits each room to 100 refresh credits and closes access after seven days. Save your private ADM code to revoke and delete the room earlier.</p>
    <h3>Direct rooms</h3><p>Only the host can refresh prices. Updates share all loaded events and books, regardless of filters. PeerJS connects the group over WebRTC. The signaling service and network peers may learn IP addresses. Share codes only with people you trust. Leaving ends the session on this device.</p>
    <details><summary>Open source notices</summary>${$('licenses').innerHTML}</details>`);
}
const rooms=MoonRooms.create({
  onChange: roomStatus,
  onSnapshot(board){
    const first=!received;
    received=true;
    sync(board.events,board.kind,board.updatedAt,[],first);
    if(first){
      close();nav('board');
      notify('Joined the shared odds board');
    }
  },
  onStop(reason,role){
    stopAuto();
    refreshing=false;
    roomMessage=reason;
    if(role==='guest'&&received){
      received=false;
      load([],'None');
      roomMessage=reason||'You left the room.';
    }
    if(roomMessage)notify(roomMessage);
  }
});
function sync(next,source,when,notices,reset=false,coverage=null){
  stopOpening();
  free=freeNext;freeNext=false;
  mmaCoverage=coverage;
  const keepAllBooks=reset||books.length===allBooks().length;
  events=next; kind=source;snapshotAt=when;updated=moment(when);warnings=notices;
  lookup=new Map(events.map(e=>[e.id,e]));
  books=keepAllBooks?allBooks():allBooks().filter(v=>books.includes(v));
  if($('modal').open&&$('format'))close();
  if(reset)MoonDraft.clear();
  if(kind==='Live')strategyMarkets.live(events,snapshotAt);
  scheduleStart();summary();run();refreshPanels();
  if(kind==='Live'&&page!=='strategies')daily.refresh();
}
function stopAuto(){
  clearTimeout(autoTimer);
  autoTimer=null;autoLeft=0;
}
function nextAuto(){
  clearTimeout(autoTimer);
  if(autoLeft>0)autoTimer=setTimeout(()=>refreshRoom(true),300000);
}
function toggleAuto(){
  if(autoLeft)stopAuto();
  else if(rooms.status()?.role==='host'&&kind==='Live'){
    autoLeft=6;nextAuto();
  }
  roomStatus();
}
async function refreshRoom(automatic=false){
  if(refreshing||!rooms.status()?.connected||rooms.status().role!=='host')return;
  const id=rooms.status().code;
  if(automatic){
    if(!autoLeft)return;
    autoLeft--;
  }
  refreshing=true;roomMessage='';roomStatus();
  try {
    const fresh=await MoonOdds.live(sessionKey,chosen,region.split(','));
    if(id!==rooms.status()?.code)return;
    if(!fresh.events.length||fresh.warnings.length)throw new Error(fresh.warnings[0]||'No fresh prices available.');
    const now=Date.now();
    await rooms.update(fresh.events,kind,now);
    if(id!==rooms.status()?.code)return;
    sync(fresh.events,kind,now,[],false,fresh.mmaCoverage);
    roomMessage='Board refreshed.'+(fresh.remaining!=null?' '+fresh.remaining+' credits left.':'');
    if(autoLeft)nextAuto();
  }catch(e){
    if(id!==rooms.status()?.code)return;
    stopAuto();roomMessage='Refresh failed. Previous lines remain. '+e.message;
  }finally{
    if(id===rooms.status()?.code){refreshing=false;roomStatus();}
  }
}
function cloudDetails(info){
  const kind=info.remaining+' of 100 refresh credits left';
  return `${kind} · Expires ${moment(info.expires)}`;
}
function cloudBanner(){
  html('room',icon('orbit')+'Hosted room');$('room').classList.add('connected');
  $('roomBanner').hidden=false;
  const wait=hosted.next>Date.now()?'Shared cache until '+moment(hosted.next)+'. ':'';
  const price=hosted.cost?'Up to '+hosted.cost+' credits per fresh board. ':'';
  html('roomBanner',`<div class="flex"><strong>${esc(cloudDetails(hosted))}</strong><small>As of ${updated}. ${esc(wait)}${esc(price)}${esc(roomMessage)}</small></div>
    <div class="inline">${roomBusy?'<button disabled>Updating…</button>':btn('cloudRefresh','Refresh','rotate-ccw')}${btn('room','Details')}</div>`);
}
async function fetchHosted(code){
  if(roomBusy)return;
  const previous=hosted;
  roomBusy=true;roomMessage='';
  if(hosted)cloudBanner();
  const input=$('invite');
  try{
    const data=await MoonHosted.read(code);
    if(rooms.status()||hosted!==previous||(!previous&&(!$('modal').open||input!==$('invite'))))return;
    hosted=data;
    sync(data.events,data.kind,data.updatedAt,data.warnings,!previous);
    if(!previous){close();nav('board');}
    notify(previous?.updatedAt===data.updatedAt?'Still within the shared five-minute cache':'Received hosted pregame odds');
  }catch(err){
    if(previous&&hosted===previous)roomMessage='Refresh failed. Prior prices remain. '+err.message;
    throw err;
  }finally{roomBusy=false;if(hosted)cloudBanner();}
}
function showInvite(){
  const data=managed;
  show('Your hosted room',`<div class="stack"><p>${esc(cloudDetails(data))}. You can close Moonshot. Anyone with this code can open the room until it expires.</p>
    <label>Share this invite privately<input readonly spellcheck="false" id="roomCode" value="${esc(data.code)}"></label>${btn('inviteCopy','Copy invite code','copy','primary')}
    <label>Private management code · keep this to yourself<input readonly spellcheck="false" id="adminCode" value="${esc(data.admin)}"></label>
    <small>Save both codes before closing the app. They only appear on this device until you exit. Use both to revoke access and delete the hosted key. Clearing a local key does not close a room.</small>
    ${btn('adminCopy','Copy management code','copy')}
    <div class="between">${btn('room','Room menu')}${btn('openInvite','Open room','orbit')}</div></div>`);
}
async function createHosted(){
  if(roomBusy||hosted||rooms.status())return;
  if(!sessionKey||kind!=='Live'||!chosen.length||chosen.length>8)throw new Error('Load 1 to 8 leagues first.');
  roomBusy=true;
  show('Creating hosted room','<p>Keep this window open until your private codes appear.</p>');
  $('modal').querySelector('[data-action="close"]').disabled=true;
  try{
    managed=await MoonHosted.create(sessionKey,chosen,region.split(','));
    showInvite();
  }finally{
    roomBusy=false;
    const button=$('modal').querySelector('[data-action="close"]');
    if(button)button.disabled=false;
  }
}
function leaveHosted(){
  hosted=null;received=false;roomMessage='';close();roomStatus();load([],'None');
}
function revokeDialog(){
  show('Close a hosted room',`<div class="stack"><p>Revoke access for everyone and remove the hosted credential and board. This cannot be undone.</p>
    <label>Private invite<input id="revokeCode" autocomplete="off" spellcheck="false" value="${esc(hosted?.code||managed?.code||'')}" placeholder="MS2-…"></label>
    <label>Private management code<input id="revokeAdmin" type="password" autocomplete="off" value="${esc((!hosted||managed?.code===hosted.code)?managed?.admin||'':'')}" placeholder="ADM-…"></label>
    <div class="between">${btn('room','Cancel')}${btn('revoke','Revoke room','x','primary')}</div></div>`);
}
function roomStatus(){
  if(hosted)return cloudBanner();
  const s=rooms.status(),isHost=s?.role==='host';
  const label=s?(s.connected?(isHost?'Hosting · '+s.count:'Joined room'):'Connecting…'):'Group room';
  html('room',icon('orbit')+label);
  $('room').classList.toggle('connected',!!s?.connected);
  $('roomBanner').hidden=!s&&!roomMessage;
  const credit=chosen.length*region.split(',').length;
  const stamp=new Date(snapshotAt).toLocaleTimeString('en-US');
  const state='Pregame odds';
  const text=s?.connected?`${state} · ${isHost?'Hosting for '+s.count+' of 8 guests':'Shared by host'} · ${stamp}`:s?'Connecting to group…':'Room ended';
  const cap=kind==='Live'?'Up to '+credit+' credits per refresh. ':'';
  const hint=s?.connected?(isHost?cap+(autoLeft?'Auto-refreshes left · '+autoLeft:'Manual refresh.'):'The host controls updates. Your settings and paper tickets stay local.'):'';
  const updateBtn=refreshing?'<button disabled>Refreshing…</button>':btn('refreshRoom','Refresh group','rotate-ccw');
  html('roomBanner',`<div class="flex"><strong>${text}</strong><small>${hint} ${esc(roomMessage)}</small></div><div class="inline">${s?.connected&&isHost?updateBtn:''}${s?btn('room','Room details'):btn('dismissRoom','Dismiss')}</div>`);
  if($('roomDialog')&&$('modal').open)room();
}
function room(){
  stopOpening();
  if(hosted){
    const owner=managed?.code===hosted.code;
    show('Hosted group room',`<div class="stack"><p>${esc(cloudDetails(hosted))}. Your group can refresh the shared board even when the host is offline. Prices refresh on request.</p>
    <label>Private invite code<input readonly spellcheck="false" id="roomCode" value="${esc(hosted.code)}"></label>
    ${btn('inviteCopy','Copy invite code','copy','primary')}
    ${owner&&managed.admin?btn('showInvite','View management code'):''}
    <div class="between">${btn('leaveHosted','Leave room','x')}${hosted.kind==='Live'?btn('revokeDialog','Revoke access'):''}</div>
    <small>Leaving only disconnects this device. Closing a live room requires the management code.</small></div>`);
    return;
  }
  const s=rooms.status();
  const intro=`<div id="roomDialog" class="stack">${roomMessage?'<div class="note alert" role="status">'+esc(roomMessage)+'</div>':''}`;
  if(!s){
    const canHost=kind==='Live'&&sessionKey&&chosen.length&&events.length;
    const cloud=canHost&&chosen.length<=8?
      `<p>Stores an encrypted copy of your provider key on Moonshot’s service for invite-only access. Shares your ${chosen.length} selected league(s) for seven days. Up to ${chosen.length*region.split(',').length} credits per refresh, capped at 100 for this room. Refreshes within five minutes share a cache.</p>${btn('createHosted','Create hosted room','radio','primary')}`:
      `<p>Guests can refresh prices while your computer is off. Load 1 to 8 leagues with your key, then return here to create a room.</p>${btn('data','Load live odds','radio','primary')}`;
    const hosting=canHost?
      `<p>Share all ${events.length} loaded events and their prices. Keep this window open while your group is connected. Only your refreshes use credits.</p>${btn('host','Host live room','radio','primary')}`:
      `<p>Only the host needs a key. Load upcoming games from The Odds API, then return here to start a live room. Keep the host window open.</p><div class="inline">${btn('data','Load live odds','radio','primary')}</div>`;
    show('Group room',intro+`<label>Invite code<input id="invite" autocomplete="off" autocapitalize="none" maxlength="64" spellcheck="false" placeholder="Paste a code from your host"></label>
      ${btn('join','Join room','orbit','primary')}
      <div class="hosted-info"><h3>Host while offline</h3>${cloud}</div>
      <div class="inline">${managed&&managed.expires>Date.now()?btn('showInvite','My last invite','ticket'):''}${btn('revokeDialog','Revoke a room')}</div>
      <details><summary>Host directly from this device</summary>${hosting}
      <div id="roomNotice">Up to eight guests. Your key, filters and paper tickets stay private. Rooms use PeerJS and WebRTC. Network addresses may be visible to connected peers and services. Only join or invite people you trust.</div></details></div>`);
    return;
  }
  if(!s.connected){
    show('Connecting…',intro+`<p>Setting up a private connection with the group.</p>${btn('leave','Cancel')}</div>`);
    return;
  }
  const auto=kind==='Live'?`<label class="check"><input id="auto" type="checkbox" ${autoLeft?'checked':''} ${refreshing?'disabled':''}>Refresh every 5 minutes for 30 minutes</label><small>Up to ${(autoLeft||6)*chosen.length*region.split(',').length} additional provider credits. Stops if a refresh fails.</small>`:'';
  show(s.role==='host'?'Hosting a room':'Connected to a room',intro+
    (s.role==='host'?`<div class="inline"><strong>${s.count} / 8 guests connected</strong> · Live pregame odds</div>
      <label>Private invite code<input readonly spellcheck="false" id="roomCode" value="${esc(s.code)}"></label>
      ${btn('inviteCopy','Copy invite code','copy','primary')}
      <p>Anyone with this code can join. Share it privately. Your entire loaded board updates together. Guests set their own filters. Keep Moonshot open.</p>${auto}`:
      `<p>Your host shares pregame odds. You can compare any of the shared games and books on your device. Only the host can refresh the lines.</p>`)+
    `<small>The room closes after 30 minutes without fresh data.</small><div class="between">${btn('leave',s.role==='host'?'End room':'Leave room','x')}${btn('close','Done','check')}</div></div>`);
}
const actions={
  showCard(){nav('board');MoonDraft.openCard();},
  room,
  host(){roomMessage='';if(kind!=='Live'||!sessionKey||!chosen.length)throw new Error('Load live odds first.');return rooms.host({events,kind,updatedAt:snapshotAt});},
  join(){
    const code=$('invite').value.trim();roomMessage='';
    if(roomBusy)return;
    if(/^MS2-/i.test(code))return fetchHosted('MS2-'+code.slice(4).toLowerCase());
    return rooms.join(code);
  },
  showInvite,leaveHosted,revokeDialog,
  async revoke(){
    const code=$('revokeCode').value.trim();
    await MoonHosted.revoke(code,$('revokeAdmin').value.trim());
    if(managed?.code===code)managed=null;
    if(hosted?.code===code)leaveHosted();else close();
    notify('Room closed. Hosted key removed.');
  },
  adminCopy:async()=>{
    const field=$('adminCode');field.select();
    try{await navigator.clipboard.writeText(field.value);$('contents').querySelector('[data-action=adminCopy]').textContent='Code copied';}
    catch{$('error').textContent='Select and copy the management code.';}
  },
  createHosted,
  openInvite(){if(hosted)return close();room();$('invite').value=managed.code;return fetchHosted(managed.code);},
  cloudRefresh:()=>fetchHosted(hosted.code),
  async inviteCopy(){
    const input=$('roomCode');input.select();
    try{await navigator.clipboard.writeText(input.value);$('contents').querySelector('[data-action=inviteCopy]').textContent='Code copied';}
    catch{$('error').textContent='Code selected. Use your keyboard to copy it.';}
  },
  leave(){close();rooms.end();},
  dismissRoom(){roomMessage='';roomStatus();},
  refreshRoom:()=>refreshRoom(false),
  ...paper.actions,
  page:nav,filters,apply,help,close,data,copy:()=>copy(),save:()=>save(),history,
  editTicket(){openDraft(selectedTicket().legs,settings.stake);},
  cardLeagues(){
    const keys=['mma_mixed_martial_arts','basketball_ncaab'];
    if(catalog.some(l=>l.key==='basketball_wncaab'))keys.push('basketball_wncaab');
    preset(keys);
  },
  favorites(){preset(favoriteKeys);},
  loadSaved:()=>loadSaved(),
  stopOpening,
  refreshBoard,
  clearMix(){mix.clear();return run();},
  allowDates(){$('sameDay').checked=false;return run();},
  nearSwitch(){mode=mode==='near'?'payout':'near';return run();},
  floor(value){$('longShot').checked=false;$('hitFloor').value=value;return run();},
  includeSingles(){$('ticketType').value='any';return run();},
  moreTickets(){
    if(!lines)return;
    const top=$('ranks').scrollTop;
    visibleCount+=20;
    if(visibleCount>lines[mode].length&&settings.limit<1000&&lines.stats.truncated)return run(1000);
    render();$('ranks').scrollTop=top;
  },
  back(){nav('optimizer');},
  tonightTrack:idx=>tonightView.track(idx),tonightTrackAlt:idx=>tonightView.trackAlt(idx),degenTrackAlt:idx=>degenView.trackAlt(idx),tonightAll:()=>tonightView.toggleAll(),tonightRange:id=>tonightView.range(id),tonightValue:()=>tonightView.value(),loadFree:()=>loadFree(),
  degenTrack:idx=>degenView.track(idx),degenNight:k=>degenView.night(k),degenBook:b=>degenView.book(b),degenFloor:f=>degenView.floor(f),degenSort:s=>degenView.sort(s),degenSport:x=>degenView.sport(x),
  mode(value){
    const rerank=value==='near'||mode==='near';
    mode=value;selected=0;visibleCount=20;
    if(rerank)return run();
    render();$('ranks').scrollTop=0;
  },
  select(i){selected=Number(i);const top=$('ranks').scrollTop;render();$('ranks').scrollTop=top;
    if(window.innerWidth<=900)$('ticket').scrollIntoView({block:'start'});},
  toggle(name){const list=[...document.querySelectorAll('input[name="'+name+'"]')];const checked=!list.every(c=>c.checked);list.forEach(c=>c.checked=checked);},
  remove(i){show('Remove this paper ticket?',`<p>This clears the saved ticket and its result from this device.</p><div class="row">${btn('close','Cancel')}${btn('delete','Remove ticket','trash-2','primary',i)}</div>`);},
  delete(i){write(records.filter((_,j)=>j!==Number(i)));close();tracker();},
  export(){download(records,'Moonshot-tracker.json');},
  import(){$('import').click();},
  async clear(){
    stopOpening();restoring=false;
    if(window.moonKey)await window.moonKey.clear();
    remember=false;sessionKey='';catalog=[];catalogReady=false;chosen=[];data();notify('Local key cleared. League choices kept.');
  },
  catalog:()=>request('catalog'),live:()=>request('live')
};
document.addEventListener('click',async ev=>{
  const control=ev.target.closest('[data-action]');
  // Click anywhere on a saved ticket in Results to open or close its selections.
  const saved=ev.target.closest('#tracker .score-ticket');
  if(saved&&!control&&!ev.target.closest('button,select,input,a,label,summary,details')&&!String(window.getSelection?.()||'')){
    const selections=saved.querySelector('details[data-ticket]');
    if(selections)selections.open=!selections.open;
  }
  if(!control)return;
  try{await actions[control.dataset.action](control.dataset.idx);}
  catch(e){report(e);}
});
document.addEventListener('change',async ({target:el})=>{
  try {
    if(el.id==='auto')toggleAuto();
    if(el.id==='freeDefault'){setFreeDefault(el.checked);notify(el.checked?'Free odds will load when Moonshot opens':'Your saved key and leagues will load instead');}
    if(el.closest('#tracker'))paper.change(el);
    if(el.name==='league'||el.id==='region'||el.id==='autoLoad')changePreferences(el);
    if(el.id==='rememberKey')await rememberChanged(el);
    if(el.id==='objective'){replayNumber++;$('replay').textContent='';}
    if(!['historical','import'].includes(el.id))return;
    const file=el.files[0];if(!file)return;
    if(el.id==='import')stopOpening();
    el.value='';$('error').textContent='';
    if(file.size>12582912)throw new Error('Choose a JSON file under 12 MB.');
    const text=await file.text();
    if(!$('modal').open||!el.isConnected)return;
    if(el.id==='historical')return await replay(JSON.parse(text),'Imported results');
    const parsed=MoonOdds.parse(text);
    if(!parsed.length)throw new Error('No events with complete moneyline odds found in this file.');
    if(parsed.length>1000)throw new Error('Import at most 1,000 events at a time.');
    importBoard=JSON.parse(text.replace(/^\uFEFF/,''));
    load(parsed,'Import');
  }catch(e){report(e instanceof SyntaxError?new Error('Invalid JSON. Check the file format.'):e);}
});
document.addEventListener('input',({target:el})=>{
  if(el.id==='api'){restoring=false;stopOpening();}
  if(el.id==='query')for(const row of $('leagues').children)row.hidden=!row.textContent.toLowerCase().includes(el.value.toLowerCase());
  if(el.closest('#params')&&!el.closest('#mix')){
    if(el.id==='hitFloor')$('longShot').checked=false;
    clearTimeout(searchTimer);syncChance();
    pending++;worker?.terminate();lines=null;$('layout').hidden=true;
    if(currentGames().length)$('prompt').innerHTML='<p class="note">Updating tickets…</p>';
    searchTimer=setTimeout(()=>run(),180);
  }
});
$('modal').addEventListener('cancel',event=>{if(roomBusy&&$('dialogtitle')?.textContent==='Creating hosted room')event.preventDefault();});
$('modal').addEventListener('close',()=>{if(!$('modal').open)html('contents','');});
$('params').addEventListener('submit',ev=>{ev.preventDefault();run();});
html('help',icon('circle-help'));
roomStatus();
window.addEventListener('pagehide',()=>{restoring=false;stopOpening();rooms.end();});
html('optimize',icon('search')+' Find tickets');
html('floorPresets',[1,5,10,25,50,75].map(n=>btn('floor',n+'%','','secondary',n)).join(''));
html('legs',Array.from({length:11},(_,i)=>`<option value="${i+2}" ${i===6?'selected':''}>${i+2} legs</option>`).join(''));
const mix=MoonMix.mount($('mix'),choice=>{
  if(choice==='dallas'){
    mode='near';$('longShot').checked=false;$('ticketType').value='parlays';
  }
  run();
});
MoonDraft.mount($('board'),panelOptions);
MoonPicks.mount($('picks'),panelOptions);
const degenView=MoonDegen.mount($('degen'),{...panelOptions,esc,btn,icon,money});
tailView=MoonTail.mount($('tail'),{esc,icon,money,getEvents:currentGames});
const tonightView=MoonTonight.mount($('tonight'),{...panelOptions,esc,btn,icon,money});
load([],'None');
const trackerOnly=location.hash==='#tracker';
const strategiesOnly=location.hash==='#strategies';
if(trackerOnly)nav('tracker');
if(strategiesOnly)nav('strategies');
// Keep only graded strategy totals and open markers on this PC. No odds provider
// is consulted by this export. A damaged store must not erase a good snapshot.
if(window.moonPaperBrief){
  let last='',lastAt=0,shown=false;
  function publishBrief(){
    const {history,problem,busy}=daily.state();
    if(problem||busy)return;
    const now=Date.now();
    const brief=MoonBrief.build(history,now), fingerprint=JSON.stringify(brief);
    if(last===fingerprint&&now-lastAt<10*60*1000)return;
    last=fingerprint;lastAt=now;
    window.moonPaperBrief(brief).catch(()=>{
      last='';
      if(!shown)notify('Morning summary unavailable. Your strategy history is unchanged.');
      shown=true;
    });
  }
  daily.onChange(publishBrief);
  publishBrief();
}
if(freeDefault()&&!trackerOnly&&!strategiesOnly)void loadFree();
paper.start();
// Redraw when team logos arrive from the desktop app.
MoonLogos.onUpdate(()=>{if(page==='tracker')paper.render();else refreshPanels();});
MoonBooks.onUpdate(()=>refreshPanels());
MoonSameBet.onChange(()=>refreshPanels());
MoonLogos.start();
daily.start();
if(window.moonArchiveComparison){
  Promise.resolve().then(()=>MoonRetire.move(localStorage,window.moonArchiveComparison))
    .then(count=>{if(count)notify(count+' previous strategy tickets archived in Downloads and removed from active storage.',20000);})
    .catch(()=>notify('Could not finish archiving the previous comparison. Its records stay outside active tracking.',20000));
}
if(window.moonKey){
  mayAutoLoad=!trackerOnly&&!strategiesOnly;
  window.moonKey.load().then(key=>{
    if(!restoring||!key||sessionKey)return;
    remember=true;
    if($('api')?.value)return;
    sessionKey=key;
    if($('api')){$('api').value=key;$('rememberKey').checked=true;}
    if(prefs.leagues.length&&prefs.autoLoad&&mayAutoLoad&&!freeDefault())return loadSaved();
    if(freeDefault()&&!trackerOnly&&!strategiesOnly)void addBooks();
    if(!prefs.leagues.length&&!freeDefault())notify('Saved key ready. Choose leagues once in Odds source.');
  }).catch(()=>notify('Could not unlock the saved key. Check secure storage.')).finally(()=>restoring=false);
}
})();
