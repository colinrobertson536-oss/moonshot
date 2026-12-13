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
const pages={optimizer:['Optimizer','orbit'],board:['Odds board','chart-no-axes-column-increasing'],tracker:['Paper tracker','notebook-text']};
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
const sourceName=()=>received?(kind==='Demo'?'Room demo':'Room odds'):kind==='Demo'?'Demo data':kind==='Import'?'Imported odds':'Live odds';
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
  if(page==='board')board();
  if(page==='tracker')tracker();
  summary();window.scrollTo(0,0);
}
function load(data,source,alerts=[]){
  events=data;kind=source;warnings=alerts;snapshotAt=Date.now();updated=moment(snapshotAt);
  lookup=new Map(events.map(e=>[e.id,e]));books=allBooks();sports=allSports();
  close();nav('optimizer');run();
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
  const picks=detail(t).map(({e,i})=>`<div class="leg"><span class="tag">${esc(e.league)}</span><div class="body"><strong>${esc(e.outcomes[i])}</strong><small>${esc(e.title)}${kind==='Demo'?'':' · '+moment(e.start)}</small></div><span class="price">${odds(e.odds[t.book][i])}</span></div>`).join('');
  const quotes=Object.entries(t.returns).sort((a,b)=>b[1]-a[1]).map(([name,value])=>`<div class="quote ${name===t.book?'top':''}">${bookTag(name)}<b>${money(value)}</b></div>`).join('');
  html('ticket',`<div class="hero"><div class="eyebrow">Estimated return</div><div class="total">${money(t.gross)}</div><div class="row">${money(stake)} stake &nbsp;·&nbsp; ${odds(t.gross/stake)} odds</div></div>
    <div class="stats">${metric('Est. chance',percent(t.probability))}${metric('Break-even',percent(stake/t.gross))}${metric('Avg. net',money(t.ev),sign(t.ev))}</div>
    <div class="section"><div class="between spacer"><h3>${t.legs.length}-leg parlay</h3><div class="row">${btn('copy','Copy','copy','iconbtn')}${btn('save','Track ticket','bookmark','primary')}</div></div>${picks}</div>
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
  close();run();if(page==='board')board();
}
function board(){
  const cards=active().map(e=>{
    const prices=books.filter(b=>e.odds[b]);
    if(!prices.length)return '';
    const max=e.outcomes.map((_,i)=>Math.max(...prices.map(b=>e.odds[b][i])));
    return `<article class="panel section"><div class="between spacer"><span class="tag">${esc(e.league)}</span><small>${moment(e.start)}</small></div><h3 class="spacer">${esc(e.title)}</h3><table><thead><tr><th>Book</th>${e.outcomes.map(o=>'<th>'+esc(o)+'</th>').join('')}</tr></thead><tbody>${prices.map(b=>`<tr><td>${esc(b)}</td>${e.odds[b].map((v,i)=>`<td class="${v===max[i]?'positive':''}">${odds(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></article>`;
  }).join('');
  html('board',`<div class="heading"><div><h1>Odds board</h1><p class="muted">${sourceName()} · ${kind==='Demo'?'Fictional events':kind==='Import'?'Saved snapshot':updated} · Highest price per outcome in green</p></div>${btn('filters','Filters','sliders-horizontal')}</div><div class="boardcards">${cards||'No events match these filters.'}</div>`);
}
function sheet(t){
  return {source:sourceName(),created:new Date().toISOString(),stake:settings.stake,book:t.book,gross:t.gross,
    probability:t.probability,status:'Open',picks:detail(t).map(({e,i})=>`${e.league} · ${e.outcomes[i]} (${e.title}) ${odds(e.odds[t.book][i])}`)};
}
function write(list){
  try{localStorage.setItem(key,JSON.stringify(list));records=list;}catch{throw new Error('Could not save the tracker. Check local storage or export existing records.');}
}
function save(){
  const sample=sheet(selectedTicket());
  if(records.some(r=>r.status==='Open'&&r.book===sample.book&&r.stake===sample.stake&&r.gross===sample.gross&&String(r.picks)===String(sample.picks)))return notify('Already saved in Paper tracker');
  write([sample,...records]);notify('Saved to Paper tracker');
}
async function copy(){
  const r=sheet(selectedTicket());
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
  const box=$('replay'),method=$('objective').value;
  box.textContent='Replaying slates…';$('error').textContent='';
  const {promise}=task(raw,{...settings,mode:method},true);
  try{
    const r=await promise;
    if(box!==$('replay'))return;
    box.innerHTML=`<h3>${source} · ${modes[method]}</h3><div class="stats">${metric('Tickets',r.played)}${metric('Wins',r.wins)}${metric('Net',money(r.net),sign(r.net))}</div><p>${r.count} slates · ${r.skipped} skipped · ${money(r.staked)} total stake${r.approximate?' · Approximate ranking':''}</p>`;
  }catch(e){box.textContent='';if(box===$('replay'))report(e);}
}
function data(){
  if(rooms.status())return room();
  const areas={us:'United States', 'us,us2':'US + additional US books',uk:'United Kingdom',au:'Australia',eu:'Europe',ca:'Canada',de:'Germany',fr:'France',se:'Sweden',fi:'Finland'};
  show('Odds source',`<div class="stack"><div class="between wrap"><span>Have a group code?</span>${btn('room','Join room','orbit')}</div><h3>Upcoming moneylines</h3>
    <div class="muted">Use your key from <strong>the-odds-api.com</strong>. It stays in memory until you clear it or close the app. Refreshes are manual by default.</div>
    <label>API key<input id="api" type="password" autocomplete="off" spellcheck="false" placeholder="Paste your key"></label>
    <label>Sportsbook region<select id="region">${Object.entries(areas).map(([code,name])=>`<option value="${code}" ${region===code?'selected':''}>${name}</option>`).join('')}</select></label>
    <div class="row">${btn('catalog','Load leagues','radio','secondary flex')}${btn('clear','Clear key','','iconbtn')}</div>
    <div id="picker"></div></div>
    <hr><h3>Offline options</h3><p>Import an odds response or historical snapshot from The Odds API in JSON format. Imported lines can include past events.</p>
    <input type="file" id="import" accept=".json" hidden><div class="inline">${btn('import','Import JSON','upload')}${btn('demo','Use demo data','database')}</div>`);
  $('api').value=sessionKey;
  if(catalog.length)leaguePicker();
}
function leaguePicker(){
  html('picker',`<label>Choose up to 20 leagues<input type="search" placeholder="Search sports and leagues" id="query"></label>
  <div class="options" id="leagues">${catalog.map((l,i)=>`<label class="check"><input type="checkbox" name="league" value="${i}" ${chosen.includes(l.key)?'checked':''}>${esc(l.sport)} · ${esc(l.league)}</label>`).join('')}</div>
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
    sessionKey=key; region=$('region').value;
    if(kind==='catalog'){
      catalog=result;
      if(!catalog.length)throw new Error('No active leagues are available.');
      leaguePicker();
    }else{
      chosen=selectedKeys;
      if(!result.events.length)throw new Error(result.warnings.join(' ')||'No upcoming events found.');
      load(result.events,'Live',result.warnings);
      if(result.remaining!==null)notify(`${result.remaining} API credits remaining`);
    }
  }finally{
    field.value='';field.value=sessionKey;
    activeButton.innerHTML=before;controls.forEach(c=>c.disabled=false);
  }
}
function help(){
  show('How Moonshot works',`<p>Each result uses two to twelve different events at one book. Prices are pregame moneylines. The optimizer keeps the highest estimated return available for each unique set of picks.</p>
    <h3>Compare the rankings</h3><p><b>Best chance</b> ranks by estimated win probability above your target. <b>Highest payout</b> ranks by total return including stake. <b>Best value</b> ranks by estimated average net, which can still be negative.</p>
    <h3>Read the estimates</h3><p>For each event, Moonshot converts each price to an implied probability and divides by the sum across outcomes to remove the book’s margin proportionally. It averages across available books, sometimes just one, then multiplies across legs assuming independence. Correlation, market bias and stale prices can distort these estimates.</p>
    <p>Break-even chance equals stake divided by gross return. Average net equals estimated chance times gross return minus stake. Neither measure predicts the outcome of a ticket.</p>
    <h3>Know the limits</h3><p>Large searches use an approximation for chance and value. Maximum payout remains exact for the supplied prices under this model. Books may reject a combination, change odds or cap a payout. The model assumes every leg settles with no voids. There is no betting or account integration.</p>
    <p>Demo events and books are fictional. Paper tickets stay on this device. Live data requires a key from The Odds API on the host only. Guests join with an invite code.</p>
    <h3>Group rooms</h3><p>Only the host can refresh prices. Updates share all loaded events and books, regardless of filters. PeerJS connects the group over WebRTC. The signaling service and network peers may learn IP addresses. Share codes only with people you trust. Leaving ends the session on this device.</p>
    <details><summary>Open source notices</summary>${$('licenses').innerHTML}</details>`);
}
const rooms=MoonRooms.create({
  onChange: roomStatus,
  onSnapshot(board){
    const first=!received;
    received=true;
    sync(board.events,board.kind,board.updatedAt,[],first);
    if(first){
      close();nav('optimizer');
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
  if(page==='board')board();
  summary();run();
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
function roomStatus(){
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
  const s=rooms.status();
  const intro=`<div id="roomDialog" class="stack">${roomMessage?'<div class="note alert" role="status">'+esc(roomMessage)+'</div>':''}`;
  if(!s){
    const canHost=kind==='Live'&&sessionKey&&chosen.length;
    const hosting=canHost?
      `<p>Share all ${events.length} loaded events and their prices. Keep this window open while your group is connected. Only your refreshes use credits.</p>${btn('host','Host live room','radio','primary')}`:
      `<p>Only the host needs a key. Load upcoming games from The Odds API, then return here to start a live room. Keep the host window open.</p><div class="inline">${btn('data','Load live odds','radio','primary')}${kind==='Demo'?btn('host','Host demo','flask-conical'):''}</div>`;
    show('Group room',intro+`<label>Invite code<input id="invite" autocomplete="off" autocapitalize="none" maxlength="64" spellcheck="false" placeholder="Paste a code from your host"></label>
      ${btn('join','Join room','orbit','primary')}
      <div><hr><h3>Host a room</h3>${hosting}</div>
      <div id="roomNotice">Up to eight guests. Your key, filters and paper tickets stay private. Rooms use PeerJS and WebRTC. Network addresses may be visible to connected peers and services. Only join or invite people you trust.</div></div>`);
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
  join(){const code=$('invite').value;roomMessage='';return rooms.join(code);},
  async inviteCopy(){
    const input=$('roomCode');input.select();
    try{await navigator.clipboard.writeText(input.value);$('contents').querySelector('[data-action=inviteCopy]').textContent='Code copied';}
    catch{$('error').textContent='Code selected. Use your keyboard to copy it.';}
  },
  leave(){close();rooms.end();},
  dismissRoom(){roomMessage='';roomStatus();},
  refreshRoom:()=>refreshRoom(false),
  page:nav,filters,apply,help,close,data,copy,save,history,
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
  clear(){sessionKey='';catalog=[];chosen=[];data();},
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
    if(el.id==='objective')$('replay').textContent='';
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
$('modal').addEventListener('close',()=>{if(!$('modal').open)html('contents','');});
$('params').addEventListener('submit',ev=>{ev.preventDefault();run();});
html('help',icon('circle-help'));
roomStatus();
window.addEventListener('pagehide',()=>rooms.end());
html('optimize',icon('search')+' Find parlays');
html('legs',Array.from({length:11},(_,i)=>`<option value="${i+2}" ${i===6?'selected':''}>${i+2} legs</option>`).join(''));
load(events,'Demo');
})();
