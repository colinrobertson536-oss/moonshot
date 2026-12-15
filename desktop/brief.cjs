'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

// Fixed filename and a fresh allowlisted record for every row. The renderer
// never supplies a target path, arbitrary file content or a refresh command.
function publish(profile, input) {
  if (!Array.isArray(input?.days) || input.days.length > 365*4) throw new Error('Invalid brief length');
  const seen = new Set();
  const days = input.days.map(({day,strategy,status,netCents}) => {
    if (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day) ||
        !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day ||
        !['high','medium','low','single'].includes(strategy) || seen.has(day+strategy))
      throw new Error('Invalid strategy date');
    seen.add(day+strategy);
    const valid = status==='Lost' ? netCents===-3000 :
      status==='Won' ? Number.isSafeInteger(netCents) && netCents>=0 && netCents<=1997000 :
      (status==='Void'||status==='Open') && netCents===null;
    if (!valid) throw new Error('Invalid paper result');
    return {day,strategy,status,netCents};
  });
  const report = {asOf:new Date().toISOString(),stakeCents:3000,days};
  const tmp=path.join(profile,'strategy-brief-'+randomUUID()+'.tmp');
  fs.writeFileSync(tmp,JSON.stringify(report),{flag:'wx',mode:0o600});
  try { fs.renameSync(tmp,path.join(profile,'strategy-brief.json')); }
  catch (error) { fs.unlinkSync(tmp); throw error; }
}
module.exports={publish};
