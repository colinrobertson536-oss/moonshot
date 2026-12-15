'use strict';
// Only the application's old, complete three-method comparisons can be
// archived. Neither the directory nor the filename comes from the renderer.
const path=require('node:path');
const fs=require('node:fs/promises');
const {createHash}=require('node:crypto');

async function backup(directory,text){
  if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>4*1024*1024)throw new Error('Invalid archive size');
  const rows=JSON.parse(text);
  if(!Array.isArray(rows)||!rows.length)throw new Error('No comparisons to archive');
  const slots=new Set(),dates=new Set();
  for(const row of rows){
    if(!row||!['ev','medium','high'].includes(row.strategy)||typeof row.cohort!=='string'||
       !/^\d{4}-\d\d-\d\d$/.test(row.cohort)||row.stake!==30||!Number.isFinite(row.gross)||
       !Array.isArray(row.legs)||![2,3].includes(row.legs.length)||!Array.isArray(row.picks)||
       row.picks.length!==row.legs.length||!row.legs.every(l=>l?.id&&l?.start)||
       !Number.isFinite(Date.parse(row.created))||!Number.isFinite(Date.parse(row.priceSnapshot)))throw new Error('Unexpected record');
    slots.add(row.cohort+row.strategy);dates.add(row.cohort);
  }
  if(slots.size!==rows.length||dates.size*3!==rows.length)throw new Error('Incomplete comparison');
  const digest=createHash('sha256').update(text).digest('hex');
  const filename='Moonshot-retired-comparison-'+digest.slice(0,16)+'.json';
  const file=path.join(directory,filename);
  let handle;
  try{handle=await fs.open(file,'wx',0o600);}
  catch(error){if(error.code!=='EEXIST')throw error;}
  if(handle){
    try{await handle.writeFile(text,'utf8');await handle.sync();}
    finally{await handle.close();}
  }
  const info=await fs.lstat(file);
  if(!info.isFile()||info.size!==Buffer.byteLength(text)||await fs.readFile(file,'utf8')!==text)
    throw new Error('Could not verify comparison backup');
  return {digest,filename,count:rows.length};
}
module.exports={backup};
