(() => {
'use strict';
const $=id=>document.getElementById(id);
const html=(id,value)=>$(id).innerHTML=value;
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=name=>`<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const btn=(action,text,ico='',cls='secondary',idx='')=>`<button type="button" class="${cls}" data-action="${action}" data-idx="${idx}">${ico?icon(ico):''}${text}</button>`;
const number=n=>Math.abs(n)>=1e10?n.toExponential(2):n.toLocaleString('en-US',{maximumFractionDigits:0});
const money=(n,d=2)=>Math.abs(n)>=1e10?'$'+number(n):n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:d,minimumFractionDigits:d});
const percent=p=>p*100<.0001?(100*p).toExponential(2)+'%':Number((100*p).toPrecision(4))+'%';
const odds=n=>decimal?n.toFixed(2):n>=2?'+'+number((n-1)*100):'−'+number(100/(n-1));
const moment=s=>new Date(s).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const metric=(label,value,cls='')=>`<div><small>${label}</small><b class="${cls}">${value}</b></div>`;
const sign=n=>n<0?'negative':n>0?'positive':'';
const unique=data=>Array.from(new Set(data));
const modes={chance:'Best chance',payout:'Highest payout',value:'Best value'};
const pages={board:['Builder','ticket'],optimizer:['Optimizer','orbit'],picks:['Picks & hedges','trophy'],slip:['Slip reader','scan-line'],tracker:['Tracker','notebook-text']};
const priority={basketball_ncaab:'College basketball',mma_mixed_martial_arts:'UFC / MMA',americanfootball_nfl:'NFL',americanfootball_ncaaf:'College football',basketball_wncaab:'College basketball (W)'};
const priorityIndex=k=>Object.hasOwn(priority,k)?Object.keys(priority).indexOf(k):99;
let hosted=null,managed=null,roomBusy=false,remember=true,restoring=true,replayNumber=0,startTimer;
const currentGames=()=>events.filter(e=>kind!=='Live'||Date.parse(e.start)>Date.now());
const description=()=>sourceName()+' · '+(kind==='Demo'?'Fictional lines':kind==='Import'?'Saved snapshot':'As of '+updated);
const key='moonshot.paper.v1';
let records=[];
try {const list=JSON.parse(localStorage.getItem(key));if(Array.isArray(list)) records=list;} catch {}
let page='optimizer',mode='chance',selected=0,events=MoonOdds.demo(),kind='Demo',updated='',warnings=[];
let books=[],sports=[],lines,settings,decimal=false,lookup,worker,pending=0;
let sessionKey='',catalog=[],chosen=[],region='us',toastTimer,snapshotAt=0;
let autoTimer,autoLeft=0,refreshing=false,roomMessage='',received=false;
const active=()=>events.filter(e=>sports.includes(e.sport));
const allBooks=()=>unique(events.flatMap(e=>Object.keys(e.odds))).sort();
const allSports=()=>unique(events.map(e=>e.sport)).sort();
const selectedTicket=()=>lines?.[mode]?.[selected];
const sourceName=()=>hosted?(kind==='Demo'?'Room demo':'Hosted odds'):received?(kind==='Demo'?'Room demo':'Room odds'):kind==='Demo'?'Demo data':kind==='Import'?'Imported odds':'Live odds';
const detail=t=>t.legs.map(leg=>({e:lookup.get(leg.id),i:leg.index}));
const bookTag=name=>{
  const palette=['#91b9ff','#e6b0ff','#7de2cf','#ffca83','#eaa4bc'];
  const tone=palette[allBooks().indexOf(name)%palette.length]||palette[0];
  return `<span class="book"><span aria-hidden="true" style="--badge:${tone}" class="emblem">${esc(name[0].toUpperCase())}</span>${esc(name)}</span>`;
};
function notify(text){
  $('toast').textContent=text;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3000);
}
function show(title,body){
  html('contents',`<div class="between"><h2 id="dialogtitle">${title}</h2><button class="iconbtn" data-action="close" aria-label="Close">${icon('x')}</button></div>${body}<div id="error" class="alert" role="alert"></div>`);
  if(!$('modal').open)$('modal').showModal();
}
const close=()=>$('modal').close();
const report=err=>{if($('modal').open)$('error').textContent=err.message;else notify(err.message);};
function summary(){
  const count=active().length;
  $('summary').textContent=`${count} events  ·  ${sports.length} sports  ·  ${books.length} sportsbooks  ·  ${kind==='Demo'?'Fictional lines':kind==='Import'?'Imported snapshot':'As of '+updated}`;
  const filtered=books.length<allBooks().length||sports.length<allSports().length;
  html('filters',icon('sliders-horizontal')+(filtered?'Filters on':'Filters'));
  html('source',`<span class="dot ${kind==='Live'?'live':''}"></span>${sourceName()} ${icon('chevron-down')}`);
  const notices=warnings.slice();
  if(kind==='Live'&&events.some(e=>Date.parse(e.start)<=Date.now())) notices.push('Some events have started. Update the lines before comparing.');
  html('alerts',notices.map(w=>`<p class="note alert">${esc(w)}</p>`).join(''));
}
function nav(to){
  page=to;
  html('nav',Object.entries(pages).map(([id,[label,symbol]])=>`<button data-action="page" data-idx="${id}" ${page===id?'aria-current="page"':''}>${icon(symbol)}${label}</button>`).join(''));
  Object.keys(pages).forEach(id=>$(id).hidden=id!==page);
  refreshPanels();
  if(page==='tracker')tracker();
  summary();window.scrollTo(0,0);
}
function load(data,source,alerts=[]){
  events=data;kind=source;warnings=alerts;snapshotAt=Date.now();updated=moment(snapshotAt);
  lookup=new Map(events.map(e=>[e.id,e]));books=allBooks();sports=allSports();
  MoonDraft.clear();
  scheduleStart();close();run();nav('board');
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
async function run(){
  if(!$('params').reportValidity())return;
  worker?.terminate(); const seq=++pending;
  settings={stake:+$('stake').value,target:+$('target').value,maxLegs:+$('legs').value,books:books.slice()};
  selected=0;lines=null;
  $('layout').hidden=true; $('prompt').innerHTML='<p class="note">Comparing tickets…</p>';
  summary();
  try {
    const job=task(active().filter(e=>kind!=='Live'||Date.parse(e.start)>Date.now()),settings);
    worker=job.child;
    const response=await job.promise;
    if(seq!==pending)return;
    lines=response;render();
  }catch(err){if(seq===pending)$('prompt').textContent=err.message;}
}
function render(){
  const rows=lines[mode];
  $('layout').hidden=!rows.length;
  if(!rows.length){
    const peak=lines.peak;
    html('prompt',`<div class="panel empty" style="margin-top:20px">${icon('list-filter')}<h2>No qualifying parlays</h2><p class="muted">${peak?'The largest estimated return with these filters is '+money(peak.gross)+'. Adjust the target or max legs to compare tickets.':'Choose at least two events with prices at the same sportsbook.'}</p>${peak?btn('all','Show all returns'):btn('filters','Edit filters')}</div>`);
    return;
  }
  $('prompt').textContent='';
  html('modes',Object.entries(modes).map(([k,v])=>`<button data-action="mode" aria-pressed="${k===mode}" data-idx="${k}">${v}</button>`).join(''));
  const approx=lines.stats.approximate&&mode!=='payout';
  const metricName=mode==='value'?'Avg. net':'Est. chance';
  const explain=approx?'Large slate · approximate ranking':'Exact ranking for these lines';
  const noValue=lines.value[0].ev<=0?' No positive expected value found.':'';
  html('ranks',`<div class="rank labels"><span>#</span><span>Sportsbook</span><span>Legs</span><span>Return</span><span>${metricName}</span><span></span></div>`+
    rows.map((r,i)=>`<button class="rank" data-action="select" data-idx="${i}" aria-pressed="${i===selected}"><span>${String(i+1).padStart(2,'0')}</span>${bookTag(r.book)}<span>${r.legs.length}</span><span class="gross">${money(r.gross,0)}</span><span>${mode==='value'?money(r.ev):percent(r.probability)}</span>${icon('chevron-right')}</button>`).join('')+
    `<div class="hint">${number(lines.stats.evaluated)} comparisons · ${explain}.${noValue}</div>`);
  const t=selectedTicket(),stake=settings.stake;
  const picks=detail(t).map(({e,i})=>`<div class="leg"><span class="tag">${esc(e.league)}</span><div class="body"><strong>${esc(e.outcomes[i])}</strong>${sideTag(e,i)}<small>${esc(e.title)}${kind==='Demo'?'':' · '+moment(e.start)}</small></div><span class="price">${odds(e.odds[t.book][i])}</span></div>`).join('');
  const quotes=Object.entries(t.returns).sort((a,b)=>b[1]-a[1]).map(([name,value])=>`<div class="quote ${name===t.book?'top':''}">${bookTag(name)}<b>${money(value)}</b></div>`).join('');
  html('ticket',`<div class="hero"><div class="eyebrow">Estimated return</div><div class="total">${money(t.gross)}</div><div class="row">${money(stake)} stake &nbsp;·&nbsp; ${odds(t.gross/stake)} odds</div></div>
    <div class="stats">${metric('Est. chance',percent(t.probability))}${metric('Break-even',percent(stake/t.gross))}${metric('Avg. net',money(t.ev),sign(t.ev))}</div>
    <div class="section"><div class="between spacer"><h3>${t.legs.length}-leg parlay</h3><div class="row">${btn('copy','Copy','copy','iconbtn')}${btn('save','Track ticket','bookmark','primary')}</div></div>${picks}${btn('editTicket','Edit in builder','ticket','secondary ticket-edit')}</div>
    <div class="section"><h3>Same picks across books</h3><div class="quotes">${quotes}</div>
    <div class="hint">${kind==='Demo'?'Fictional odds. ':''}Returns include your stake. Eligibility, price changes and payout limits can change the final quote.</div></div>`);
}
function filters(){
  const group=(title,name,values,current)=>`<div class="between"><h3>${title}</h3>${btn('toggle','All / none','','iconbtn',name)}</div><div class="options">${values.map((v,i)=>`<label class="check"><input type="checkbox" name="${name}" value="${i}" ${current.includes(v)?'checked':''}>${esc(v)}</label>`).join('')}</div>`;
  show('Filters',group('Sports','sports',allSports(),sports)+group('Sportsbooks','books',allBooks(),books)+
    `<label>Odds display<select id="format"><option value="us">American (+150)</option><option value="decimal" ${decimal?'selected':''}>Decimal (2.50)</option></select></label><p>All available books inform the probability estimate. Only selected books qualify for the ranking.</p>${btn('apply','Apply filters','check','primary')}`);
}
const checks=name=>Array.from(document.querySelectorAll('input[name="'+name+'"]:checked'),el=>el.value);
function apply(){
  const ss=checks('sports').map(i=>allSports()[i]),bb=checks('books').map(i=>allBooks()[i]);
  if(!ss.length||!bb.length)throw new Error('Select at least one sport and one book.');
  sports=ss;books=bb;decimal=$('format').value==='decimal';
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
const panelOptions={
  getEvents:currentGames,getBooks:()=>books,getStake:()=>settings?.stake||30,getSource:description,
  onDraft:openDraft,onCompare:openCompare,getDecimal:()=>decimal,
  onTrack:t=>save(t),onCopy:t=>copy(t),onRefresh:refreshBoard
};
function refreshPanels(){
  if(page==='board')MoonDraft.refresh();
  if(page==='picks')MoonPicks.refresh();
  if(page==='slip')MoonSlip.mount($('slip'),{...panelOptions,stake:panelOptions.getStake()});
}
async function refreshBoard(){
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
    if(!result.events.length)throw new Error(result.warnings[0]||'No upcoming prices available.');
    sync(result.events,'Live',Date.now(),result.warnings);
    notify(result.remaining===null?'Prices refreshed':result.remaining+' provider credits left');
  }finally{refreshing=false;}
}
function sheet(t){
  return {source:sourceName(),created:new Date().toISOString(),stake:settings.stake,book:t.book,gross:t.gross,
    probability:t.probability,status:'Open',picks:detail(t).map(({e,i})=>`${e.league} · ${e.outcomes[i]} (${e.title}) ${odds(e.odds[t.book][i])} · ${MoonPricing.side(e,i).label}`)};
}
function write(list){
  try{localStorage.setItem(key,JSON.stringify(list));records=list;}catch{throw new Error('Could not save the tracker. Check local storage or export existing records.');}
}
function tracked(t){
  if(!t)return sheet(selectedTicket());
  const {stake,book,gross,probability,picks}=t;
  return {source:sourceName(),created:new Date().toISOString(),stake,book,gross,probability,picks,status:'Open'};
}
function save(t){
  const sample=tracked(t);
  if(records.some(r=>r.status==='Open'&&r.book===sample.book&&r.stake===sample.stake&&r.gross===sample.gross&&String(r.picks)===String(sample.picks)))return notify('Already saved in Paper tracker');
  write([sample,...records]);notify('Saved to Paper tracker');
}
async function copy(t){
  const r=tracked(t);
  const content=[`Moonshot · ${r.source} · ${r.book}`, ...r.picks, `${money(r.stake)} stake · ${money(r.gross)} estimated return · ${percent(r.probability)} estimated chance`,'Paper analysis only'].join('\n');
  try{await navigator.clipboard.writeText(content);notify('Ticket copied');}
  catch{show('Copy ticket','<pre>'+esc(content)+'</pre>');}
}
function download(data,file){
  const a=document.createElement('a');
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  a.href=url;a.download=file;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
function tracker(){
  const decided=records.filter(r=>['Won','Lost'].includes(r.status));
  const total=decided.reduce((s,r)=>s+r.stake,0);
  const net=decided.reduce((s,r)=>s+(r.status==='Won'?r.gross:0),0)-total;
  html('tracker',`<div class="heading"><div><h1>Paper tracker</h1><p class="muted">Hypothetical tickets on this device · Update outcomes manually</p></div><div class="row">${btn('history','Backtest','flask-conical')}${records.length?btn('export','Export JSON','download'):''}</div></div>
  <div class="stats panel">${metric('Open tickets',records.filter(r=>r.status==='Open').length)}${metric('Wins / settled',decided.filter(r=>r.status==='Won').length+' / '+decided.length)}${metric('Settled net',money(net),sign(net))}</div>`+
  (records.length?records.map((r,i)=>`<article class="panel section"><div class="between"><h3>${esc(r.book)} · ${r.picks.length} legs</h3><div class="row"><select aria-label="Ticket ${i+1} result" data-result="${i}">${['Open','Won','Lost','Void'].map(s=>`<option ${s===r.status?'selected':''}>${s}</option>`).join('')}</select>${btn('remove','Remove','trash-2','iconbtn',i)}</div></div><p class="note">${esc(r.source)} · ${moment(r.created)} · ${money(r.stake)} stake · ${money(r.gross)} potential return</p><details><summary>View selections</summary>${r.picks.map(p=>'<p>'+esc(p)+'</p>').join('')}</details></article>`).join(''):
  `<div class="panel empty">${icon('ticket')}<h2>No paper tickets yet</h2><p class="muted">Choose a result in the optimizer and select Track ticket to save its picks and prices.</p>${btn('back','Go to optimizer','arrow-right','primary')}</div>`));
}
function history(){
  show('Backtest',`<p>Replay the top ticket on each historical slate using pregame prices and recorded winners. This uses all sports and books in the file.</p>
  <p>${money(settings.stake)} stake · ${money(settings.target)} minimum return · Up to ${settings.maxLegs} legs</p>
  <div class="stack"><label>Ranking<select id="objective">${Object.entries(modes).map(([k,v])=>`<option value="${k}" ${k===mode?'selected':''}>${v}</option>`).join('')}</select></label>
  <div class="inline">${btn('run-example','Try fictional example','flask-conical')}${btn('sample','Download template','download')}</div>
  <label>Load results and pregame prices (.json)<input type="file" accept=".json" id="historical"></label>
  <div id="replay" aria-live="polite"></div></div>`);
}
async function replay(raw,source){
  const seq=++replayNumber,box=$('replay'),method=$('objective').value;
  box.textContent='Replaying slates…';$('error').textContent='';
  const {promise}=task(raw,{...settings,mode:method},true);
  try{
    const r=await promise;
    if(seq!==replayNumber||box!==$('replay'))return;
    box.innerHTML=`<h3>${source} · ${modes[method]}</h3><div class="stats">${metric('Tickets',r.played)}${metric('Wins',r.wins)}${metric('Net',money(r.net),sign(r.net))}</div><p>${r.count} slates · ${r.skipped} skipped · ${money(r.staked)} total stake${r.approximate?' · Approximate ranking':''}</p>`;
  }catch(e){if(seq===replayNumber&&box===$('replay')){box.textContent='';report(e);}}
}
function data(){
  if(rooms.status()||hosted)return room();
  const areas={us:'United States', 'us,us2':'US + additional US books',uk:'United Kingdom',au:'Australia',eu:'Europe',ca:'Canada',de:'Germany',fr:'France',se:'Sweden',fi:'Finland'};
  show('Odds source',`<div class="stack"><div class="between wrap"><span>Have a group code?</span>${btn('room','Join room','orbit')}</div><h3>Upcoming moneylines</h3>
    <div class="muted">Use your key from <strong>the-odds-api.com</strong>. Refresh manually to control API usage. Only creating a hosted room sends your key to the room service.</div>
    <label>API key<input id="api" type="password" autocomplete="off" spellcheck="false" placeholder="Paste your key"></label>
    ${window.moonKey?`<label class="check"><input id="rememberKey" type="checkbox" ${remember?'checked':''}>Remember key securely on this computer</label><small>Saved after a successful connection. Clear key removes the saved copy from this computer.</small>`:'<small>The browser version keeps the key in memory only. Install the desktop app to save it securely.</small>'}
    <label>Sportsbook region<select id="region">${Object.entries(areas).map(([code,name])=>`<option value="${code}" ${region===code?'selected':''}>${name}</option>`).join('')}</select></label>
    <div class="row">${btn('catalog','Load leagues','radio','secondary flex')}${btn('clear','Clear key','','iconbtn')}</div>
    <div id="picker"></div></div>
    <hr><h3>Offline options</h3><p>Import an odds response or historical snapshot from The Odds API in JSON format. Imported lines can include past events.</p>
    <input type="file" id="import" accept=".json" hidden><div class="inline">${btn('import','Import JSON','upload')}${btn('demo','Use demo data','database')}</div>`);
  $('api').value=sessionKey;
  if(catalog.length)leaguePicker();
}
function leaguePicker(){
  html('picker',`<div class="between wrap"><h3>Your leagues</h3>${btn('favorites','Select favorites','trophy')}</div>
  <small>College basketball, UFC / MMA, NFL and college football when in season. Verify the promotion for each MMA fight.</small>
  <label>Choose up to 20 leagues<input type="search" placeholder="Search sports and leagues" id="query"></label>
  <div class="options" id="leagues">${catalog.map((l,i)=>`<label class="check ${priorityIndex(l.key)<99?'priority':''}"><input type="checkbox" name="league" value="${i}" ${chosen.includes(l.key)?'checked':''}>${esc(priorityIndex(l.key)<99?priority[l.key]:l.sport)} · ${esc(l.league)}</label>`).join('')}</div>
  <div class="between wrap"><small id="cost"></small>${btn('live','Get odds','radio','primary')}</div>`);
  cost();
}
function cost(){
  const count=checks('league').length;
  $('cost').textContent=`${count} selected · Up to ${count*$('region').value.split(',').length} API credits`;
}
async function request(kind){
  const field=$('api');const key=field.value.trim();
  const box=$('picker');
  const selectedKeys=checks('league').map(i=>catalog[i].key);
  $('error').textContent='';
  const controls=[...$('contents').querySelectorAll('input,select,button:not([data-action=close])')];
  controls.forEach(c=>c.disabled=true);
  const activeButton=$('contents').querySelector('[data-action="'+kind+'"]');
  const before=activeButton.innerHTML;activeButton.textContent='Loading…';
  try{
    const result=kind==='catalog'?await MoonOdds.catalog(key):await MoonOdds.live(key,selectedKeys,$('region').value.split(','));
    if(!$('modal').open||box!==$('picker'))return;
    if(kind==='live'&&!result.events.length)throw new Error(result.warnings.join(' ')||'No upcoming events found.');
    if(window.moonKey){
      const persist=$('rememberKey').checked;
      try{
        if(persist)await window.moonKey.save(key);
        else if(remember&&sessionKey)await window.moonKey.clear();
        remember=persist;
      }catch{throw new Error('Secure storage is unavailable. Check your system keychain or clear the saved key and try again.');}
    }
    if(!$('modal').open||box!==$('picker'))return;
    if(key!==sessionKey||region!==$('region').value)chosen=[];
    sessionKey=key; region=$('region').value;
    if(kind==='catalog'){
      catalog=result.sort((a,b)=>priorityIndex(a.key)-priorityIndex(b.key));
      if(!catalog.length)throw new Error('No active leagues are available.');
      leaguePicker();
    }else{
      chosen=selectedKeys;
      load(result.events,'Live',result.warnings);
      if(result.remaining!==null)notify(`${result.remaining} API credits remaining`);
    }
  }finally{
    field.value='';field.value=sessionKey;
    activeButton.innerHTML=before;controls.forEach(c=>c.disabled=false);
  }
}
function help(){
  show('How Moonshot works',`<p>Draft one to twelve selections on different events at a single sportsbook. Refresh to reprice the ticket. Prices are pregame moneylines. Use Slip reader to check a screenshot locally, then verify every price. The optimizer keeps the highest estimated return available for each unique set of picks.</p>
    <h3>Reading the odds</h3><p>Favorite means the side with the highest estimated chance across the books. This can be less than 50% in a three-way market. In View prices, the shortest odds mark that book’s favorite. At +150, a $30 win earns $45 profit. At −150, it earns $20. Total return also includes the $30 stake.</p>
    <h3>Compare the rankings</h3><p><b>Best chance</b> ranks by estimated win probability above your target. <b>Highest payout</b> ranks by total return including stake. <b>Best value</b> ranks by estimated average net, which can still be negative.</p>
    <h3>Read the estimates</h3><p>For each event, Moonshot converts each price to an implied probability and divides by the sum across outcomes to remove the book’s margin proportionally. It averages across available books, sometimes just one, then multiplies across legs assuming independence. Correlation, market bias and stale prices can distort these estimates.</p>
    <p>Break-even chance equals stake divided by gross return. Average net equals estimated chance times gross return minus stake. Neither measure predicts the outcome of a ticket.</p>
    <h3>Know the limits</h3><p>Large searches use an approximation for chance and value. Maximum payout remains exact for the supplied prices under this model. Books may reject a combination, change odds or cap a payout. The model assumes every leg settles with no voids. There is no betting or account integration.</p>
    <p>Demo events and books are fictional. Paper tickets stay on this device. Live data requires a key from The Odds API on the host only. Guests join with an invite code.</p>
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
      notify(board.kind==='Demo'?'Joined a fictional demo room':'Joined the shared odds board');
    }
  },
  onStop(reason,role){
    stopAuto();
    refreshing=false;
    roomMessage=reason;
    if(role==='guest'&&received){
      received=false;
      load(MoonOdds.demo(),'Demo');
      roomMessage=(reason||'You left the room.')+' Showing fictional demo data.';
    }
    if(roomMessage)notify(roomMessage);
  }
});
function sync(next,source,when,notices,reset=false){
  const keepAllBooks=reset||books.length===allBooks().length;
  const keepAllSports=reset||sports.length===allSports().length;
  events=next; kind=source;snapshotAt=when;updated=moment(when);warnings=notices;
  lookup=new Map(events.map(e=>[e.id,e]));
  books=keepAllBooks?allBooks():allBooks().filter(v=>books.includes(v));
  sports=keepAllSports?allSports():allSports().filter(v=>sports.includes(v));
  if($('modal').open&&$('format'))close();
  if(reset)MoonDraft.clear();
  scheduleStart();summary();run();refreshPanels();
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
    const fresh=kind==='Demo'?{events:MoonOdds.demo(),warnings:[]}:await MoonOdds.live(sessionKey,chosen,region.split(','));
    if(id!==rooms.status()?.code)return;
    if(!fresh.events.length||fresh.warnings.length)throw new Error(fresh.warnings[0]||'No fresh prices available.');
    const now=Date.now();
    await rooms.update(fresh.events,kind,now);
    if(id!==rooms.status()?.code)return;
    sync(fresh.events,kind,now,[]);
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
  const kind=info.remaining==null?'Fictional demo':info.remaining+' of 100 refresh credits left';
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
    notify(data.kind==='Demo'?'Hosted demo · fictional games':previous?.updatedAt===data.updatedAt?'Still within the shared five-minute cache':'Received hosted pregame odds');
  }catch(err){
    if(previous&&hosted===previous)roomMessage='Refresh failed. Prior prices remain. '+err.message;
    throw err;
  }finally{roomBusy=false;if(hosted)cloudBanner();}
}
function showInvite(){
  const data=managed;
  show('Your hosted room',`<div class="stack"><p>${esc(cloudDetails(data))}. You can close Moonshot. Anyone with this code can open the room until it expires.</p>
    <label>Share this invite privately<input readonly spellcheck="false" id="roomCode" value="${esc(data.code)}"></label>${btn('inviteCopy','Copy invite code','copy','primary')}
    ${data.admin?`<label>Private management code · keep this to yourself<input readonly spellcheck="false" id="adminCode" value="${esc(data.admin)}"></label>
    <small>Save both codes before closing the app. They only appear on this device until you exit. Use both to revoke access and delete the hosted key. Clearing a local key does not close a room.</small>
    ${btn('adminCopy','Copy management code','copy')}`:'<small>The fictional demo lasts 30 minutes and uses no credits.</small>'}
    <div class="between">${btn('room','Room menu')}${btn('openInvite','Open room','orbit')}</div></div>`);
}
async function createHosted(demo){
  if(roomBusy||hosted||rooms.status())return;
  if(!demo&&(!sessionKey||kind!=='Live'||!chosen.length||chosen.length>8))throw new Error('Load 1 to 8 leagues first.');
  roomBusy=true;
  show('Creating hosted room','<p>Keep this window open until your private codes appear.</p>');
  $('modal').querySelector('[data-action="close"]').disabled=true;
  try{
    managed=await MoonHosted.create(demo?'':sessionKey,chosen,region.split(','));
    showInvite();
  }finally{
    roomBusy=false;
    const button=$('modal').querySelector('[data-action="close"]');
    if(button)button.disabled=false;
  }
}
function leaveHosted(){
  hosted=null;received=false;roomMessage='';close();roomStatus();load(MoonOdds.demo(),'Demo');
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
  const state=kind==='Demo'?'Fictional demo':'Pregame odds';
  const text=s?.connected?`${state} · ${isHost?'Hosting for '+s.count+' of 8 guests':'Shared by host'} · ${stamp}`:s?'Connecting to group…':'Room ended';
  const cap=kind==='Live'?'Up to '+credit+' credits per refresh. ':'';
  const hint=s?.connected?(isHost?cap+(autoLeft?'Auto-refreshes left · '+autoLeft:'Manual refresh.'):'The host controls updates. Your settings and paper tickets stay local.'):'';
  const updateBtn=refreshing?'<button disabled>Refreshing…</button>':btn('refreshRoom',kind==='Demo'?'Refresh demo':'Refresh group','rotate-ccw');
  html('roomBanner',`<div class="flex"><strong>${text}</strong><small>${hint} ${esc(roomMessage)}</small></div><div class="inline">${s?.connected&&isHost?updateBtn:''}${s?btn('room','Room details'):btn('dismissRoom','Dismiss')}</div>`);
  if($('roomDialog')&&$('modal').open)room();
}
function room(){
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
    const canHost=kind==='Live'&&sessionKey&&chosen.length;
    const cloud=canHost&&chosen.length<=8?
      `<p>Stores an encrypted copy of your provider key on Moonshot’s service for invite-only access. Shares your ${chosen.length} selected league(s) for seven days. Up to ${chosen.length*region.split(',').length} credits per refresh, capped at 100 for this room. Refreshes within five minutes share a cache.</p>${btn('createHosted','Create hosted room','radio','primary')}`:
      `<p>Guests can refresh prices while your computer is off. Load 1 to 8 leagues with your key, then return here to create a room.</p>${btn('data','Load live odds','radio','primary')}`;
    const hosting=canHost?
      `<p>Share all ${events.length} loaded events and their prices. Keep this window open while your group is connected. Only your refreshes use credits.</p>${btn('host','Host live room','radio','primary')}`:
      `<p>Only the host needs a key. Load upcoming games from The Odds API, then return here to start a live room. Keep the host window open.</p><div class="inline">${btn('data','Load live odds','radio','primary')}${kind==='Demo'?btn('host','Host demo','flask-conical'):''}</div>`;
    show('Group room',intro+`<label>Invite code<input id="invite" autocomplete="off" autocapitalize="none" maxlength="64" spellcheck="false" placeholder="Paste a code from your host"></label>
      ${btn('join','Join room','orbit','primary')}
      <div class="hosted-info"><h3>Host while offline</h3>${cloud}</div>
      <div class="inline">${managed&&managed.expires>Date.now()?btn('showInvite','My last invite','ticket'):btn('demoHosted','Try hosted demo','flask-conical')}${btn('revokeDialog','Revoke a room')}</div>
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
    (s.role==='host'?`<div class="inline"><strong>${s.count} / 8 guests connected</strong> · ${kind==='Demo'?'Fictional demo':'Live pregame odds'}</div>
      <label>Private invite code<input readonly spellcheck="false" id="roomCode" value="${esc(s.code)}"></label>
      ${btn('inviteCopy','Copy invite code','copy','primary')}
      <p>Anyone with this code can join. Share it privately. Your entire loaded board updates together. Guests set their own filters. Keep Moonshot open.</p>${auto}`:
      `<p>${kind==='Demo'?'These are fictional demo events.':'Your host shares pregame odds.'} You can compare any of the shared games and books on your device. Only the host can refresh the lines.</p>`)+
    `<small>The room closes after 30 minutes without fresh data.</small><div class="between">${btn('leave',s.role==='host'?'End room':'Leave room','x')}${btn('close','Done','check')}</div></div>`);
}
const actions={
  room,
  host(){roomMessage='';if(kind==='Demo')snapshotAt=Date.now();return rooms.host({events,kind,updatedAt:snapshotAt});},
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
  createHosted:()=>createHosted(false),demoHosted:()=>createHosted(true),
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
  page:nav,filters,apply,help,close,data,copy:()=>copy(),save:()=>save(),history,
  editTicket(){openDraft(selectedTicket().legs,settings.stake);},
  favorites(){
    $('query').value='';
    for(const row of $('leagues').children){
      row.hidden=false;
      const field=row.querySelector('input');
      field.checked=priorityIndex(catalog[+field.value].key)<99;
    }
    cost();
  },
  all(){ $('target').value='0';run(); },
  back(){nav('optimizer');},
  mode(value){mode=value;selected=0;render();$('ranks').scrollTop=0;},
  select(i){selected=Number(i);const top=$('ranks').scrollTop;render();$('ranks').scrollTop=top;
    if(window.innerWidth<=900)$('ticket').scrollIntoView({block:'start'});},
  toggle(name){const list=[...document.querySelectorAll('input[name="'+name+'"]')];const checked=!list.every(c=>c.checked);list.forEach(c=>c.checked=checked);},
  remove(i){show('Remove this paper ticket?',`<p>This clears the saved ticket and its result from this device.</p><div class="row">${btn('close','Cancel')}${btn('delete','Remove ticket','trash-2','primary',i)}</div>`);},
  delete(i){write(records.filter((_,j)=>j!==Number(i)));close();tracker();},
  export(){download(records,'Moonshot-tracker.json');},
  sample(){download(example,'Moonshot-history-example.json');},
  'run-example'(){return replay(example,'Fictional example');},
  import(){$('import').click();},
  demo(){load(MoonOdds.demo(),'Demo');},
  async clear(){
    if(window.moonKey)await window.moonKey.clear();
    remember=false;restoring=false;sessionKey='';catalog=[];chosen=[];data();notify('Local key cleared');
  },
  catalog:()=>request('catalog'),live:()=>request('live')
};
document.addEventListener('click',async ev=>{
  const control=ev.target.closest('[data-action]');
  if(!control)return;
  try{await actions[control.dataset.action](control.dataset.idx);}
  catch(e){report(e);}
});
document.addEventListener('change',async ({target:el})=>{
  try {
    if(el.id==='auto')toggleAuto();
    if('result' in el.dataset){
      write(records.map((r,i)=>i===Number(el.dataset.result)?{...r,status:el.value}:r));tracker();
    }
    if((el.name==='league'||el.id==='region')&&$('cost'))cost();
    if(el.id==='objective'){replayNumber++;$('replay').textContent='';}
    if(!['historical','import'].includes(el.id))return;
    const file=el.files[0];if(!file)return;
    el.value='';$('error').textContent='';
    if(file.size>12582912)throw new Error('Choose a JSON file under 12 MB.');
    const text=await file.text();
    if(!$('modal').open||!el.isConnected)return;
    if(el.id==='historical')return await replay(JSON.parse(text),'Imported results');
    const parsed=MoonOdds.parse(text);
    if(!parsed.length)throw new Error('No events with complete moneyline odds found in this file.');
    if(parsed.length>1000)throw new Error('Import at most 1,000 events at a time.');
    load(parsed,'Import');
  }catch(e){report(e instanceof SyntaxError?new Error('Invalid JSON. Check the example format.'):e);}
});
document.addEventListener('input',({target:el})=>{
  if(el.id==='query')for(const row of $('leagues').children)row.hidden=!row.textContent.toLowerCase().includes(el.value.toLowerCase());
  if(el.closest('#params')){
    pending++;worker?.terminate();lines=null;$('layout').hidden=true;
    $('prompt').innerHTML='<p class="note">Select Find parlays to compare the new settings.</p>';
  }
});
$('modal').addEventListener('cancel',event=>{if(roomBusy&&$('dialogtitle')?.textContent==='Creating hosted room')event.preventDefault();});
$('modal').addEventListener('close',()=>{if(!$('modal').open)html('contents','');});
$('params').addEventListener('submit',ev=>{ev.preventDefault();run();});
html('help',icon('circle-help'));
roomStatus();
window.addEventListener('pagehide',()=>rooms.end());
html('optimize',icon('search')+' Find parlays');
html('legs',Array.from({length:11},(_,i)=>`<option value="${i+2}" ${i===6?'selected':''}>${i+2} legs</option>`).join(''));
MoonDraft.mount($('board'),panelOptions);
MoonPicks.mount($('picks'),panelOptions);
load(events,'Demo');
if(window.moonKey){
  window.moonKey.load().then(key=>{
    if(!restoring||!key||sessionKey)return;
    remember=true;
    if($('api')?.value)return;
    sessionKey=key;
    if($('api')){$('api').value=key;$('rememberKey').checked=true;}
    notify('Saved key ready. Choose leagues in Odds source.');
  }).catch(()=>notify('Could not unlock the saved key. Check secure storage.')).finally(()=>restoring=false);
}
})();
