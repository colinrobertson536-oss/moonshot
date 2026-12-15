'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/ticket-legs.js');
const {sportKey, fromEvent, legacy} = globalThis.MoonTicketLegs;
const start = '2026-12-14T01:30:00.000Z';
const game = {id:'game-a', league:'NCAAB', start, outcomes:['Alpha', 'Beta']};

test('new legs save an independent snapshot of only the fields needed for matching', () => {
  const event = {...game, outcomes:[...game.outcomes], odds:{Book:[1.9, 1.9]}, privateField:'unused'};
  const leg = fromEvent(event, 1);
  event.outcomes.reverse();
  assert.deepEqual(leg, {sportKey:'basketball_ncaab', id:'game-a', start, outcomes:['Alpha', 'Beta'], index:1});
  assert.deepEqual(fromEvent({...game, sportKey:'soccer_epl', outcomes:['Alpha','Beta','Draw']}, 2), {
    sportKey:'soccer_epl', id:'game-a', start, outcomes:['Alpha','Beta','Draw'], index:2
  });
});

test('reject invalid leg references rather than guessing a participant or date', () => {
  for (const index of [-1, 2, '0', null, NaN]) assert.equal(fromEvent(game, index), null);
  for (const change of [
    {id:''}, {sportKey:'../NFL'}, {start:'2026-12-14'}, {start:'garbage'},
    {outcomes:['Alpha','alpha']}, {outcomes:['Draw','A']}, {outcomes:['Alpha','Beta','Other']},
    {outcomes:new Array(2)}, {outcomes:[]}, {outcomes:['Alpha', null]}
  ]) assert.equal(fromEvent({...game,...change}, 0), null);
  assert.equal(fromEvent(null, 0), null);
});

test('old room titles map to exact leagues, keeping women’s college basketball separate', () => {
  for (const [league, expected] of [
    ['NCAAB','basketball_ncaab'], ['WNCAAB','basketball_wncaab'], ['MMA','mma_mixed_martial_arts'],
    ['NFL','americanfootball_nfl'], ['NCAAF','americanfootball_ncaaf'], ['NBA','basketball_nba'],
    ['WNBA','basketball_wnba'], ['MLB','baseball_mlb'], ['NHL','icehockey_nhl'],
    ['basketball wncaab','basketball_wncaab'], ['College basketball (W)','basketball_wncaab']
  ]) assert.equal(sportKey({league,group:'ncaab'}), expected);
  assert.equal(sportKey({group:'ncaaf'}), 'americanfootball_ncaaf');
  assert.equal(sportKey({sportKey:'basketball_wncaab',league:'NCAAB'}), 'basketball_wncaab');
  assert.equal(sportKey({league:'NFL Preseason',group:'nfl'}), null);
  assert.equal(sportKey({league:'NCAAB championship winner'}), null);
  assert.equal(sportKey({league:'constructor'}), null);
});

test('legacy v1.0–1.3 picks recover only candidate matchups and never invent start times', () => {
  const picks = [
    'NCAAB · Alpha (OH) (Beta vs Alpha (OH)) −1,200 · Favorite',
    'WNCAAB · Alpha (Alpha vs Beta) +220',
    'MMA · Brían O’Neal (Brían O’Neal vs Marc Diaz) 1.67 · Even matchup'
  ];
  const record = {source:'Room odds',created:start,picks};
  const legs = legacy(record);
  assert.deepEqual(legs, [
    {sportKey:'basketball_ncaab',id:'',start:null,outcomes:['Beta','Alpha (OH)'],index:1,legacy:true},
    {sportKey:'basketball_wncaab',id:'',start:null,outcomes:['Alpha','Beta'],index:0,legacy:true},
    {sportKey:'mma_mixed_martial_arts',id:'',start:null,outcomes:['Brían O’Neal','Marc Diaz'],index:0,legacy:true}
  ]);
  for (const source of ['Live odds','Hosted odds']) assert.deepEqual(legacy({...record,source}), legs);
  assert.deepEqual(legacy({...record,source:'Imported odds'}), [null,null,null]);
});

test('ambiguous or incomplete saved picks retain their positions for manual review', () => {
  const picks = [
    'NFL · A (A vs B) +200', 'NFL · B (B vs A) −200',
    'NFL · Unknown (A vs B) −150', 'NBA · A (A vs A) −150',
    'NCAAB · A (OH) (B vs A) −150', 'MMA · A (A vs B vs C) +100',
    'Unknown · A (A vs B) −150', 'NCAAF · A (A vs B) bad price', null,
    'NCAAB · A (A vs C) −150 · Favorite'
  ];
  const legs = legacy({picks});
  assert.deepEqual(legs.slice(0,-1), Array(picks.length-1).fill(null));
  assert.equal(legs.at(-1).index, 0);
  assert.deepEqual(legacy({}), []);
});
