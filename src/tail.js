// Whales: real big sportsbook bets, found automatically from sports news
// (FOX Sports' Big Bets Report and similar). Sportsbooks don't publish bets,
// but they tell reporters about their biggest tickets. Each bet links to the
// story it came from. Teams playing on tonight's board are flagged.
;(() => {
  'use strict';
  const WHALE = 10000;
  const key = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const usdShort = n => n >= 1e6 ? '$' + (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? '$' + Math.round(n / 1e3) + 'K' : '$' + Math.round(n);
  const ago = (iso, now = Date.now()) => {
    const d = Math.max(0, Math.round((now - Date.parse(iso)) / 86400000));
    return d === 0 ? 'Today' : d === 1 ? 'Yesterday' : d + ' days ago';
  };

  // The bet was on a past game; this only says when that team plays next.
  function nextGame({e, team}) {
    const nick = String(team).split(' ').pop();
    const other = (e.outcomes || []).find(t => t !== team) || '';
    const when = Date.parse(e.start);
    const day = Number.isFinite(when) ? new Date(when).toLocaleDateString([], {weekday: 'short'}) + ' ' + new Date(when).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : '';
    return nick + ' play next · vs ' + other + (day ? ' · ' + day : '');
  }
  // Team names and nicknames on tonight's board, e.g. "raiders" → its game.
  function boardNames(events) {
    const out = new Map();
    for (const e of Array.isArray(events) ? events : []) {
      for (const team of e.outcomes || []) {
        const full = key(team), words = full.split(' ');
        if (words.length < 2 || full === 'draw') continue;
        const nick = words[words.length - 1];
        if (nick.length >= 4) out.set(nick, out.has(nick) && out.get(nick)?.e.id !== e.id ? null : {e, team});
        out.set(full, {e, team});
      }
    }
    return out;
  }
  function onBoard(text, names) {
    const hits = new Map();
    const t = ' ' + key(text) + ' ';
    for (const [name, hit] of names) if (hit && t.includes(' ' + name + ' ')) hits.set(hit.e.id, hit);
    return [...hits.values()];
  }

  // Flatten stories into bets: tonight's teams first, then newest, then biggest.
  function bets(data, events) {
    const names = boardNames(events);
    const out = [];
    for (const s of data?.stories || []) for (const b of s.bets || []) {
      const legs = Array.isArray(b.legs) ? b.legs : [];
      out.push({...b, legs, story: s, games: onBoard(b.line + ' ' + legs.join(' '), names), whale: (b.amount || 0) >= WHALE});
    }
    return out.sort((a, b) => (b.games.length > 0) - (a.games.length > 0) || b.story.date.localeCompare(a.story.date) || (b.amount || 0) - (a.amount || 0));
  }

  function mount(root, api) {
    const {esc, icon} = api;
    let data = null, loading = false, error = '', only = false, shown = [];

    async function load(force = false) {
      if (loading) return;
      if (typeof globalThis.moonWhales?.get !== 'function') { error = 'Whales needs the Moonshot desktop app.'; return render(); }
      loading = true; error = ''; render();
      try { data = await globalThis.moonWhales.get(force); }
      catch (e) { error = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') || 'Could not load the news.'; }
      finally { loading = false; render(); }
    }

    function card(b, i) {
      const s = b.story;
      return `<article class="panel wh-bet${b.whale ? ' wh-big' : ''}">
        <div class="wh-top">
          ${b.amount ? `<b class="wh-amt">${esc(usdShort(b.amount))}</b>` : ''}
          ${b.whale ? '<span class="wh-tag">Whale</span>' : ''}
          ${b.games.map(g => `<span class="wh-tag wh-live">${esc(nextGame(g))}</span>`).join('')}
        </div>
        <p class="wh-line">${esc(b.line)}</p>
        ${b.legs.length ? `<ol class="wh-legs">${b.legs.map(l => `<li>${esc(l)}</li>`).join('')}</ol>` : ''}
        <div class="wh-src"><span class="muted">${esc(s.source)} · ${esc(ago(s.date))} · ${esc(s.title)}</span>
          <button type="button" class="secondary" data-wh="open" data-i="${i}">Read the story ${icon('chevron-right')}</button></div>
      </article>`;
    }

    function render() {
      if (!data && !loading && !error) { void load(); return; }
      const all = data ? bets(data, api.getEvents()) : [];
      shown = only ? all.filter(b => b.whale) : all;
      const stories = data?.stories?.length || 0;
      root.innerHTML = `<div class="heading tn-head"><div><h1>Whales</h1>
          <div class="muted">Real big bets sportsbooks reported to the press · found automatically</div></div>
          <div class="row"><button type="button" class="secondary${only ? ' active' : ''}" data-wh="only" aria-pressed="${only}">$10K+ only</button>
          <button type="button" class="secondary" data-wh="refresh" ${loading ? 'disabled' : ''}>${icon('rotate-ccw')} ${loading ? 'Finding bets…' : 'Refresh'}</button></div></div>
        <p class="tn-honest">${icon('info')}<span>Sportsbooks don’t publish customers’ bets, but they tell reporters about their biggest tickets. These come from those stories,
          mostly FOX Sports’ weekly Big Bets Report, so most are already settled. Big bettors lose plenty too. Bets naming a team that plays again soon show first, tagged with that next game.</span></p>
        ${error ? `<p class="note alert" role="status">${esc(error)}</p>` : ''}
        ${loading && !data ? '<p class="muted">Finding big bets in the news…</p>' : ''}
        ${data ? `<p class="muted wh-count">${shown.length} bets from ${stories} ${stories === 1 ? 'story' : 'stories'} in the last 45 days · checked ${esc(new Date(data.checked).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}))}</p>` : ''}
        ${shown.map(card).join('')}
        ${data && !shown.length ? '<p class="muted">No reported big bets right now. FOX usually posts its report after each NFL weekend.</p>' : ''}
        <p class="tn-fine">View only. Moonshot never places bets.</p>`;
    }

    root.addEventListener('click', ev => {
      const b = ev.target.closest('[data-wh]');
      if (!b || b.disabled) return;
      if (b.dataset.wh === 'refresh') void load(true);
      else if (b.dataset.wh === 'only') { only = !only; render(); }
      else if (b.dataset.wh === 'open') {
        const bet = shown[+b.dataset.i];
        if (bet) globalThis.moonWhales.open(bet.story.url).catch(() => {});
      }
    });
    return {render};
  }

  globalThis.MoonTail = Object.freeze({bets, boardNames, onBoard, nextGame, usdShort, mount});
})();
