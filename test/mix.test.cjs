'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/schedule.js');
require('../src/mix.js');
const {select, commonBook} = globalThis.MoonMix;
const now = Date.parse('2026-12-13T16:00:00Z');
const bout = {id: 1, sport: 'MMA', start: '2027-01-17T02:00:00Z', outcomes: ['Steve Garcia', 'Yair Rodríguez']};
const game = {id: 2, sport: 'Basketball', league: 'NCAAB', start: '2027-01-16T19:00:00Z'};
const earlier = {...game, id: 3, start: '2026-12-14T16:00:00Z'};
const events = [bout, game, earlier, {...bout, id: 4, outcomes: ['One', 'Two']},
  {...bout, id: 5, start: '2027-01-18T02:00:00Z'}, {...game, id: 6, sport:'Football', league:'NFL'}];
const options = {groups:['mma','ncaab'], card:true};
const ids = result => result.events.map(e => e.id);

test('the Dallas mix keeps all future hoops and filters out unrelated promotions and changed dates', () => {
  const result = select(events, options, now);
  assert.deepEqual(ids(result), [1,2,3]);
  assert.deepEqual(result.requiredGroups, ['mma','ncaab']);
  assert.equal(result.counts.get('nfl'), 1);
  assert.equal(result.counts.get('mma'), 1);
  assert.deepEqual(ids(select(events, {...options, period:'dallas'}, now)), [1,2]);
  assert.equal(bout.group, undefined);
});
test('missing prices stay required after a refresh, unless explicitly pooling leagues', () => {
  const missing = select([game], options, now);
  assert.deepEqual(missing.missing, ['mma']);
  assert.deepEqual(missing.requiredGroups, ['mma','ncaab']);
  const pooled = select(events, {...options, requireAll:false}, now);
  assert.deepEqual(pooled.requiredGroups, []);
  assert.deepEqual(ids(pooled), [1,2,3]);
});
test('rolling windows omit started events and invalid dates, and include the upper limit', () => {
  const rows = [now, now - 100, now + 86400000, now + 86400001, now + 7 * 86400000, 'invalid'].map((start,id) => ({...game,start,id}));
  assert.deepEqual(ids(select(rows, {period:'24h'}, now)), [2]);
  assert.deepEqual(ids(select(rows, {period:'week'}, now)), [2,3,4]);
  assert.deepEqual(ids(select(rows, {period:'import'}, now)), [0,1,2,3,4]);
});
test('local calendar ranges are inclusive even across midnight', () => {
  const rows = ['2027-01-15T23:59:59','2027-01-16T00:00:00','2027-01-16T23:59:59','2027-01-17T00:00:00']
    .map((start,id) => ({...game,start,id}));
  const range = {period:'dates',from:'2027-01-16',to:'2027-01-16'};
  assert.deepEqual(ids(select(rows, range, now)), [1,2]);
  assert.deepEqual(ids(select(rows, {...range,to:''}, now)), [1,2,3]);
  assert.deepEqual(ids(select(rows, {...range,from:''}, now)), [0,1,2]);
});
test('book coverage considers the selected books only', () => {
  const {events:rows,requiredGroups} = select([{...game,odds:{A:[],C:[]}},{...bout,odds:{B:[],C:[]}}], options, now);
  assert.equal(commonBook(rows,requiredGroups,['A','B']),false);
  assert.equal(commonBook(rows,requiredGroups,['A','B','C']),true);
  assert.equal(commonBook(rows,[],['A','B']),true);
});

test('Today includes remaining local starts and excludes tomorrow even within 24 hours',()=>{
  const noon = new Date(2027,0,16,12).getTime();
  const rows = [noon, new Date(2027,0,16,23,59).getTime(), new Date(2027,0,17).getTime()]
    .map((start,id)=>({...game,id,start}));
  assert.deepEqual(ids(select(rows,{period:'today'},noon)),[1]);
  assert.deepEqual(ids(select(rows,{period:'24h'},noon)),[1,2]);
});
test('a same-day option needs different events, all required sports, and one book',()=>{
  const a={...game,id:1,group:'ncaab',odds:{A:[],B:[]}};
  const b={...game,id:2,group:'mma',odds:{B:[]}};
  const covers=(rows,books)=>MoonMix.sameDayBook(rows,['ncaab','mma'],books);
  assert.equal(covers([a,b],['B']),true);
  assert.equal(covers([a,b],['A']),false);
  assert.equal(covers([a,{...b,start:'2027-01-19T01:00Z'}],['A','B']),false);
  assert.equal(covers([a,{...b,id:a.id}],['B']),false);
});
