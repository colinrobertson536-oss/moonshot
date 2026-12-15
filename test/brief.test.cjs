'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const name of ['schedule','pricing','results','strategies','brief'])require('../src/'+name+'.js');
const {build}=MoonBrief;
const now=+new Date(2026,11,15,8);
const iso=ms=>new Date(ms).toISOString();
const ticket=(strategy,extra={})=>({cohort:'2026-12-15',strategy,status:'Open',
  created:iso(now-1000),stake:30,gross:82.105,...extra});

test('the brief contains only dates, strategies, verified grades and integer cents',()=>{
  const history=[
    ticket('high',{status:'Void'}),
    ticket('low',{status:'Lost',settledAt:iso(now)}),
    ticket('medium'),
    ticket('single',{status:'Won',book:'private',picks:['private'],id:'private',notes:'private',
      legs:[{name:'private',checked:now,final:{status:'Won'}}]})
  ];
  const before=structuredClone(history);
  assert.deepEqual(build(history,now),{days:[
    {day:'2026-12-15',strategy:'single',status:'Won',netCents:5211},
    {day:'2026-12-15',strategy:'low',status:'Lost',netCents:-3000},
    {day:'2026-12-15',strategy:'medium',status:'Open',netCents:null},
    {day:'2026-12-15',strategy:'high',status:'Void',netCents:null}
  ]});
  assert.deepEqual(history,before);
});

test('wait for the last win confirmation, first loss, or a valid settlement time',()=>{
  const legs=status=>[now,now+1].map(checked=>({checked,final:{status}}));
  const history=[
    ticket('single',{status:'Won',settledAt:iso(now-2000)}),
    ticket('low',{status:'Won',legs:legs('Won')}),
    ticket('medium',{status:'Lost',legs:legs('Lost')}),
    ticket('high',{status:'Void',resolvedAt:iso(now+1)})
  ];
  const outcomes=time=>build(history,time).days.map(r=>[r.status,r.netCents]);
  assert.deepEqual(outcomes(now),[['Open',null],['Open',null],['Lost',-3000],['Open',null]]);
  assert.deepEqual(outcomes(now+1),[['Open',null],['Won',5211],['Lost',-3000],['Void',null]]);
});

test('include today and 364 previous local calendar dates, preserving older three-ticket days',()=>{
  const rows=[];
  for(let age=365;age>=0;age--){
    const created=+new Date(2026,11,15-age,age?23:7);
    for(const strategy of ['low','medium','high']){
      rows.push(ticket(strategy,{created:iso(created),cohort:MoonSchedule.day({start:created})}));
    }
  }
  const {days}=build(rows,now);
  assert.equal(days.length,365*3);
  assert.equal(days[0].day,'2026-12-15');
  assert.equal(days.at(-1).day,'2025-12-16');
});

test('reject malformed input, invalid slots, future records and duplicate dates per strategy',()=>{
  const good=ticket('low');
  const bad=[{cohort:'2026-02-29'},{cohort:'2026-12-16'},{cohort:'2026-12-14 extra'},
    {cohort:['2026-12-15']},{strategy:'__proto__'},{strategy:'other'},{status:'private'},
    {stake:29},{gross:29},{gross:20001},{gross:NaN},{created:'invalid'},{created:iso(now+1)}];
  const rows=[null,{},...bad.map(patch=>ticket('single',patch)),good,{...good}];
  assert.deepEqual(build(rows,now),{days:[{day:'2026-12-15',strategy:'low',status:'Open',netCents:null}]});
  assert.deepEqual(build(rows,NaN),{days:[]});
  assert.deepEqual(build(null,now),{days:[]});
});
