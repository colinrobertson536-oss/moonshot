'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const {publish}=require('../desktop/brief.cjs');
test('only validated paper outcome fields can reach the local report',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'brief-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const read=()=>JSON.parse(fs.readFileSync(path.join(dir,'strategy-brief.json'),'utf8'));
  const one={day:'2026-12-14',strategy:'single',status:'Open',netCents:null};
  publish(dir,{days:[{...one,privateNote:'private',book:'book'}],other:'private'});
  assert.deepEqual(read().days,[one]);
  for(const extra of [{day:'2026-02-30'},{strategy:'invalid'},{netCents:0},{status:'Won',netCents:-1},{status:'Lost',netCents:50}]){
    assert.throws(()=>publish(dir,{days:[{...one,...extra}]}));
  }
  assert.throws(()=>publish(dir,{days:[one,one]}));
  assert.throws(()=>publish(dir,{days:Array(1461)}));
  assert.deepEqual(read().days,[one]);
  const lost={...one,status:'Lost',netCents:-3000};
  publish(dir,{days:[lost]});
  assert.deepEqual(read().days,[lost]);
  assert.deepEqual(fs.readdirSync(dir),['strategy-brief.json']);
});
