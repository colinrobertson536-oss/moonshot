const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../src/slip.js');
const {decimal,parse,analyze}=globalThis.MoonSlip;

const events=[
  {id:'one',league:'MMA',outcomes:['Nico Bell','Rafi Costa'],odds:{A:[1.5,3],B:[2,2]}},
  {id:'two',league:'NBA',outcomes:['Seattle Arc','Miami Current'],odds:{A:[2.4,1.6]}},
  {id:'three',league:'EPL',outcomes:['North FC','South City','Draw'],odds:{A:[2.5,3,3.1]}}
];
const result = text => analyze({...parse(text),confirmed:true},events);

test('American signs, decimal and even money handling',()=>{
  assert.equal(decimal('+ 1,250'),13.5);
  assert.equal(decimal('−125'),1.8);
  assert.equal(decimal('1.91'),1.91);
  assert.equal(decimal('1,90'),1.9);
  assert.equal(decimal('EVEN'),2);
  for(const s of ['123','+80','-75','+12,34','1.00','+2.5','+1100X','-1.5','','$1.25','NaN'])
    assert.equal(decimal(s),null,s);
});

test('reads noisy multiline screenshots, split labels and OCR signs',()=>{
  const t=parse('2 LEG PARLAY\n+ 4,500\nNico Bell\nMoneyline − l25\nSeattle Arc\nMoneyline\n+15O\nWager\n$30.00\nPotential Payout $1,380.00');
  assert.deepEqual(t.rows,[{name:'Nico Bell',price:'-125'},{name:'Seattle Arc',price:'+150'}]);
  assert.equal(t.combined,'+4,500');
  assert.equal(t.declared,2);
  assert.equal(t.stake,'30.00');
});

test('skips amounts, spreads, dates, quantities, and unsigned integers',()=>{
  const t=parse('Balance $21.57\n13/12/2026\nBet ID 1056470\nDelta -1.50\nGamma + 2.50\nWager $25.25\nTo win 300.00\n+ 9.50\nRafi Costa 185\n100%');
  assert.deepEqual(t.rows,[]);
  assert.equal(t.stake,'25.25');
});

test('accepts decimal odds and a stand-alone combined price before the header',()=>{
  const t=parse('Bet receipt\n+ 975\n2-leg parlay\nSeattle Arc 2.40\nNico Bell 1.74\nBet amount: $1,250.50');
  assert.equal(t.combined,'+975');
  assert.equal(t.stake,'1250.50');
  assert.deepEqual(t.rows.map(x=>x.price),['2.40','1.74']);
});

test('flags ambiguity instead of treating boosted, crossed-out or duplicate prices as extra legs',()=>{
  const t=parse('Nico Bell -180 -160\nSeattle Arc +125');
  assert.equal(t.ambiguous,true);
  assert.equal(t.rows.length,1);
  const many=parse(Array.from({length:35},(_,i)=>'Pick '+i+' -115').join('\n'));
  assert.equal(many.ambiguous,true);
  assert.equal(many.rows.length,32);
});

test('computes posted total before leg product, separately from estimated market probability',()=>{
  const r=result('Total odds +410\nNÍCO BELL moneyline (-125)\nSeattle Arc +150\nStake $30');
  assert.equal(r.gross,153);
  assert.equal(r.breakEven,1/5.1);
  assert.ok(Math.abs(r.probability-((2/3+1/2)/2)*.4)<1e-10);
  assert.equal(r.ev,153*r.probability-30);
  assert.deepEqual(r.legs,[{id:'one',index:0},{id:'two',index:0}]);
});

test('unmatched legs have return estimates but no inferred true probability',()=>{
  const r=result('Nico Bell by KO -125\nSeattle Arc +150\nStake $30');
  assert.equal(r.gross,135);
  assert.equal(r.breakEven,1/4.5);
  assert.equal(r.probability,null);
  assert.equal(r.ev,null);
  assert.deepEqual(r.legs,[]);
  assert.equal(result('Seattle Arc +150\nDraw +300').probability,null);
  const duplicate=analyze({...parse('Nico Bell -125'),confirmed:true},[...events,{...events[0],id:'duplicate'}]);
  assert.equal(duplicate.probability,null);
});

test('same-game and repeated-event picks require a posted price and suppress independence estimates',()=>{
  const pair=result('Nico Bell -125\nRafi Costa +150\nStake $30');
  assert.ok(pair.repeated);
  assert.equal(pair.gross,null);
  assert.equal(pair.probability,null);
  const sgp=result('Same Game Parlay +390\nNico Bell -125\nSeattle Arc +150\nStake $30');
  assert.equal(sgp.gross,147);
  assert.equal(sgp.breakEven,1/4.9);
  assert.equal(sgp.probability,null);
  assert.equal(sgp.ev,null);
});

test('a malformed override cannot silently fall back to multiplied leg prices',()=>{
  const t={...parse('Nico Bell -125\nSeattle Arc +150\nStake $30'),confirmed:true};
  assert.equal(analyze({...t,combined:'150'},events).gross,null);
  assert.equal(analyze({...t,stake:'-50'},events).gross,null);
  assert.equal(analyze({...t,stake:'1.155'},events).gross,null);
});

test('all extracted slips need confirmation, even with a matching count or no stated count',()=>{
  for (const header of ['2-leg parlay +410','Parlay +410','Total odds +410']) {
    const parsed=parse(header+'\nNico Bell -125\nSeattle Arc +150\nWager $30');
    const r=analyze(parsed,events);
    assert.equal(r.gross,153);
    assert.equal(r.breakEven,1/5.1);
    assert.equal(r.mismatch,false);
    assert.equal(r.probability,null);
    assert.equal(r.ev,null);
    assert.deepEqual(r.legs,[]);
    const reviewed=analyze({...parsed,confirmed:true},events);
    assert.ok(reviewed.probability>0);
    assert.equal(reviewed.legs.length,2);
  }
  const single=parse('Nico Bell -125\nWager $30');
  assert.equal(analyze(single,events).probability,null);
  assert.equal(analyze({...single,confirmed:true},events).legs.length,1);
});

test('a parlay missing an unsigned prop cannot turn into a single pick',()=>{
  const parsed=parse('Parlay +1000\nRafi Costa +210\nFirst touchdown 125\nWager 30');
  assert.equal(parsed.rows.length,1);
  assert.equal(parsed.declared,0);
  assert.equal(parsed.parlay,true);
  for (const confirmed of [false,true]) {
    const r=analyze({...parsed,confirmed},events);
    assert.equal(r.gross,330);
    assert.equal(r.mismatch,true);
    assert.equal(r.probability,null);
    assert.equal(r.ev,null);
    assert.deepEqual(r.legs,[]);
  }
});

test('a detected count mismatch must be corrected before a separate confirmation',()=>{
  const parsed=parse('3 Leg Parlay\nNico Bell -125\nSeattle Arc +150\nStake $30');
  const wrong=analyze({...parsed,confirmed:true},events);
  assert.ok(wrong.mismatch);
  assert.equal(wrong.probability,null);
  assert.equal(wrong.gross,null);
  assert.deepEqual(wrong.legs,[]);
  parsed.rows.push({name:'North FC',price:'+150'});
  assert.equal(analyze(parsed,events).probability,null);
  const fixed=analyze({...parsed,confirmed:true},events);
  assert.equal(fixed.gross,337.5);
  assert.equal(fixed.legs.length,3);
});
