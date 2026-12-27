'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {parse, logos} = require('../desktop/logos.cjs');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('pixels')]);
const url = 'https://a.espncdn.com/i/teamlogos/nfl/500/scoreboard/atl.png';
const reply = (body, type = 'image/png', ok = true) => ({ok, headers:{get:() => type}, arrayBuffer:async () => body, body:null});

test('only ESPN team-logo paths are accepted, fetched as small copies', () => {
  assert.equal(parse(url).remote, 'https://a.espncdn.com/combiner/i?img=/i/teamlogos/nfl/500/scoreboard/atl.png&w=64&h=64');
  assert.equal(parse('https://a.espncdn.com/i/teamlogos/ncaa/500/2184.png').file, 'ncaa-2184.png');
  for (const bad of ['https://evil.com/i/teamlogos/nfl/500/atl.png', 'https://a.espncdn.com/i/teamlogos/../500/atl.png',
    'http://a.espncdn.com/i/teamlogos/nfl/500/atl.png', 'https://a.espncdn.com/i/headshots/nfl/500/1.png', 42]) assert.equal(parse(bad), null);
});

test('logos download once, are kept on disk and non-images are refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moon-logos-'));
  const asked = [];
  const send = async remote => { asked.push(remote); return remote.includes('bad') ? reply(Buffer.from('<html>'), 'text/html') : reply(PNG); };
  const bad = 'https://a.espncdn.com/i/teamlogos/nfl/500/bad.png';
  const first = await logos(dir, [url, url, bad, 'https://evil.com/x.png'], send);
  assert.deepEqual(Object.keys(first), [url]);
  assert.match(first[url], /^data:image\/png;base64,/);
  assert.equal(asked.length, 2);
  const again = await logos(dir, [url], async () => { throw new Error('should use disk'); });
  assert.equal(again[url], first[url]);
  await assert.rejects(logos(dir, 'nope', send));
  fs.rmSync(dir, {recursive:true, force:true});
});
