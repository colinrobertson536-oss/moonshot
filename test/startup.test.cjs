'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/odds.js');
require('../src/preferences.js');
require('../src/startup.js');
const { load } = MoonStartup;
const settings = {leagues:['basketball_ncaab','mma_mixed_martial_arts','americanfootball_nfl','americanfootball_ncaaf'], region:'us'};
const catalog = settings.leagues.map(key => ({key}));
const result = {events:[{id:1}], warnings:['one incomplete market'], remaining:0};
const unexpected = () => assert.fail('Unexpected request');

test('no key, no leagues or cancellation before startup skips both requests', async () => {
  const provider = {catalog:unexpected,live:unexpected};
  assert.equal(await load('',settings,{provider}), null);
  assert.equal(await load('test',{...settings,leagues:[]},{provider}), null);
  assert.equal(await load('test',settings,{provider,signal:AbortSignal.abort()}), null);
});

test('load only saved active leagues in one batch with the selected regions', async () => {
  const calls = [];
  const rows = [catalog[2],{key:'extra'},catalog[0]];
  const provider = {
    catalog: async () => {calls.push('catalog');return rows;},
    live: async (key,ids,regions) => {calls.push({ids,regions});return result;}
  };
  const prices = await load('test',{...settings,region:'us,us2'},{provider,onCatalog:rows=>calls.push(rows)});
  assert.deepEqual(calls, ['catalog',rows,{ids:[settings.leagues[0],settings.leagues[2]],regions:['us','us2']}]);
  assert.deepEqual(prices.missing,[settings.leagues[1],settings.leagues[3]]);
  assert.deepEqual(prices.events,result.events);
  assert.deepEqual(prices.warnings,result.warnings);
  assert.equal(prices.remaining,0);
  assert.equal(settings.leagues.length,4);
});

test('inactive choices or no upcoming lines keep the board empty with a useful message', async () => {
  await assert.rejects(load('test',settings,{provider:{catalog:async()=>[],live:unexpected}}),/still saved/i);
  const provider = {catalog:async()=>catalog,live:async()=>({events:[],warnings:['No prices today']})};
  await assert.rejects(load('test',settings,{provider}),/No prices today/);
});

test('no automatic retry after a catalog or pricing failure', async () => {
  for(const phase of ['catalog','live']){
    let calls = 0;
    const provider = {catalog:async()=>catalog,live:unexpected};
    provider[phase] = async()=>{calls++;throw new Error('Offline');};
    await assert.rejects(load('test',settings,{provider}),/Offline/);
    assert.equal(calls,1);
  }
});

test('an MMA-only board can show why scheduled bouts have no eligible quotes', async () => {
  const mmaCoverage = {rows:[],failed:false};
  const provider = {catalog:async()=>[catalog[1]],live:async()=>({events:[],warnings:['No prices'],mmaCoverage})};
  const board = await load('test',settings,{provider});
  assert.deepEqual(board.events,[]);
  assert.deepEqual(board.active,['mma_mixed_martial_arts']);
  assert.equal(board.mmaCoverage,mmaCoverage);
  mmaCoverage.failed = true;
  await assert.rejects(load('test',settings,{provider}),/No prices/);
});

test('switching sources discards delayed catalog and odds responses', async () => {
  for(const phase of ['catalog','live']){
    const controller = new AbortController();
    const provider = {catalog:async()=>catalog,live:unexpected};
    provider[phase] = async()=>{controller.abort();return phase==='catalog'?catalog:result;};
    assert.equal(await load('test',settings,{provider,signal:controller.signal}),null);
  }
});

test('stop cancels queued league requests beyond the first three workers',async t=>{
  t.after(()=>{delete globalThis.moonFetch;});
  const controller = new AbortController();
  let calls=0;
  globalThis.moonFetch = async () => {
    calls++;
    if(calls===3)controller.abort();
    return {ok:true,status:200,data:[]};
  };
  await assert.rejects(MoonOdds.live('test',settings.leagues,['us'],{signal:controller.signal}),/cancelled/);
  assert.equal(calls,3);
});
