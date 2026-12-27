'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../src/ticket-legs.js');
require('../src/sport-tag.js');
const {info, html} = MoonSportTag;
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

test('college is told apart from the pro league of the same sport', () => {
  assert.deepEqual([info('americanfootball_nfl').league, info('americanfootball_nfl').college, info('americanfootball_nfl').icon], ['NFL', false, '🏈']);
  assert.deepEqual([info('americanfootball_ncaaf').league, info('americanfootball_ncaaf').college], ['NCAAF', true]);
  assert.equal(info('basketball_nba').college, false);
  assert.equal(info('basketball_ncaab').college, true);
  assert.equal(info('basketball_wncaab').women, true);
  assert.equal(info('basketball_wnba').college, false);
});

test('icons cover every sport the app loads, from keys, events or league titles', () => {
  assert.equal(info('icehockey_nhl').icon, '🏒');
  assert.equal(info('baseball_mlb').icon, '⚾');
  assert.equal(info('soccer_epl').icon, '⚽');
  assert.equal(info('mma_mixed_martial_arts').icon, '🥊');
  assert.equal(info({sportKey:'soccer_spain_la_liga', league:'La Liga'}).league, 'La Liga');
  assert.equal(info('NCAAF').college, true);
  assert.equal(info('NCAAF').icon, '🏈');
  assert.equal(info('NFL').college, false);
  assert.equal(info('Something new').icon, '🎯');
});

test('the tag marks college and escapes league text', () => {
  assert.match(html('americanfootball_ncaaf', esc), /sp-college.*NCAAF.*College/);
  assert.doesNotMatch(html('americanfootball_nfl', esc), /sp-college|College/);
  assert.doesNotMatch(html({league:'<b>x</b>'}, esc), /<b>/);
});
