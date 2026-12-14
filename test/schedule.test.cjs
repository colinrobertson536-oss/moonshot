'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/schedule.js');
const {group, label, day, dallasDay, cardAvailable, dallas, bouts, coverage} = globalThis.MoonSchedule;

test('groups provider categories and keeps unrelated leagues distinct', () => {
  for (const [sport, league, key, text] of [
    ['Basketball', 'NCAAB', 'ncaab', 'College basketball'],
    ['Basketball', 'WNCAAB', 'ncaab', 'College basketball'],
    ['Basketball', 'NCAA Women’s Basketball', 'ncaab', 'College basketball'],
    ['Basketball', 'NCAAW', 'ncaab', 'College basketball'],
    ['Mixed Martial Arts', 'UFC', 'mma', 'UFC / MMA'],
    ['MMA', 'Fight Night', 'mma', 'UFC / MMA'],
    ['American Football', 'NFL', 'nfl', 'NFL'],
    ['American Football', 'americanfootball_ncaaf', 'ncaaf', 'College football'],
    ['Football', 'NCAA', 'ncaaf', 'College football'],
    ['Basketball', 'WNBA', 'other:Basketball|WNBA', 'WNBA'],
    ['Hockey', 'NCAA', 'other:Hockey|NCAA', 'NCAA']
  ]) {
    assert.equal(group({sport, league}), key);
    assert.equal(label({sport, league}), text);
  }
});

test('date picker uses device-local days on either side of midnight', () => {
  const midnight = new Date(2027, 0, 17).getTime();
  assert.equal(day({start: new Date(midnight - 1).toISOString()}), '2027-01-16');
  assert.equal(day({start: new Date(midnight).toISOString()}), '2027-01-17');
  assert.equal(day({start: 'bad'}), '');
  assert.equal(day({}), '');
});

test('Dallas day includes the full CST Saturday and the card expires exactly at local midnight', t => {
  const start = Date.UTC(2027, 0, 16, 6), end = Date.UTC(2027, 0, 17, 6);
  const row = time => ({sport: 'Basketball', start: new Date(time).toISOString()});
  assert.equal(dallasDay(row(start - 1)), false);
  assert.equal(dallasDay(row(start)), true);
  assert.equal(dallasDay(row(end - 1)), true);
  assert.equal(dallasDay(row(end)), false);
  assert.equal(dallasDay({start: 'invalid'}), false);
  assert.equal(cardAvailable(start - 1), true);
  assert.equal(cardAvailable(end - 1), true);
  assert.equal(cardAvailable(end), false);
  t.mock.method(Date, 'now', () => end + 1000);
  assert.equal(cardAvailable(), false);
});

test('only complete UFC Dallas pairings match, independent of order, accents and known names', () => {
  const fight = (...outcomes) => ({sport: 'Mixed Martial Arts', start: '2027-01-17T01:00:00Z', outcomes});
  assert.equal(dallas(fight('Yair Rodríguez', 'Steve Garcia')), true);
  assert.equal(dallas(fight('STEVE GARCIA', '  Yair   Rodriguez  ')), true);
  assert.equal(dallas(fight('Roberto Soldic', 'Daniel Rodríguez')), true);
  assert.equal(dallas(fight('Gökhan Sarıçam', 'Steven Asplund')), true);
  assert.equal(dallas(fight('Marquel Mederos', 'Carlos Diego Ferreira')), true);
  assert.equal(dallas(fight('Diego Ferreira', 'MarQuel Mederos')), true);
  assert.equal(dallas(fight('Daniel Rodriguez', 'Steve Garcia')), false);
  assert.equal(dallas(fight('Rodriguez', 'Garcia')), false);
  assert.equal(dallas(fight('Yair Rodriguez', 'Steve Garcia', 'Draw')), false);
  const headline = fight('Yair Rodriguez', 'Steve Garcia');
  assert.equal(dallas({...headline, sport: 'Boxing'}), false);
  assert.equal(dallas({...headline, start: '2027-01-17T06:00:00Z'}), false);
  assert.equal(dallas({...headline, outcomes: null}), false);
});

const before = Date.parse('2026-12-13T12:00:00Z');
const start = '2027-01-17T02:00:00Z';
const fight = (index, overrides = {}) => ({
  id: String(index), sport: 'MMA', start, outcomes: [...bouts[index]], odds: {A: [1.8, 2.1]}, ...overrides
});

test('the immutable Dallas lineup is visible with no quoted odds', () => {
  assert.equal(bouts.length, 13);
  assert.ok(Object.isFrozen(bouts) && bouts.every(Object.isFrozen));
  assert.deepEqual(bouts[0], ['Yair Rodriguez', 'Steve Garcia']);
  assert.deepEqual(bouts.at(-1), ['Sam Hughes', 'Karolina Kowalkiewicz']);
  assert.deepEqual(coverage([], [], null, before), bouts.map(names => ({names,state:'absent',event:null})));
  const matches = bouts.map((_, i) => fight(i));
  const rows = coverage([...matches].reverse(), ['A'], null, before);
  rows.forEach((row, i) => {
    assert.equal(row.state, 'priced');
    assert.strictEqual(row.event, matches[i]);
    assert.strictEqual(row.names, bouts[i]);
  });
});

test('card coverage matches full names with punctuation and accents, never partial names or other sports', () => {
  const headline = fight(0, {outcomes:["St’eve  Garcia.", 'YAIR–RODRÍGUEZ']});
  const other = [
    fight(0, {sport:'Boxing'}),
    fight(0, {outcomes:['Rodriguez', 'Garcia']}),
    fight(0, {outcomes:['Yair Rodriguez', 'Roberto Soldić']}),
    fight(0, {outcomes:null}), fight(0, {start:'bad'})
  ];
  assert.equal(dallas(headline),true);
  assert.ok(coverage(other, ['A'], null, before).every(row => row.state === 'absent'));
  assert.strictEqual(coverage([...other, headline], ['A'], null, before)[0].event, headline);
});

test('filtered, inconsistent, three-way, incomplete and started prices cannot produce a pick', () => {
  const staleDate = fight(1, {start:'2027-01-16T02:00:00Z'});
  const rows = coverage([
    fight(0,{odds:{B:[1.6,2.2]}}), staleDate,
    fight(2, {outcomes:[...bouts[2],'Draw'], odds:{A:[1.6,2.2,4]}}),
    fight(3, {odds:{A:[1.8]}}), fight(4, {start:'2027-01-16T22:00:00Z'}),
    fight(5, {odds:{A:[null,2]}}), fight(6, {odds:{}}), fight(7), fight(7,{id:'duplicate'})
  ], ['A'], null, Date.parse('2027-01-16T22:00:00Z'));
  assert.deepEqual(rows.slice(0,8).map(row=>row.state),
    ['filtered','conflict','threeway','incomplete','started','incomplete','incomplete','conflict']);
  assert.ok(rows.every(row=>row.event===null));
  const valid = fight(1);
  assert.equal(coverage([valid],[],null,before)[1].state,'filtered');
  assert.strictEqual(coverage([valid, valid, staleDate],undefined,null,before)[1].event,valid);
});

test('diagnostics explain rejected markets and never invent or override an eligible price', () => {
  const rows = ['stale','unsupported','incomplete','priced','stale'].map((state,i)=>({
    state, start, outcomes:bouts[i]
  }));
  rows.push({state:'stale', start:'2027-02-01T14:00:00Z', outcomes:bouts[5]});
  const valid = fight(4);
  const result = coverage([valid], ['A'], {rows, failed:false}, before);
  assert.deepEqual(result.slice(0,6).map(r=>r.state),
    ['stale','unsupported','incomplete','absent','priced','conflict']);
  assert.strictEqual(result[4].event,valid);
  assert.ok(result.every(row=>row.event===null||row.event===valid));
});
