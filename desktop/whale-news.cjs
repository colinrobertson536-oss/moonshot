'use strict';
// Whale bets: real big sportsbook bets as reported by sports news outlets
// (FOX Sports' Big Bets Report and similar). Sportsbooks don't publish bets,
// but they tell reporters about their biggest tickets. Headlines come from
// Bing News' free RSS, then each story from a known sports outlet is read for
// the sentences that describe a bet. No account, key or personal data is sent.

const QUERIES = ['site:foxsports.com big bets report', 'site:foxsports.com betting report', 'site:foxsports.com betting recap',
  'site:foxsports.com sportsbook whispers', 'Big Bets Report foxsports', 'bettor wager sportsbook million', 'bettor wins parlay',
  'parlay cashes bettor', 'big bets sportsbook bettor', 'high roller bet NFL'];
// FOX Sports' weekly betting columns quote sportsbooks on their biggest tickets.
const COLUMN = /\b(?:Big Bets|Betting Report|Betting Recap|Sportsbook Whispers|Bookmakers?|Bettors? (?:Pound|Hammer|Back)|Sharp)\b/i;
const HOSTS = /(?:^|\.)(?:foxsports\.com|espn\.com|covers\.com|actionnetwork\.com|dimers\.com|cbssports\.com|si\.com|nypost\.com|sportshandle\.com|sports\.yahoo\.com|usatoday\.com|vsin\.com|legalsportsreport\.com|sportingnews\.com|bleacherreport\.com|nbcsports\.com|theathletic\.com|nytimes\.com|apnews\.com|bostonglobe\.com|sportsbookreview\.com|thelines\.com)$/i;
// Must read as an actual placed bet, not picks, promos or how-to guides.
const REAL = /\b(?:bettor|bettors|high[- ]roller|whale|customer|wager(?:ed|s)?|cash(?:es|ed)|pockets?|turns?|vaporized|lost|loses|wins?|won|hits?|hit|placed|big bets?|ticket|monster)\b/i;
const MONEY = /\$\s?\d[\d,.]*\s?(?:k|K|million|M\b|mil\b)?|\b\d+-leg\b|\bseven[- ]figure|\bsix[- ]figure/;
const JUNK = /\b(?:promo|code|bonus|best (?:bets|sites|apps|sportsbooks)|ranked|review|guide|how to|picks?\b|predictions?|model|odds,|offers?|sign[- ]up|calculator|tool|strateg|explained|what (?:is|are)|lottery|powerball|casino|stock)/i;
const BOOKS = /\b(?:DraftKings|FanDuel|BetMGM|Caesars|ESPN ?Bet|theScore Bet|Fanatics|BetRivers|Hard Rock(?: Bet)?|bet365|PointsBet|Circa|Westgate|SuperBook|South Point|Station Casinos|BetOnline|Bovada|William Hill|Borgata|Wynn|STN|Golden Nugget|Unibet|Kalshi|BetUS|Novig|Fliff|Prophet|Underdog|PrizePicks)\b/i;
const BET_LINE = /(?:\$\s?\d|\b\d+-leg|\bmillion\b)/i;
const BET_WORD = /\b(?:bet|bets|wager|wagered|parlay|ticket|put|plunked|dropped|laid|placed|staked|risked|backed|took|cashed|won|lost|payout|pay out|pocket)\b/i;
const NOT_BET = /\b(?:promo|sign up|bonus|deposit|affiliate|compensated|responsible|1-800|gambling problem|helpline|subscribe)\b/i;
const CACHE_MS = 30 * 60 * 1000;
const MAX_ARTICLES = 18;
const MAX_HTML = 3 * 1024 * 1024;

let cache = null;
const opened = new Set();

const decode = s => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = s => decode(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const tag = (item, name) => (item.match(new RegExp('<' + name + '[^>]*>([\\s\\S]*?)</' + name + '>', 'i')) || [])[1] || '';

function storyURL(link) {
  try {
    let u = new URL(decode(link).trim());
    if (/(^|\.)bing\.com$/i.test(u.hostname) && u.searchParams.get('url')) u = new URL(u.searchParams.get('url'));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    u.protocol = 'https:';
    if (!HOSTS.test(u.hostname)) return null;
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|cmp|ref|ocid)/i.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch { return null; }
}

// Keep only headlines about real placed bets.
function isBetStory(title, url = '') {
  if (/foxsports\.com\/stories\//.test(url) && COLUMN.test(title) && !/\b(?:promo|code|bonus|apps|sites)\b/i.test(title)) return true;
  return MONEY.test(title) && REAL.test(title) && /\b(?:bet|bets|bettor|parlay|wager|ticket|sportsbook|high[- ]roller|whale)/i.test(title) && !JUNK.test(title);
}

function parseFeed(xml) {
  const out = [];
  for (const m of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const item = m[1], title = text(tag(item, 'title')).replace(/\s+-\s+[^-]{2,40}$/, '');
    const url = storyURL(tag(item, 'link'));
    const date = Date.parse(text(tag(item, 'pubDate')));
    if (!url || !title || !Number.isFinite(date) || !isBetStory(title, url)) continue;
    out.push({title: title.slice(0, 200), url, date: new Date(date).toISOString(), source: text(tag(item, 'News:Source')).slice(0, 60) || new URL(url).hostname.replace(/^www\./, ''),
      summary: text(tag(item, 'description')).slice(0, 320)});
  }
  return out;
}

// Pull each bet a story describes: the sentence with the stake and book, plus
// the legs when the story lists them under it.
const WHO = /\b(?:customer|bettor|high[- ]roller|whale|patron|someone|player)\b/i;
const DID = /\b(?:put|puts|bet|wagered|dropped|plopped|plunked|laid|placed|took|risked|crafted|crafting|staked|fired|backed|cashed|turned|won|pocketed|lost|ponied)\b/i;
const FILLER = /^(?:It[’']s|More on|First off|If |Imagine|Thankfully|Now,? |Run those|Total that|Ten dollars|For example|Even a|Sometimes|As always|Among the)/i;
function biggest(line) {
  let top = 0;
  for (const m of line.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)\s?(million|mil|k|K)?\b/g)) {
    const n = Number(m[1].replace(/,/g, '')) * (/^m/i.test(m[2] || '') ? 1e6 : /^k$/i.test(m[2] || '') ? 1e3 : 1);
    if (Number.isFinite(n) && n > top) top = n;
  }
  if (/\bmillion\b/i.test(line) && top < 1e6) top = Math.max(top, (Number((line.match(/\$?\s?(\d+(?:\.\d+)?)\s?million/i) || [])[1]) || 1) * 1e6);
  return top || null;
}
function betLines(html) {
  const body = String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ');
  const blocks = [...body.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(m => ({li: /li/i.test(m[1]), t: text(m[2])})).filter(x => x.t.length > 2 && x.t.length < 900);
  const bets = [];
  let last = null;
  for (const {li, t} of blocks) {
    if (li) { if (last && last.legs.length < 16 && t.length < 160) last.legs.push(t); continue; }
    last = null;
    if (t.length < 25) continue;
    for (const sentence of t.split(/(?<=[.!?:])\s+(?=[A-Z$“"])/)) {
      const line = sentence.trim();
      if (line.length < 30 || line.length > 320 || !BET_LINE.test(line) || !DID.test(line) || NOT_BET.test(line) || FILLER.test(line)) continue;
      if (!BOOKS.test(line) && !WHO.test(line)) continue;
      if (bets.some(x => x.line === line)) continue;
      const bet = {line, legs: [], amount: biggest(line)};
      bets.push(bet);
      if (/:$/.test(line)) last = bet;
      if (bets.length >= 10) return bets;
    }
  }
  return bets.filter(x => !/:$/.test(x.line) || x.legs.length);
}

async function get(url, send, accept) {
  const r = await send(url, {method: 'GET', credentials: 'omit', redirect: 'follow', referrerPolicy: 'no-referrer',
    headers: {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Moonshot', Accept: accept}, signal: AbortSignal.timeout(12000)});
  if (!r.ok) { await r.body?.cancel?.(); throw new Error('HTTP ' + r.status); }
  const len = +(r.headers.get('content-length') || 0);
  if (len > MAX_HTML) { await r.body?.cancel?.(); throw new Error('Too large'); }
  const s = await r.text();
  return s.length > MAX_HTML ? s.slice(0, MAX_HTML) : s;
}

async function whaleNews(send = fetch, now = Date.now(), force = false) {
  if (!force && cache && now - cache.at < CACHE_MS) return cache.data;
  const feeds = await Promise.allSettled(QUERIES.map(q =>
    get('https://www.bing.com/news/search?format=rss&q=' + encodeURIComponent(q), send, 'application/rss+xml, application/xml, text/xml')));
  const byURL = new Map();
  for (const f of feeds) if (f.status === 'fulfilled') for (const s of parseFeed(f.value)) {
    if (now - Date.parse(s.date) > 45 * 86400000 || byURL.has(s.url)) continue;
    byURL.set(s.url, s);
  }
  if (!byURL.size && feeds.every(f => f.status === 'rejected')) throw new Error('News feed unavailable. Check your connection.');
  const stories = [...byURL.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, MAX_ARTICLES);
  await Promise.allSettled(stories.map(async s => {
    try { s.bets = betLines(await get(s.url, send, 'text/html')); } catch { s.bets = []; }
  }));
  const found = stories.filter(s => (s.bets = s.bets || []).length);
  for (const s of found) opened.add(s.url);
  const data = {checked: new Date(now).toISOString(), stories: found};
  cache = {at: now, data};
  return data;
}

// Only story links this module found can be opened in the browser.
function canOpen(url) { return typeof url === 'string' && opened.has(url); }

module.exports = {whaleNews, parseFeed, betLines, storyURL, isBetStory, canOpen};
