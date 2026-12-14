'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/schedule.js');
const {group, label, day, dallasDay, cardAvailable, dallas} = globalThis.MoonSchedule;

test('groups provider categories and keeps unrelated leagues distinct', () => {
  for (const [sport, league, key, text] of [
    ['Basketball', 'NCAAB', 'ncaab', 'College basketball'],
    ['Basketball', 'WNCAAB', 'ncaab', 'College basketball'],
    ['Basketball', 'NCAA Women’s Basketball', 'ncaab', 'College basketball'],
    ['Basketball', 'NCAAW', 'ncaab', 'College basketball'],
    ['Mixed Martial Arts', 'UFC', 'mma', 'UFC / MMA'],
    ['MMA', 'Fight Night', 'mma', 'UFC / MMA'],
    ['American Football', 'NFL', 'nfl', 'NFL'],
    ['American Football', 'americanfootball_ncaaf', 'ncaaf', 'College football'],
    ['Football', 'NCAA', 'ncaaf', 'College football'],
    ['Basketball', 'WNBA', 'other:Basketball|WNBA', 'WNBA'],
    ['Hockey', 'NCAA', 'other:Hockey|NCAA', 'NCAA']
  ]) {
    assert.equal(group({sport, league}), key);
    assert.equal(label({sport, league}), text);
  }
});

test('date picker uses device-local days on either side of midnight', () => {
  const midnight = new Date(2027, 0, 17).getTime();
  assert.equal(day({start: new Date(midnight - 1).toISOString()}), '2027-01-16');
  assert.equal(day({start: new Date(midnight).toISOString()}), '2027-01-17');
  assert.equal(day({start: 'bad'}), '');
  assert.equal(day({}), '');
});

test('Dallas day includes the full CST Saturday and the card expires exactly at local midnight', t => {
  const start = Date.UTC(2027, 0, 16, 6), end = Date.UTC(2027, 0, 17, 6);
  const row = time => ({sport: 'Basketball', start: new Date(time).toISOString()});
  assert.equal(dallasDay(row(start - 1)), false);
  assert.equal(dallasDay(row(start)), true);
  assert.equal(dallasDay(row(end - 1)), true);
  assert.equal(dallasDay(row(end)), false);
  assert.equal(dallasDay({start: 'invalid'}), false);
  assert.equal(cardAvailable(start - 1), true);
  assert.equal(cardAvailable(end - 1), true);
  assert.equal(cardAvailable(end), false);
  t.mock.method(Date, 'now', () => end + 1000);
  assert.equal(cardAvailable(), false);
});

test('only complete UFC Dallas pairings match, independent of order, accents and known names', () => {
  const fight = (...outcomes) => ({sport: 'Mixed Martial Arts', start: '2027-01-17T01:00:00Z', outcomes});
  assert.equal(dallas(fight('Yair Rodríguez', 'Steve Garcia')), true);
  assert.equal(dallas(fight('STEVE GARCIA', '  Yair   Rodriguez  ')), true);
  assert.equal(dallas(fight('Roberto Soldic', 'Daniel Rodríguez')), true);
  assert.equal(dallas(fight('Gökhan Sarıçam', 'Steven Asplund')), true);
  assert.equal(dallas(fight('Marquel Mederos', 'Carlos Diego Ferreira')), true);
  assert.equal(dallas(fight('Diego Ferreira', 'MarQuel Mederos')), true);
  assert.equal(dallas(fight('Daniel Rodriguez', 'Steve Garcia')), false);
  assert.equal(dallas(fight('Rodriguez', 'Garcia')), false);
  assert.equal(dallas(fight('Yair Rodriguez', 'Steve Garcia', 'Draw')), false);
  const headline = fight('Yair Rodriguez', 'Steve Garcia');
  assert.equal(dallas({...headline, sport: 'Boxing'}), false);
  assert.equal(dallas({...headline, start: '2027-01-17T06:00:00Z'}), false);
  assert.equal(dallas({...headline, outcomes: null}), false);
});
