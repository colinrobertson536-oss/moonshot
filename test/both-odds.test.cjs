'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../src/both-odds.js');
require('../src/book-logos.js');
const {domainFor} = require('../desktop/book-logos.cjs');

test('both sources show side by side; a book ESPN has is not repeated', () => {
  const espn = [{id: 'e1', sportKey: 'basketball_nba', start: '2026-12-27T01:00:00Z', outcomes: ['LA Clippers', 'Memphis Grizzlies'], odds: {DraftKings: [4.1, 1.25]}}];
  const api = [{id: 'a1', sportKey: 'basketball_nba', start: '2026-12-27T01:00:00Z', outcomes: ['Los Angeles Clippers', 'Memphis Grizzlies'], odds: {DraftKings: [4, 1.25], FanDuel: [4.4, 1.22]}},
    {id: 'a2', sportKey: 'basketball_nba', start: '2026-12-27T02:00:00Z', outcomes: ['X', 'Y'], odds: {DraftKings: [2, 1.8]}}];
  const out = MoonBothOdds.combine(espn, api);
  assert.deepEqual(out.map(e => e.id), ['e1', 'a1']);
  assert.deepEqual(Object.keys(out[1].odds), ['FanDuel']);
  assert.deepEqual(Object.keys(api[0].odds), ['DraftKings', 'FanDuel']);
  assert.deepEqual(MoonBothOdds.combine(espn, null), espn);
});

test('only leagues ESPN has games in soon, and the API lists, are requested', () => {
  const now = Date.parse('2026-12-26T20:00:00Z');
  const espn = [{sportKey: 'basketball_nba', start: '2026-12-27T01:00:00Z'}, {sportKey: 'icehockey_nhl', start: '2026-12-27T01:00:00Z'},
    {sportKey: 'americanfootball_nfl', start: '2027-01-02T01:00:00Z'}, {sportKey: 'soccer_x', start: '2026-12-27T01:00:00Z'}];
  assert.deepEqual(MoonBothOdds.leagues(espn, [{key: 'basketball_nba'}, {key: 'icehockey_nhl'}, {key: 'americanfootball_nfl'}], now), ['basketball_nba', 'icehockey_nhl']);
});

test('book badges show the name, with initials until the logo arrives', () => {
  const html = MoonBooks.html('DraftKings');
  assert.match(html, /<b>DraftKings<\/b>/);
  assert.match(html, />D</);
  assert.equal(MoonBooks.initials('BetOnline.ag'), 'BA');
  assert.equal(MoonBooks.html(''), '');
});

test('logos are only fetched for known sportsbook sites', () => {
  assert.equal(domainFor('DraftKings'), 'draftkings.com');
  assert.equal(domainFor('Hard Rock Bet'), 'hardrock.bet');
  assert.equal(domainFor('ESPN BET'), 'thescore.bet');
  assert.equal(domainFor('evil.example'), null);
});

test('WNBA, women\'s college, cricket and volleyball are always asked for when active', () => {
  const now = Date.parse('2026-12-26T20:00:00Z');
  const catalog = [{key: 'basketball_nba'}, {key: 'basketball_wncaab'}, {key: 'cricket_big_bash'}, {key: 'cricket_test_match'}, {key: 'golf_masters'}];
  assert.deepEqual(MoonBothOdds.leagues([{sportKey: 'basketball_nba', start: '2026-12-27T01:00:00Z'}], catalog, now),
    ['basketball_nba', 'basketball_wncaab', 'cricket_big_bash', 'cricket_test_match']);
});
