'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../src/ticket-legs.js');
const {align} = MoonTicketLegs;
const leg = (sportKey, a, b, index) => ({sportKey, id:a + b, start:'2026-12-27T01:00:00Z', outcomes:[a, b], index});
const vikings = leg('americanfootball_nfl', 'Minnesota Vikings', 'Washington Commanders', 1);
const cmu = leg('americanfootball_ncaaf', 'Central Michigan Chippewas', 'Marshall Thundering Herd', 0);
const picks = ['NCAAF · Central Michigan Chippewas (Central Michigan Chippewas vs Marshall Thundering Herd) +210',
  'NFL · Washington Commanders (Minnesota Vikings vs Washington Commanders) +265'];

test('games saved out of order move back under the pick that names them', () => {
  const r = {picks, legs:[vikings, cmu], status:'Open'};
  const fixed = align(r);
  assert.deepEqual(fixed.legs, [cmu, vikings]);
  assert.equal(fixed.status, 'Open');
  assert.equal(r.legs[0], vikings);
});

test('aligned, ambiguous or unreadable tickets are left alone', () => {
  const ok = {picks, legs:[cmu, vikings]};
  assert.equal(align(ok), ok);
  const otherSide = {picks, legs:[{...vikings, index:0}, cmu]};
  assert.equal(align(otherSide), otherSide);
  const unreadable = {picks:['Something odd', picks[1]], legs:[vikings, cmu]};
  assert.equal(align(unreadable), unreadable);
  const missing = {picks, legs:[vikings, null]};
  assert.equal(align(missing), missing);
});
