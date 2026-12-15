'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const name of ['schedule','ticket-legs','pricing','scoreboard','results','strategies','daily','strategies-view']){
  require('../src/'+name+'.js');
}
const minute=60000,day=86400000,now=+new Date(2026,11,15,9);
const iso=t=>new Date(t).toISOString();
const board=(age=0)=>({
  at:now-age*day,marketSource:'Test <feed>',
  events:[1,2,3].map(n=>({
    id:age+'-event-'+n,sportKey:'americanfootball_nfl',start:iso(now-age*day+minute*n),
    outcomes:['Home '+n,'Away '+n],odds:{A:[1.25,3.75]}
  }))
});
function saved(age){
  return MoonStrategies.preview([],board(age),now-age*day).map(r=>({
    ...r,status:({low:'Won',medium:'Lost',high:'Open',single:'Void'})[r.strategy],
    settledAt:iso(now-age*day+10*minute)
  }));
}

// Drive the actual renderer and daily service against a private in-memory
// store. No browser, provider, live scores or user's history are involved.
function screen(t,{history=[],prices=board()}={}){
  t.mock.timers.enable({apis:['Date','setTimeout'],now});
  const key='moonshot.risk.v1';
  const savedText=JSON.stringify({history,enabled:false,startedAt:null,checks:{}});
  const store=new Map([[key,savedText]]);
  const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  const daily=MoonDaily.create({currentBoard:()=>prices,storage});
  const handlers={},input={addEventListener(){}};
  const root={hidden:false,contains:()=>false,querySelectorAll:()=>[],
    addEventListener(name,callback){handlers[name]=callback;}};
  global.document={getElementById:id=>id==='strategyFile'?input:null};
  t.after(()=>{delete global.document;});
  const errors=[];
  MoonStrategiesView.mount(root,{daily,notify(){},report:e=>errors.push(e),
    esc:value=>String(value).replaceAll('<','&lt;').replaceAll('>','&gt;'),
    money:n=>n.toLocaleString('en-US',{style:'currency',currency:'USD'})});
  daily.refresh();
  return {
    daily,errors,get html(){return root.innerHTML;},
    click(id){
      const attrs=root.innerHTML.match(new RegExp('<button [^>]*id="'+id+'"([^>]*)>'))?.[1];
      assert.notEqual(attrs,undefined,'Missing '+id);
      const dataset=Object.fromEntries([...attrs.matchAll(/data-(\w+)="([^"]+)"/g)].map(m=>[m[1],m[2]]));
      return handlers.click({target:{closest:()=>({id,dataset,disabled:attrs.includes('disabled')})}});
    },
    select(value){handlers.change({target:{id:'strategyKind',value}});},
    unchanged(){assert.equal(store.get(key),savedText);assert.deepEqual(errors,[]);}
  };
}

test('an expired board keeps its specific explanation after Preview today',async t=>{
  const ui=screen(t,{prices:{...board(),at:now-day}});
  await ui.click('strategyPreview');
  assert.match(ui.html,/loaded odds expired/);
  assert.doesNotMatch(ui.html,/strategyCompare|No complete set/);
  assert.match(ui.html,/Test &lt;feed&gt;/);
  ui.unchanged();
});

test('a preview survives switching views, saves once and enables score checks only at game time',async t=>{
  const ui=screen(t);
  await ui.click('strategyPreview');
  assert.match(ui.html,/Save 4 paper tickets/);
  assert.match(ui.html,/3 games · 2 on multiple tickets · Opposing picks in 1 game/);
  assert.match(ui.html,/\+\$16.88 net/);
  await ui.click('stView-performance');
  assert.match(ui.html,/No tickets saved in this period/);
  ui.unchanged();
  await ui.click('strategyReview');
  await ui.click('strategyCompare');
  assert.equal(ui.daily.state().history.length,4);
  assert.match(ui.html,/3 games · 2 on multiple tickets · Opposing picks in 1 game/);
  assert.match(ui.html,/4 open/);
  assert.match(ui.html,/\$120\.00/);
  assert.match(ui.html,/id="strategyCheck" disabled/);
  assert.match(ui.html,/Scores after/);
  assert.doesNotMatch(ui.html,/strategyCompare/);
  t.mock.timers.tick(minute+100);
  assert.doesNotMatch(ui.html,/id="strategyCheck" disabled/);
  assert.match(ui.html,/Awaiting final/);
  assert.deepEqual(ui.errors,[]);
});

test('history filters, paging and performance periods are independent and survive a refresh',async t=>{
  const ui=screen(t,{history:Array.from({length:9},(_,i)=>saved(i+1)).flat()});
  assert.match(ui.html,/36 tickets saved in the last 365 days/);
  await ui.click('stDays7');
  assert.match(ui.html,/24 tickets saved in the last 7 days/);
  assert.match(ui.html,/matching game dates in the last 7 days/);
  await ui.click('stView-history');
  assert.match(ui.html,/Showing 6 of 9 saved dates/);
  await ui.click('strategyMore');
  assert.match(ui.html,/Showing 9 of 9 saved dates/);
  await ui.click('stFilterSettled');
  assert.match(ui.html,/Settled \(18\)/);
  assert.equal(ui.html.match(/class="panel st-ticket /g).length,12);
  ui.select('low');
  ui.daily.refresh();
  assert.match(ui.html,/Settled \(9\)/);
  assert.equal(ui.html.match(/class="panel st-ticket st-low"/g).length,6);
  assert.match(ui.html,/Won · \+\$16.88/);
  await ui.click('stFilterOpen');
  assert.match(ui.html,/No tickets match/);
  ui.select('all');
  assert.equal(ui.html.match(/class="panel st-ticket st-high"/g).length,6);
  await ui.click('stFilterVoid');
  assert.equal(ui.html.match(/class="panel st-ticket st-single"/g).length,6);
  await ui.click('stView-performance');
  assert.match(ui.html,/24 tickets saved in the last 7 days/);
  ui.unchanged();
});
