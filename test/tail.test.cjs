'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../src/tail.js');
const news = require('../desktop/whale-news.cjs');
const {bets, usdShort} = MoonTail;

test('only real big-bet headlines from known outlets are kept', () => {
  const item = (title, url) => `<item><title>${title}</title><link>http://www.bing.com/news/apiclick.aspx?url=${encodeURIComponent(url)}&amp;c=1</link><pubDate>Sun, 21 Dec 2026 15:00:00 GMT</pubDate><News:Source>FOX Sports</News:Source></item>`;
  const feed = '<rss>' + item('Big Bets Report: $3, 6-Leg Parlay Turns Into $47k', 'https://www.foxsports.com/stories/nfl/big-bets-report-3?utm_source=x') +
    item('Best Parlay Betting Sites and Apps: Top Sportsbooks', 'https://www.foxsports.com/stories/betting/best') +
    item('Bettor turns $5 into $15k', 'https://evil.example/x') +
    item('BetMGM Bonus Code: $1500 in Bonus Bets', 'https://www.foxsports.com/stories/betting/promo') + '</rss>';
  const out = news.parseFeed(feed);
  assert.equal(out.length, 1);
  assert.equal(out[0].url, 'https://www.foxsports.com/stories/nfl/big-bets-report-3');
  assert.equal(out[0].source, 'FOX Sports');
});

test('bet sentences are pulled with their listed legs and stake', () => {
  const html = `<p>It’s not all about making big bets or cashing out huge on a 10-leg parlay.</p>
    <p>On Sunday, a BetMGM customer dropped a $1 million bet on Raiders -3 (even). Los Angeles won 41-18.</p>
    <p>At Hard Rock Bet, a customer put $30 on a six-leg parlay of anytime touchdown scorers:</p>
    <ul><li>Lions wideout Jameson Williams +150</li><li>Bears wideout Luther Burden III +178</li></ul>
    <p>Sign up and get $200 in bonus bets with this promo.</p>`;
  const b = news.betLines(html);
  assert.equal(b.length, 2);
  assert.equal(b[0].amount, 1e6);
  assert.match(b[0].line, /Raiders -3/);
  assert.deepEqual(b[1].legs, ['Lions wideout Jameson Williams +150', 'Bears wideout Luther Burden III +178']);
  assert.equal(b[1].amount, 30);
});

test('bets naming a team on tonight’s board come first and are flagged', () => {
  const data = {stories: [{title: 'A', date: '2026-12-21T00:00:00Z', url: 'u', source: 'FOX', bets: [{line: 'a customer bet $100,000 on Goff', legs: [], amount: 1e5}]},
    {title: 'B', date: '2026-12-14T00:00:00Z', url: 'v', source: 'FOX', bets: [{line: 'a customer put $30 on a parlay', legs: ['Raiders RB Ashton Jeanty anytime TD +155'], amount: 30}]}]};
  const events = [{id: 'g', title: 'Las Vegas Raiders vs Denver Broncos', outcomes: ['Las Vegas Raiders', 'Denver Broncos']}];
  const out = bets(data, events);
  assert.equal(out[0].amount, 30);
  assert.equal(out[0].games[0].e.id, 'g');
  assert.equal(out[1].whale, true);
  assert.equal(usdShort(1e6), '$1M');
  assert.equal(usdShort(57500), '$58K');
});

test('only links the finder returned can be opened', () => {
  assert.equal(news.canOpen('https://evil.example/'), false);
});

test('the next-game tag names the team and its opponent, not the old bet', () => {
  const tag = MoonTail.nextGame({e: {outcomes: ['Las Vegas Raiders', 'Tennessee Titans'], start: 'bad'}, team: 'Las Vegas Raiders'});
  assert.equal(tag, 'Raiders play next · vs Tennessee Titans');
});
