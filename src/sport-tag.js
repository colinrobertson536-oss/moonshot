// Sport icon and league tag for a bet. College leagues are marked apart from
// the pro league of the same sport (NCAAF vs NFL). Icons are emoji, so no
// league artwork or remote images are used.
;(() => {
  'use strict';
  const icons = {americanfootball:'🏈', basketball:'🏀', icehockey:'🏒', baseball:'⚾', soccer:'⚽', mma:'🥊',
    boxing:'🥊', tennis:'🎾', golf:'⛳', cricket:'🏏', volleyball:'🏐', rugbyleague:'🏉', rugbyunion:'🏉', aussierules:'🏉'};
  const names = {
    americanfootball_nfl:'NFL', americanfootball_ncaaf:'NCAAF', basketball_nba:'NBA', basketball_ncaab:'NCAAB',
    basketball_wncaab:'NCAAW', basketball_wnba:'WNBA', icehockey_nhl:'NHL', baseball_mlb:'MLB', mma_mixed_martial_arts:'UFC',
    soccer_epl:'EPL', soccer_spain_la_liga:'La Liga', soccer_italy_serie_a:'Serie A', soccer_germany_bundesliga:'Bundesliga',
    soccer_france_ligue_one:'Ligue 1', soccer_usa_mls:'MLS', soccer_uefa_champs_league:'Champions League'
  };
  const sportWords = [[/football|nfl|ncaaf|cfb/i, 'americanfootball'], [/basketball|nba|ncaab|ncaaw|wnba/i, 'basketball'],
    [/hockey|nhl/i, 'icehockey'], [/baseball|mlb/i, 'baseball'], [/soccer|epl|liga|serie|bundesliga|ligue|mls|champions/i, 'soccer'],
    [/ufc|mma|martial/i, 'mma'], [/cricket|ipl|big bash|t20|odi\b|test match/i, 'cricket'], [/volleyball/i, 'volleyball']];

  // from: a sportKey, an event or leg ({sportKey, league, sport}), or a league title.
  function info(from) {
    const obj = from && typeof from === 'object' ? from : {};
    let key = typeof from === 'string' ? from : obj.sportKey || '';
    if (!/^[a-z0-9]+_[a-z0-9_]+$/.test(key) && globalThis.MoonTicketLegs) {
      key = MoonTicketLegs.sportKey({league: typeof from === 'string' ? from : obj.league}) || key;
    }
    const text = [key, obj.league, obj.sport, typeof from === 'string' ? from : ''].filter(Boolean).join(' ');
    const sport = /^[a-z]+_/.test(key) ? key.split('_')[0] : (sportWords.find(([re]) => re.test(text)) || [])[1] || '';
    const college = /ncaa|college|\bcfb\b/i.test(text);
    const women = /wncaab|ncaaw|women/i.test(text);
    const league = names[key] || obj.league || (typeof from === 'string' ? from : '') || '';
    return {icon: icons[sport] || '🎯', league, college, women, sport};
  }

  function html(from, esc) {
    const t = info(from);
    const label = t.college ? (t.women ? "College · Women's" : 'College') : '';
    const title = t.college ? `${t.league} · College${t.women ? " women's" : ''}` : t.league;
    return `<span class="sp-tag${t.college ? ' sp-college' : ''}" title="${esc(title)}"><span class="sp-icon" aria-hidden="true">${t.icon}</span>` +
      `${t.league ? `<span class="sp-league">${esc(t.league)}</span>` : ''}${label ? `<span class="sp-level">${esc(label)}</span>` : ''}</span>`;
  }

  globalThis.MoonSportTag = Object.freeze({info, html});
})();
