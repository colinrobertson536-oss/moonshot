// Pack the entire front end, notices and web worker into an offline file.
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto=require('node:crypto');
const root = path.resolve(__dirname,'..');
const read = file => fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');
const asset = file => fs.readFileSync(path.join(root,'src',file)).toString('base64');
const odds = read('src/odds.js');
const ocr = require('./ocr.cjs');
const worker = [odds,read('src/engine.js'),read('src/history.js'),read('src/worker.js')].join('\n');
const peer = read('node_modules/peerjs/dist/peerjs.min.js').split('//# sourceMappingURL=')[0];
const script = [peer, odds, 'const workerSource='+JSON.stringify(worker)+';',
  read('src/room-codec.js'), read('src/rooms.js'), read('src/hosted.js'), read('src/stake.js'), read('src/pricing.js'),
  read('src/schedule.js'), read('src/mix.js'), read('src/preferences.js'), read('src/startup.js'),
  read('src/scoreboard.js'),read('src/ticket-legs.js'),read('src/sport-tag.js'),read('src/team-logos.js'),read('src/results.js'),read('src/tracker-import.js'),read('src/tracker.js'),
  read('src/paper-screen.js'),read('src/paper-view.js'),read('src/weekend.js'),read('src/weekend-board.js'),read('src/weekend-view.js'),
  read('src/strategy-markets.js'),read('src/strategies.js'),read('src/brief.js'),read('src/daily.js'),read('src/strategies-view.js'),read('src/retire.js'),
  ocr(), read('src/draft.js'), read('src/picks.js'), read('src/free-odds.js'), read('src/both-odds.js'), read('src/book-logos.js'), read('src/same-bet.js'), read('src/tonight.js'), read('src/degen.js'), read('src/slip.js'), read('src/tail.js'), read('src/app.js')].join('\n').replace(/<\/script/gi,'<\\/script');
const hash = crypto.createHash('sha256').update(script,'utf8').digest('base64');
const styles = ['main','draft','picks','slip','mix','tracker','paper','weekend','strategies','tonight'].map(f=>read('src/'+f+'.css')).join('\n').replace('INTERDATA',asset('assets/inter.woff2')).replace('LUNARDATA',asset('assets/lunar.webp'));
const brand = 'data:image/svg+xml;base64,'+Buffer.from(read('src/brand.svg')).toString('base64');
const packages = ['peerjs','sdp','eventemitter3','webrtc-adapter','peerjs-js-binarypack','@msgpack/msgpack'];
const notices = ['Inter','Lucide'].map(x=>read('src/assets/'+x+'-LICENSE.txt'))
  .concat(ocr.notices())
  .concat(packages.map(name=>name+'\n'+read('node_modules/'+name+'/LICENSE'+(name==='webrtc-adapter'?'.md':''))))
  .join('\n\n').replaceAll('&','&amp;').replaceAll('<','&lt;');
const html = read('src/index.html').replaceAll('@@brand@@',()=>brand)
  .replace('@@hash@@',()=>hash).replace('@@icons@@',()=>read('src/assets/icons.svg'))
  .replace('@@notices@@',()=>notices).replace('@@css@@',()=>styles).replace('@@js@@',()=>script);
fs.mkdirSync(path.join(root,'dist'),{recursive:true});
fs.writeFileSync(path.join(root,'dist','Moonshot.html'),html);
console.log('Built dist/Moonshot.html ('+Buffer.byteLength(html)+' bytes)');
