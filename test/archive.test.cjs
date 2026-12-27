'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {backup}=require('../desktop/archive.cjs');
require('../src/retire.js');
const key='moonshot.strategies.v1';
const rows=['2026-12-19','2026-12-20'].flatMap(cohort=>['ev','medium','high'].map(strategy=>({
  strategy,cohort,gross:100,stake:30,created:'2026-12-14T23:00:00Z',priceSnapshot:'2026-12-14T22:30:00Z',
  legs:[{id:'a',start:cohort+'T17:00:00Z'},{id:'b',start:cohort+'T19:00:00Z'}],picks:['A','B']
})));
const text=JSON.stringify(rows);
function setup(){
  const map=new Map([[key,text],['moonshot.risk.v1','current comparison'],['moonshot.paper.v1','tracker'],['prefs','enabled']]);
  return {map,getItem:k=>map.get(k)??null,removeItem:k=>map.delete(k)};
}
async function temp(t){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'moonshot-check-'));
  t.after(async()=>{
    for(const name of await fs.readdir(directory))if(/^Moonshot-retired-comparison-[0-9a-f]{16}\.json$/.test(name))
      await fs.unlink(path.join(directory,name));
    await fs.rmdir(directory);
  });
  return directory;
}
test('retirement verifies the exact six before clearing only the old key and is safe to retry',async t=>{
  const directory=await temp(t),store=setup();
  const write=s=>backup(directory,s);
  const original=await write(text);
  assert.equal(await MoonRetire.move(store,write),6);
  assert.deepEqual([...store.map.values()],['current comparison','tracker','enabled']);
  assert.equal(await MoonRetire.move(store,write),0);
  assert.deepEqual(await fs.readdir(directory),[original.filename]);
  assert.equal(await fs.readFile(path.join(directory,original.filename),'utf8'),text);
  assert.deepEqual(await write(text),original);
});
test('disk errors, verification failures, wrong ledger, or concurrent edits never clear active storage',async t=>{
  const directory=await temp(t),store=setup();
  const file=path.join(directory,(await backup(directory,text)).filename);
  await fs.writeFile(file,'bad');
  for(const fn of [s=>backup(directory,s),async()=>({count:6,digest:'bad'}),async()=>{throw Error('disk full');}]){
    await assert.rejects(MoonRetire.move(store,fn));assert.equal(store.getItem(key),text);
  }
  assert.equal(await fs.readFile(file,'utf8'),'bad');
  assert.equal(await MoonRetire.move(store,null),0);assert.equal(store.getItem(key),text);
  await assert.rejects(backup(directory,JSON.stringify(rows.slice(1))));
  await assert.rejects(backup(directory,JSON.stringify(rows.map(r=>({...r,strategy:'low'})))));
  await assert.rejects(MoonRetire.move(store,async s=>{
    store.map.set(key,'newer');return {count:6,digest:require('node:crypto').createHash('sha256').update(s).digest('hex')};
  }));
  assert.equal(store.getItem(key),'newer');
});
