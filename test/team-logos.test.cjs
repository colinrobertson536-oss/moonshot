'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const memory = new Map();
globalThis.localStorage = {getItem:k => memory.get(k) ?? null, setItem:(k, v) => memory.set(k, v)};
const requested = [];
globalThis.moonLogos = async urls => { requested.push(...urls); return Object.fromEntries(urls.map(u => [u, 'data:image/png;base64,AAAA'])); };
require('../src/scoreboard.js');
require('../src/team-logos.js');
const board = {events:[{competitions:[{competitors:[
  {team:{displayName:'Atlanta Falcons', logo:'https://a.espncdn.com/i/teamlogos/nfl/500/scoreboard/atl.png'}},
  {team:{displayName:'Tampa Bay Buccaneers', logo:'https://evil.example/tb.png'}}]}]}]};

test('logos are learned for the whole board and shown next to matching names', async () => {
  let updates = 0;
  MoonLogos.onUpdate(() => updates++);
  MoonLogos.learn('americanfootball_nfl', board);
  assert.equal(MoonLogos.img('americanfootball_nfl', 'Atlanta Falcons'), '');
  await new Promise(r => setTimeout(r, 400));
  assert.deepEqual(requested, ['https://a.espncdn.com/i/teamlogos/nfl/500/scoreboard/atl.png']);
  assert.equal(updates, 1);
  assert.match(MoonLogos.img('americanfootball_nfl', 'Atlanta Falcons'), /<img class="tm-logo" src="data:image\/png;base64,AAAA"/);
  assert.equal(MoonLogos.img('americanfootball_nfl', 'Tampa Bay Buccaneers'), '');
  assert.equal(MoonLogos.img('americanfootball_ncaaf', 'Atlanta Falcons'), '');
  assert.match(memory.get('moonshot.logos.v1'), /atl\.png/);
});
