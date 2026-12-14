// Filtering is independent of pricing. A refresh may remove events or leagues,
// so preserve explicit requirements even when they temporarily have no lines.
(() => {
  'use strict';
  const {group,label,day,dallas,dallasDay,cardAvailable}=MoonSchedule;
  const top=new Map([['ncaab','College basketball'],['mma','UFC / MMA'],['nfl','NFL'],['ncaaf','College football']]);
  function commonBook(events,requiredGroups,books){
    if(requiredGroups.length<2)return true;
    const coverage=new Map(books.map(book=>[book,new Set()]));
    for(const event of events){
      for(const book of Object.keys(event.odds||{}))coverage.get(book)?.add(event.group);
    }
    return [...coverage.values()].some(groups=>requiredGroups.every(g=>groups.has(g)));
  }
  function sameDayBook(events,requiredGroups,books){
    const calendar=new Map(),selected=new Set(books);
    for(const event of events){
      const date=day(event);
      if(!date)continue;
      if(!calendar.has(date))calendar.set(date,new Map());
      const byBook=calendar.get(date);
      for(const book of Object.keys(event.odds)){
        if(!selected.has(book))continue;
        if(!byBook.has(book))byBook.set(book,{ids:new Set(),groups:new Set()});
        const row=byBook.get(book);
        row.ids.add(event.id);row.groups.add(event.group);
        if(row.ids.size>=2&&requiredGroups.every(g=>row.groups.has(g)))return true;
      }
    }
    return false;
  }
  function select(events,options={},now=Date.now()){
    const {groups=[],requireAll=true,from='',to='',period='future',card=false}=options;
    const today=period==='today'?day({start:now}):'';
    const requiredGroups=requireAll?Array.from(new Set(groups)):[];
    const names=new Map(top);
    for(const event of events)names.set(group(event),label(event));
    const counts=new Map(),all=[];
    for(const e of events){
      const start=typeof e.start==='number'?e.start:Date.parse(e.start),g=group(e);
      if(!Number.isFinite(start)||period!=='import'&&start<=now)continue;
      if(today&&day(e)!==today)continue;
      if(period==='24h'&&start>now+86400000||period==='week'&&start>now+7*86400000)continue;
      if(period==='dates'&&(from&&day(e)<from||to&&day(e)>to))continue;
      if(period==='dallas'&&!dallasDay(e))continue;
      if(g==='mma'&&card&&!dallas(e))continue;
      counts.set(g,(counts.get(g)||0)+1);
      if(!groups.length||groups.includes(g))all.push({...e,group:g});
    }
    return {events:all,requiredGroups,names,counts,missing:requiredGroups.filter(g=>!counts.has(g))};
  }
  function mount(root,onChange){
    const $=id=>root.querySelector('#'+id);
    const selected=new Set();
    let ids=[],rememberNames=new Map(top);
    const text=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    root.innerHTML=`<div class="mix-row">
      <div class="mix-chips" id="mixChips" role="group" aria-label="Choose sports"></div>
      <div class="mix-row mix-window">
      <label class="check" title="All legs must start on one local calendar date"><input type="checkbox" id="sameDay">Same day only</label>
      <select id="period" aria-label="Event dates">
        <option value="future">All upcoming dates</option>
        <option value="today">Today · local time</option>
        <option value="24h">Next 24 hours</option>
        <option value="week">Next 7 days</option>
        <option value="dates">Choose dates</option>
        <option value="dallas" id="dallasDate">Jan 16 · Dallas time</option>
        <option value="import" id="asImported" hidden>All imported dates</option>
      </select>
      </div>
    </div>
    <div class="mix-row mix-dates" id="mixDates" hidden><label>From<input type="date" id="fromDate"></label><label>Through<input type="date" id="toDate"></label><small>Inclusive · Local time</small></div>
    <div class="mix-row mix-helpers">
      <div class="mix-row">
        <label class="check" id="mixRequire"><input type="checkbox" id="requireAll" checked>Include every selected sport</label>
        <label class="check" id="cardOnly"><input type="checkbox" id="verifiedCard">Only Dallas bouts for MMA</label>
        <button type="button" class="mix-reset" id="resetMix">Clear filters</button>
      </div>
      <div class="mix-row" id="fightActions">
        <button type="button" id="viewCard" data-action="showCard" class="secondary" hidden>View UFC Dallas</button>
        <button type="button" id="dallasPreset" class="secondary">UFC Dallas + college hoops</button>
      </div>
    </div>
    <small id="mixNote" aria-live="polite"></small>`;
    const clear=(keepDay=false)=>{
      selected.clear();$('requireAll').checked=true;$('verifiedCard').checked=false;
      if(!keepDay)$('sameDay').checked=false;
      $('period').value='future';$('fromDate').value='';$('toDate').value='';
    };
    const toggle=g=>{
      if(selected.has(g))selected.delete(g);
      else selected.add(g);
      if(!selected.has('mma'))$('verifiedCard').checked=false;
      onChange();
    };
    root.addEventListener('click',ev=>{
      const button=ev.target.closest('button');
      if(!button)return;
      if(button.id==='dallasPreset'){
        clear(true);selected.add('mma');selected.add('ncaab');$('verifiedCard').checked=true;
        onChange('dallas');
      }else if(button.id==='resetMix'){clear();onChange();}
      else if(button.id==='allMix'){selected.clear();$('verifiedCard').checked=false;onChange();}
      else if(button.hasAttribute('data-mix'))toggle(ids[+button.dataset.mix]);
    });
    root.addEventListener('change',ev=>{
      if(ev.target.id==='addGroup'){if(ev.target.value!=='')toggle(ids[+ev.target.value]);}
      else onChange();
    });
    function read(events,kind,cardRows){
      const available=cardAvailable(),chosen=[...selected];
      $('asImported').hidden=kind!=='Import';
      if(kind!=='Import'&&$('period').value==='import')$('period').value='future';
      $('dallasPreset').hidden=!available;
      $('fightActions').hidden=!available;
      $('dallasDate').hidden=!available&&$('period').value!=='dallas';
      $('cardOnly').hidden=!selected.has('mma')||!available&&!$('verifiedCard').checked;
      $('mixRequire').hidden=chosen.length<2;
      $('mixDates').hidden=$('period').value!=='dates';
      $('resetMix').hidden=!chosen.length&&$('period').value==='future'&&!$('sameDay').checked;
      const period=$('period').value,from=$('fromDate').value,to=$('toDate').value;
      const card=selected.has('mma')&&$('verifiedCard').checked;
      // Match the board's accepted, unambiguous fight IDs and selected books.
      const eligible=card&&cardRows?new Set(cardRows.filter(r=>r.state==='priced').map(r=>r.event)):null;
      const candidates=eligible?events.filter(e=>group(e)!=='mma'||eligible.has(e)):events;
      const state=select(candidates,{groups:chosen,period,from,to,card,requireAll:chosen.length<2||$('requireAll').checked});
      for(const [id,name] of state.names)rememberNames.set(id,name);
      const names=rememberNames;
      ids=[...new Set([...state.names.keys(),...chosen])];
      const others=ids.filter(g=>!top.has(g)&&!selected.has(g));
      const count=[...state.counts.values()].reduce((s,n)=>s+n,0);
      const chip=(val,title,n,pressed)=>`<button type="button" ${val} class="secondary" aria-pressed="${pressed}">${text(title)}${events.length?` <span>${n}</span>`:''}</button>`;
      $('mixChips').innerHTML=chip('id="allMix"','All sports',count,!chosen.length)+
        ids.filter(g=>top.has(g)||selected.has(g)).map(g=>chip('data-mix="'+ids.indexOf(g)+'"',names.get(g),state.counts.get(g)||0,selected.has(g))).join('')+
        (others.length?`<select id="addGroup" aria-label="Add another sport or league"><option value="">More leagues</option>${others.map(g=>`<option value="${ids.indexOf(g)}">${text(names.get(g))} (${state.counts.get(g)||0})</option>`).join('')}</select>`:'');
      const reasons=[];
      if(period==='dates'&&from&&to&&from>to)reasons.push('The start date must be on or before the end date.');
      if(period==='dates'&&!from&&!to)reasons.push('Choose a start or end date.');
      if(state.requiredGroups.length>12)reasons.push('Choose at most 12 required sports.');
      if(events.length&&state.missing.length)reasons.push('No matching prices for '+state.missing.map(g=>g==='mma'&&card?'UFC Dallas':names.get(g)).join(', ')+'.');
      state.issue=reasons.join(' ');
      const help=card?'MMA is limited to listed bouts on the Jan 16, 2027 UFC Dallas card. Other sports use the selected dates. Check for lineup changes.':
        selected.has('mma')?'MMA lines may include other promotions.'+(available?' Use the Dallas filter to match listed UFC bouts.':''):
        chosen.length>1&&$('requireAll').checked?'Each ticket needs at least one pick from every selected sport at the same book.':
        'Choose one or more sports. Only posted moneylines are available.';
      $('mixNote').textContent=$('sameDay').checked?'All legs on a ticket must start on the same date in your local time. Each ticket can use a different date.':help;
      return state;
    }
    return {read,clear};
  }
  globalThis.MoonMix=Object.freeze({mount,select,commonBook,sameDayBook});
})();
