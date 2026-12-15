(() => {
  'use strict';
  const esc = value => String(value).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const money = n => Math.abs(n) < .005 ? '$0.00' : Math.abs(n) >= 1e21 ? '$' + String(n) : dollars.format(n);
  const pct = p => p < .0005 ? MoonPricing.percent(p) : p >= .9995 ? '>99.95%' : (p * 100).toFixed(1) + '%';
  const signed = n => '<span class="' + (n < -.004999 ? 'negative' : n > .004999 ? 'positive' : '') + '">' + money(n) + '</span>';
  const american = d => d >= 2 ? '+' + Math.round((d - 1) * 100) : '−' + Math.round(100 / (d - 1));
  const odds = d => '<span class="price">' + american(d) + '<small>' +
    (Number.isInteger(d * 100) ? d.toFixed(2) : Number(d.toFixed(6))) + '×</small></span>';
  const local = s => new Date(s).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const icon = name => '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const result = (name, amount) => '<div><small>' + name + '</small><b>' + signed(amount) + '</b></div>';
  const filters = [
    ['All sports', () => true],
    ['College basketball', s => /ncaab|ncaawb|college basketball|ncaa.*basketball|basketball.*ncaa/i.test(s)],
    ['UFC / MMA', s => /mixed martial arts|\bmma\b|\bufc\b/i.test(s)],
    ['NFL', s => /\bnfl\b/i.test(s)],
    ['College football', s => /ncaaf|college football|ncaa.*football|football.*ncaa/i.test(s)]
  ];
  const modes = { best: 'Pick of the night', qualified: '75%+ screen', tenfold: 'Near 10×' };
  const moneyField = (name, label) => `<div class="pc-money-field"><label>${label}<span class="control"><span>$</span><input
    type="number" min="${MoonStake.min}" ${name==='gross'?'':'max="1000000"'} step="0.01" inputmode="decimal"
    data-pc-amount="${name}" aria-describedby="pc-share-${name}" required></span></label>
    <small id="pc-share-${name}" class="pc-share"></small></div>`;

  function mount(root, api) {
    let selected = 'best', filter = 0, lastStake, current, amount;
    const el = selector => root.querySelector(selector);
    const field = name => el('[data-pc-amount="' + name + '"]');
    root.classList.add('pc-page');
    root.innerHTML = `
      <div class="heading">
        <div><h1>Picks &amp; hedges</h1><p class="muted pc-source"></p></div>
        <div class="inline"><button type="button" class="secondary" data-pc="compare">Two-bet calculator ${icon('chevron-down')}</button></div>
      </div>
      <div class="pc-tools">
        <div class="pc-filters" role="group" aria-label="Sports">
          ${filters.map(([name], i) => `<button type="button" data-pc="sport" data-sport="${i}">${name}</button>`).join('')}
        </div>
        <div class="pc-stake">${moneyField('picks', 'Paper stake')}</div>
      </div>
      <div class="pc-choices" role="group" aria-label="Pick criteria">
        ${Object.entries(modes).map(([key, name]) => `<button type="button" data-pc="mode" data-mode="${key}"><span>${name}</span><small></small></button>`).join('')}
      </div>
      <div class="pc-output" aria-live="polite"></div>
      <div class="pc-method muted">Estimates average each book’s probabilities after removing its margin. Parlays assume independent events. Books can share prices, so even broad agreement can be wrong.</div>
      <section class="panel section pc-calculator" aria-label="Two-bet calculator">
        <div class="between"><h2>Two-bet calculator</h2><button type="button" data-pc="reset" class="iconbtn">${icon('rotate-ccw')} Reset</button></div>
        <p class="muted">Compare two paper tickets of $30 or more. Both can lose.</p>
        <div class="pc-fields">
          ${moneyField('first', 'First stake')}
          ${moneyField('gross', 'First total return')}
          ${moneyField('second', 'Second stake')}
          <label>Second odds (US)<span class="control"><input type="text" data-pc-amount="price" required autocomplete="off" spellcheck="false"></span></label>
        </div>
        <div class="pc-scenarios" aria-live="polite"></div>
      </section>`;

    function share(name) {
      const input=field(name), value=input.valueAsNumber;
      const valid=input.validity.valid && (name==='gross' || MoonStake.valid(value));
      el('#pc-share-'+name).textContent=valid?MoonStake.split(value):name==='gross'?'':'$30 minimum';
      return valid;
    }
    function calculator() {
      const output = el('.pc-scenarios');
      const first = field('first').valueAsNumber, gross = field('gross').valueAsNumber;
      const second = field('second').valueAsNumber;
      const raw = field('price').value.trim().replace('−', '-');
      const us = Number(raw);
      const firstValid=share('first'),secondValid=share('second'),grossValid=share('gross');
      if ((field('first').value&&!firstValid)||(field('second').value&&!secondValid)) {
        output.innerHTML = '<p class="note alert">Each paper stake must be $30 to $1,000,000 with up to two decimals.</p>';
        return;
      }
      if (!raw || ['first','second','gross'].some(name => !field(name).value)) {
        output.innerHTML = '<p class="pc-rule">Include the stake in the first return. Use a plus or minus sign for American odds.</p>';
        return;
      }
      if (!grossValid || gross < first) {
        output.innerHTML = '<p class="note alert">The first return must include its stake. Enter up to two decimals.</p>';
        return;
      }
      if (!/^[+-]?\d+(\.\d+)?$/.test(raw) || Math.abs(us) < 100 || Math.abs(us) > 1e7) {
        output.innerHTML = '<p class="note alert">Enter American odds of at least +100 or at most −100.</p>';
        return;
      }
      try {
        const d = us > 0 ? 1 + us / 100 : 1 - 100 / us;
        const s = MoonPricing.scenarios(first, gross, second, d);
        output.innerHTML = `<div class="pc-nets">
          ${result('Both win', s.bothWin)}${result('First wins only', s.firstOnly)}
          ${result('Second wins only', s.secondOnly)}${result('Both lose', s.bothLose)}
        </div>
        <p class="pc-rule">If the first loses, the opposite needs <strong>${money(Math.max(MoonStake.min,s.breakEvenStake))}</strong> to cover the loss if it wins, including the $30 paper minimum.
          ${second + 1e-9 < s.breakEvenStake ? '<span class="negative">The current stake falls short.</span>' : ''}
        </p>`;
      } catch (error) { output.textContent = error.message; }
    }

    function compare(stake, gross) {
      if (MoonStake.valid(stake) && Number.isFinite(gross) && gross >= stake) {
        field('first').value = stake.toFixed(2);
        field('gross').value = gross.toFixed(2);
        field('second').value = MoonStake.min;
        field('price').value = '';
      }
      calculator();
      el('.pc-calculator').scrollIntoView({ block: 'start' });
      const next = ['first','gross','second','price'].find(name => !field(name).value);
      field(next || 'second').focus({ preventScroll: true });
    }

    function ticket(t, lookup) {
      const lines = t.legs.map(({ id, index }) => {
        const e = lookup.get(id);
        return `<div class="leg"><span class="tag">${esc(e.league)}</span><div class="body">
          <strong>${esc(e.outcomes[index])}</strong>${sideTag(e,index)}<small>${esc(e.title)} · ${local(e.start)}</small></div>
          ${odds(e.odds[t.book][index])}</div>`;
      }).join('');
      const explanation = selected === 'qualified'
        ? `All ${t.referenceCount} other books individually imply at least 75% and positive modeled value at this price.`
        : selected === 'tenfold'
          ? 'A 2–4 pick ticket returning 9–11× the stake. The search checks up to 10 events per book.'
          : 'Highest estimated average net among the available single picks.';
      return `<article class="panel pc-main">
        <div class="section">
          <div class="between"><span class="eyebrow">${modes[selected]}</span>
            ${t.ev <= 0 ? '<b class="pc-pass">Pass · No positive value</b>' : '<span class="positive">Positive model EV</span>'}</div>
          <div class="pc-return"><strong>${money(t.gross)}</strong><small>total return · ${(t.gross / amount).toFixed(2)}× at ${esc(t.book)}</small></div>
          <small class="pc-share">If won · ${esc(MoonStake.split(t.gross))}</small>
          <div class="pc-lines">${lines}</div>
        </div>
        <div class="stats">
          <div><small>Est. chance</small><b>${pct(t.probability)}</b></div>
          <div><small>Break-even</small><b>${pct(amount / t.gross)}</b></div>
          ${result('Avg. net', t.ev)}
        </div>
        <div class="section">
          <p class="muted">${explanation}</p>
          <p class="hint">${t.minSources}${t.legs.length > 1 ? '+ per pick' : t.minSources === 1 ? ' source' : ' sources'} ·
          ${t.minSources > 1 ? 'Market range ' + pct(t.low) + ' to ' + pct(t.high) : 'Limited pricing data'}</p>
          <div class="inline pc-actions"><button type="button" class="${t.ev > 0 ? 'primary' : 'secondary'}" data-pc="draft">${icon('ticket')} Open in builder</button>
          <button type="button" data-pc="seed">Compare two bets ${icon('arrow-right')}</button></div>
        </div>
      </article>`;
    }

    function opposite(t, rows, books, lookup) {
      const h = MoonPricing.hedge(rows, t.legs, amount, t.gross, books, MoonStake.min);
      if (!h) return `<article class="panel section pc-hedge"><span class="eyebrow">Opposite-side hedge</span>
        <h2>No eligible opposite</h2><p class="muted">A hedge needs a two-way market and must cover the original stake without returning more than $20,000. Three-way markets have no single opposite.</p></article>`;
      const e = lookup.get(h.id);
      const verdict = h.winNet <= 0 ? '<p class="alert pc-rule">Pass. This cover uses up the original ticket’s entire potential profit.</p>' : '';
      return `<article class="panel section pc-hedge">
        <div class="between"><span class="eyebrow">${h.partial ? 'Partial hedge' : 'Opposite-side hedge'}</span><span class="muted">${esc(h.book)}</span></div>
        <div class="pc-return"><strong>${money(h.stake)}</strong><small>to cover ${money(amount)} if the opposite wins</small></div>
        <small class="pc-share">Paper stake · ${esc(MoonStake.split(h.stake))}</small>
        <small class="pc-share">If won · ${esc(MoonStake.split(h.stake*h.decimal))}</small>
        <div class="leg"><span class="tag">${esc(e.league)}</span><div class="body">
          <strong>${esc(e.outcomes[h.index])}</strong>${sideTag(e,h.index)}<small>${esc(e.title)} · ${local(e.start)}</small>
        </div>${odds(h.decimal)}</div>
        <div class="pc-payoffs">
          ${result('Original wins', h.winNet)}${result('Opposite wins', h.coveredNet)}
          ${h.partial ? result('Both lose', h.uncoveredNet) : ''}
        </div>
        ${verdict}
        <p class="muted pc-rule">${h.partial ? 'Only one leg is covered. If the original pick wins this event but misses another, both bets lose.' : 'Net outcomes assume both tickets settle on the same two-way result. Check the rules for ties and voids.'} US odds are rounded.</p>
      </article>`;
    }

    function render() {
      const now = Date.now(), books = api.getBooks(), output = el('.pc-output');
      const events = api.getEvents() || [];
      const empty = !events.length || books?.length === 0;
      for (const selector of ['.pc-tools', '.pc-choices', '.pc-method']) el(selector).hidden = empty;
      current = null;
      if (empty) {
        el('.pc-source').textContent = 'Use the calculator below with your own ticket prices.';
        output.innerHTML = `<section class="panel pc-start">
          <div class="pc-start-icon">${icon('chart-no-axes-column-increasing')}</div>
          <div><h2>${events.length ? 'No sportsbooks selected' : 'Connect an odds board'}</h2>
          <p class="muted">Load upcoming games to compare moneylines, screen for high-probability picks and check the cost of a hedge.</p></div>
          <button type="button" class="primary" data-action="data">${icon('radio')} Load odds</button>
        </section>`;
        return;
      }
      const rows = events.filter(e => filters[filter][1](e.league + ' ' + e.sport));
      const count = rows.filter(e => Date.parse(e.start) > now && Date.parse(e.start) <= now + 86400000 &&
        (!books || books.some(book => Object.hasOwn(e.odds, book)))).length;
      const source = api.getSource();
      el('.pc-source').textContent = source +
        ' · ' + count + (count === 1 ? ' event' : ' events') + ' in the next 24 hours · $20,000 total return limit per ticket';
      for (const btn of root.querySelectorAll('[data-sport]')) btn.setAttribute('aria-pressed', String(+btn.dataset.sport === filter));
      amount = field('picks').valueAsNumber;
      try {
        const valid = share('picks');
        const matches = valid ? MoonPricing.suggestions(rows, books, amount, now) : {};
        for (const btn of root.querySelectorAll('[data-mode]')) {
          const key = btn.dataset.mode, match = matches[key];
          btn.setAttribute('aria-pressed', String(key === selected));
          btn.querySelector('small').textContent = !valid ? '—' : !match ? 'No match' :
            key === 'tenfold' ? (match.gross / amount).toFixed(2) + '× return' :
            key === 'qualified' ? pct(match.probability) + ' estimated' :
            match.ev <= 0 ? 'Pass' : money(match.ev) + ' avg. net';
        }
        if (!valid) {
          output.innerHTML = '<p role="alert" class="note alert">Enter a paper stake from $30 to $1,000,000.</p>';
          return;
        }
        current = matches[selected];
        if (!current) {
          const noSingle = !matches.best && selected !== 'tenfold';
          const title = !count ? 'No upcoming events' : noSingle ? 'No eligible single' : selected === 'qualified' ? 'No single passed the 75% screen' : 'No nearby 10× ticket';
          const body = !count ? 'Check the selected leagues, sports and sportsbooks or load fresh odds.' :
            noSingle ? 'No qualifying single returns $20,000 or less at this stake. Try a smaller paper stake or change your filters.' :
            selected === 'qualified' ? 'A single needs a 75% or higher market estimate and positive modeled value. At least two other books must have prices, and every other book must independently meet both thresholds.' :
            MoonPricing.overCap(9 * amount) ? 'Even a 9× return exceeds $20,000 at this stake. Try a smaller paper stake.' :
            'No 2–4 pick ticket in this search returned 9–11× the stake within the $20,000 limit. The search checks up to ten events per book.';
          output.innerHTML = `<div class="panel empty">${icon('list-filter')}<h2>${title}</h2><p class="muted">${body}</p></div>`;
          return;
        }
        const lookup = new Map(rows.map(e => [e.id, e]));
        output.innerHTML = '<div class="pc-grid">' + ticket(current, lookup) + opposite(current, rows, books, lookup) + '</div>';
      } catch (error) { current = null; output.textContent = error.message; }
    }

    function refresh() {
      const stake = MoonStake.normalize(api.getStake());
      if (stake !== lastStake) field('picks').value = stake.toFixed(2);
      lastStake = stake;
      render();
    }
    function resetCalculator(){
      for(const name of ['first','second'])field(name).value=MoonStake.min;
      for(const name of ['gross','price'])field(name).value='';
      calculator();
    }
    root.addEventListener('input', event => {
      if (event.target === field('picks')) render();
      else if (event.target.dataset.pcAmount) calculator();
    });
    root.addEventListener('click', event => {
      const button = event.target.closest('[data-pc]');
      if (!button) return;
      switch (button.dataset.pc) {
        case 'sport': filter = +button.dataset.sport; render(); break;
        case 'mode': selected = button.dataset.mode; render(); break;
        case 'compare': compare(); break;
        case 'reset':
          resetCalculator();
          compare();
          break;
        case 'seed': if (current) compare(amount, current.gross); break;
        case 'draft': if (current) api.onDraft(current.legs, amount); break;
      }
    });
    resetCalculator();
    return { refresh, compare };
  }

  let page;
  globalThis.MoonPicks = Object.freeze({
    mount(root, api) { page = mount(root, api); },
    refresh() { page?.refresh(); },
    compare(stake, gross) { page?.compare(stake, gross); }
  });
})();
