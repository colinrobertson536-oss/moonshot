// Screenshot text is untrusted. Store only in memory and always ask for review.
(() => {
'use strict';
const mounts = new WeakMap();
const clean = s => String(s ?? '').normalize('NFKC').replace(/[‐‑‒–—−﹣]/g, '-').trim();
const maxRows = 32;

// A bare integer could be a rotation number, score or stake. Require the
// American sign. Support typed decimal prices, but never infer a missing sign.
function decimal(text) {
  const s = clean(text).replace(/\s/g, '');
  if (/^(?:even|evens|evs)$/i.test(s)) return 2;
  if (/^[+-](?:\d{3,10}|\d{1,3}(?:,\d{3}){1,3})$/.test(s)) {
    const n = Number(s.replaceAll(',', ''));
    if (Math.abs(n) >= 100) return n > 0 ? 1 + n / 100 : 1 - 100 / n;
  }
  if (/^\d{1,5}[.,]\d{1,6}$/.test(s)) {
    const n = Number(s.replace(',', '.'));
    if (n > 1) return n;
  }
  return null;
}
const combo = /\b(?:parlay|accumulator|acca|combined|total odds|overall odds|parlay odds|multi bet|sgp(?:x)?|[0-9]+\s*[- ]?\s*(?:legs?|picks?|fold))\b/i;
const stakeTag = /\b(?:total\s+)?(?:wager(?:ed)?|stake|bet amount|risk(?:ed)?)\b/i;
const skip = /\b(?:possible payout|potential|returns?|payout|to win (?=\$|\d)|profit|balance|account|bet id|cash out|cashout|placed|receipt|winnings|bonus bet|deposit)\b/i;
const matchName = s => s.replace(/(?:^|\s)(?:money\s*line|match winner|fight winner|to win|ml|odds|winner|straight bet|incl\.? overtime)(?=\s|$|:)/gi, ' ')
  .replace(/[|:;•·()]+/g, ' ').replace(/^\s*(?:\d+[.)]\s+|[-@]+\s*)/, '').replace(/\s+/g, ' ').trim();
const money = s => s.match(/^\s*[:=]?\s*(?:US[D]?\s*)?\$?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)(?![\d.])/i)?.[1]?.replaceAll(',', '');
const matchKey = s => clean(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function parse(text) {
  const raw = clean(text).slice(0, 30000);
  const lines = raw.split(/\r?\n/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const rows = [];
  let combined = '', stake = '', prior = '', waiting = false, count = 0, ambiguous = false;
  const declared = Number(raw.match(/\b(\d{1,2})\s*[- ]?\s*(?:legs?|picks?|fold)\b/i)?.[1] || 0);
  const correlated = /\b(?:same[\s-]+(?:game|fight|event)|sgp(?:x)?|bet builder|round robin)\b/i.test(raw);
  const parlay = declared>1 || correlated || /\b(?:parlays?|accumulator|acca|combined|multi bet)\b/i.test(raw);
  for (let i=0; i<lines.length; i++) {
    const line = lines[i];
    const label = stakeTag.exec(line);
    if (label) {
      const suffix = line.slice(label.index + label[0].length);
      const amount = money(suffix) || (/^\s*[:=]?\s*$/.test(suffix) && money(lines[i+1] || ''));
      if (amount && +amount > 0 && +amount <= 1e6) stake = amount;
      prior = ''; waiting = false; continue;
    }
    const header = combo.test(line) || /^(?:price|odds)\s*[:=]?/i.test(line) && !prior;
    if (skip.test(line) || /\$\s*\d/.test(line)) { prior = ''; waiting = false; continue; }

    // Accept common OCR substitutions only inside a signed price containing a digit.
    const tokens = [...line.matchAll(/(?<![\d.])(?:[+-]\s*(?:[\dIOl]{1,3}(?:,\s*[\dIOl]{3})+|[\dIOl]{3,10})|(?<![\w$+.,-])\d{1,4}[.,]\d{2,4}|\bevens?\b)(?![\w.,%])/gi)];
    const found = tokens.map(m => {
      const value = m[0].replace(/\s/g,'').replace(/[Oo]/g,'0').replace(/[iIl]/g,'1');
      if (/^[+-]/.test(value) && !/\d/.test(m[0])) return null;
      if (!/^[+-]/.test(value) && /[+\-$]\s*$/.test(line.slice(0, m.index))) return null;
      return decimal(value) ? { value, index:m.index, end:m.index + m[0].length } : null;
    }).filter(Boolean);

    if (found.length > 1) { ambiguous = true; prior = ''; waiting = false; continue; }
    if (!found.length) {
      if (header) { waiting = true; prior = ''; continue; }
      const candidate = matchName(line);
      if (candidate && /\p{L}/u.test(candidate) && !/\s(?:vs\.?|v\.?|@|at)\s/i.test(candidate)) {
        prior = candidate; waiting = false;
      }
      continue;
    }
    const {value,index,end} = found[0];
    const words = matchName(line.slice(0,index) + ' ' + line.slice(end));
    if (header || (!words && (waiting || (count===0 && combo.test(lines[i+1]||''))))) {
      if (combined && combined !== value) ambiguous = true;
      combined = value;
    } else {
      count++;
      if (count <= maxRows) rows.push({name:(words || prior).slice(0,140), price:value});
    }
    prior = ''; waiting = false;
  }
  return { rows, combined, stake, correlated, declared, parlay, confirmed:false, ambiguous:ambiguous || count > maxRows };
}

function analyze({ rows, combined, stake, correlated, declared=0, parlay=false, confirmed=true }, events) {
  const mismatch = (declared>0 && declared!==rows.length) || (parlay && rows.length<2);
  const reviewed = confirmed && !mismatch;
  const byName = new Map();
  for (const e of events || []) {
    e.outcomes.forEach((name,index) => {
      const key = matchKey(name);
      if (!key || key === 'draw') return;
      byName.set(key, byName.has(key) ? null : { e, index });
    });
  }
  const matches = rows.map(r => byName.get(matchKey(matchName(r.name))) || null);
  const ids = matches.filter(Boolean).map(m => m.e.id);
  const repeated = new Set(ids).size !== ids.length;
  const linked = correlated || repeated;
  const prices = rows.map(r => decimal(r.price));
  const override = !!clean(combined);
  const multiple = override ? decimal(combined) :
    reviewed && !linked && prices.length && prices.every(Boolean) ? prices.reduce((p,x) => p*x,1) : null;
  const amount = /^\d+(?:\.\d{0,2})?$/.test(String(stake)) && +stake > 0 && +stake <= 1e6 ? +stake : null;
  const gross = amount && multiple && Number.isFinite(amount*multiple) ? amount*multiple : null;
  const fair = matches.map(m => {
    if (!m) return null;
    const probs = Object.values(m.e.odds).filter(prices =>
      prices.length === m.e.outcomes.length && prices.every(x=>Number.isFinite(x) && x>1)
    ).map(prices => (1/prices[m.index])/prices.reduce((sum,x) => sum+1/x,0));
    return probs.length ? probs.reduce((a,b)=>a+b,0)/probs.length : null;
  });
  const probability = reviewed && !linked && fair.length && fair.every(Boolean) ? fair.reduce((a,b)=>a*b,1) : null;
  const legs = probability ? matches.map(m => ({ id:m.e.id, index:m.index })) : [];
  return { probability, legs, matches, prices, amount, linked, repeated, override, multiple, gross, mismatch, reviewed,
    breakEven:multiple ? 1/multiple : null, ev:probability && gross ? probability*gross - amount : null };
}
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const usd = x => Math.abs(x) >= 1e21 ? '$'+String(x) :
  x.toLocaleString('en-US',{style:'currency',currency:'USD'});
const pct = p => MoonPricing.percent(p);
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;

function mount(root, opts) {
  if (mounts.has(root)) return mounts.get(root)(opts);
  const find = sel => root.querySelector(sel);
  let rows=[], objectURL='', run=0, review=null, status='', busy=false, scanning=false;
  const events = () => opts.getEvents?.() || opts.events || [];
  root.classList.add('slip-view');
  root.innerHTML = `<div class="heading"><div><h1>Slip analyzer</h1>
    <p class="muted">Read a screenshot or type in your picks. Images and text stay on this device.</p></div>
    <button class="secondary" data-slip="reset">Clear slip</button></div>
    <div class="slip-grid">
      <div class="panel section">
        <input type="file" accept="image/png,image/jpeg,image/webp" hidden id="slip-file">
        <button type="button" data-slip="file" class="slip-drop">
          ${icon('upload')}<span>Choose a screenshot</span>
          <small>Drop or paste an image here<br>PNG, JPG or WebP · Up to 16 MB</small>
        </button>
        <p id="slip-status" class="note" role="status"></p>
        <div class="slip-preview" hidden><img alt="Your slip for checking the detected picks"></div>
        <details class="slip-raw"><summary>Paste or edit slip text</summary>
          <textarea id="slip-text" maxlength="30000" rows="7" autocomplete="off" aria-label="Slip text" spellcheck="false" placeholder="Paste your slip text here, with each pick and its odds on a separate line."></textarea>
          <button class="secondary" data-slip="read">Read text</button>
        </details>
      </div>
      <div class="panel slip-results">
        <div id="slip-totals" aria-live="polite"></div>
        <div class="section stack">
          <div class="slip-pair">
            <label>Paper stake ($)<input type="number" id="slip-stake" required min="${MoonStake.min}" max="1000000" step="0.01" aria-describedby="slip-split"></label>
            <label>Posted total odds<input id="slip-total" placeholder="Optional" maxlength="20" autocomplete="off"></label>
          </div>
          <small id="slip-split" aria-live="polite"></small>
          <label class="check"><input type="checkbox" id="slip-linked">Same game or related picks</label>
          <div class="between"><h3>Review picks</h3>
            <button class="secondary" data-slip="add">+ Add pick</button></div>
          <small>Use a plus or minus sign for American odds, or a decimal point for decimal odds.</small>
          <div class="slip-items"></div>
          <div class="slip-confirm" hidden>
            <p class="alert" role="status"></p>
            <label class="check"><input id="slip-confirm" type="checkbox" data-slip="confirm"><span></span></label>
          </div>
          <div id="slip-note" class="muted"></div>
          <div class="inline">
            <button class="primary" data-slip="compare">Compare return</button>
            <button class="secondary" data-slip="draft">Open picks in builder</button>
          </div>
        </div>
      </div>
    </div>`;
  const stake = find('#slip-stake'), total = find('#slip-total'), linked = find('#slip-linked');
  const file = find('#slip-file'), preview = find('.slip-preview'), text = find('#slip-text');
  const confirm = find('#slip-confirm');
  const notify = (msg,error=false) => {
    const el = find('#slip-status');
    el.textContent=msg;
    el.classList.toggle('alert',error);
    el.hidden=!msg;
  };
  function reset() {
    run++; busy=false;
    find('.slip-results .section').inert=false; text.readOnly=false;
    if (objectURL) URL.revokeObjectURL(objectURL);
    objectURL=''; preview.hidden=true; preview.firstChild.removeAttribute('src');
    text.value=''; find('.slip-raw').open=false; notify('');
    rows=[{name:'',price:''},{name:'',price:''}];
    const preferred = Number(opts.getStake?.() ?? opts.stake);
    stake.value=MoonStake.normalize(preferred); total.value=''; linked.checked=false;
    review=null; status=''; paint();
  }
  function paint() {
    confirm.checked=false;
    find('.slip-items').innerHTML=rows.map((row,i)=>`<div class="slip-entry" data-leg="${i}">
      <span class="slip-index">${i+1}</span>
      <input aria-label="Pick ${i+1}" autocomplete="off" placeholder="Team or player" maxlength="140" data-field="name" value="${esc(row.name)}">
      <input aria-label="Odds for pick ${i+1}" placeholder="Odds" maxlength="20" data-field="price" value="${esc(row.price)}">
      <button class="iconbtn" aria-label="Remove pick ${i+1}" data-slip="remove">${icon('x')}</button>
      <small></small>
    </div>`).join('');
    find('[data-slip=add]').disabled=rows.length>=maxRows;
    update();
  }
  function update() {
    const board = events();
    // Keep the slip's original stake visible. A new group calculation
    // needs an eligible amount, even when OCR found a smaller stake.
    const valid=stake.validity.valid&&MoonStake.valid(stake.valueAsNumber);
    const result = analyze({rows,stake:valid?stake.value:'',combined:total.value,correlated:linked.checked,
      ...review,confirmed:!review||confirm.checked}, board);
    const {matches,prices,amount,override,linked:related,repeated,multiple,gross,breakEven,
      probability:chance,ev:value,mismatch,reviewed} = result;
    find('.slip-confirm').hidden=!review;
    if(review) {
      const {declared,parlay}=review;
      const missing = !rows.length || rows.some(r=>!clean(r.name));
      confirm.disabled=!!(mismatch||missing);
      confirm.closest('label').hidden=!rows.length || mismatch;
      const warning=parlay && rows.length<2 ? 'A parlay needs at least two picks. Add every missing pick.' :
        mismatch ? 'This slip lists '+declared+' picks. Fix the rows or correct the count in the slip text and read it again.' :
        missing ? 'Enter each pick by name before confirming.' : '';
      find('.slip-confirm p').textContent=warning;
      find('.slip-confirm p').hidden=!warning;
      find('.slip-confirm span').textContent=rows.length===1
        ? 'I checked the price and confirmed this is a single pick.'
        : 'I checked all '+rows.length+' picks and prices against the original slip.';
    }
    const notes=[];
    if (status) notes.push(status);
    const split=find('#slip-split');
    split.textContent=amount?'Paper stake · '+MoonStake.split(amount):'Enter $30 to $1,000,000 with up to two decimals for the paper ticket.';
    split.classList.toggle('alert',!amount);
    if (override && !multiple) notes.push('Correct the posted total odds or clear that field.');
    if (related) notes.push((repeated ? 'Multiple picks match the same event. ' : '') + 'Related picks need the posted total. An independent win estimate is unavailable.');
    if (!override && !related && !multiple && reviewed) notes.push('Enter odds for every pick or use the posted total.');
    if (override && multiple) notes.push('The posted total takes priority over individual odds.');
    if (!override && multiple) notes.push('Return uses multiplied prices. Enter the book’s total to include boosts and price adjustments.');
    if (board.length && !chance && !related) notes.push(reviewed ? 'A win estimate needs every pick to match one unique event on the current odds board.' : 'Confirm the complete slip to check for a match on the odds board.');
    if (chance) notes.push('Estimated chance uses margin-adjusted board prices and assumes independent outcomes. Prices can change.');
    const notice=MoonPricing.capNotice(gross,multiple,MoonStake.min);
    const odds=multiple>=1e21 ? String(multiple) :
      multiple ? multiple.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:8}) : '';
    notes.push('Break-even is the win rate needed to cover the stake. Returns include the stake and assume no voids.');
    const metric = (name,s,cls='') => `<div><small>${name}</small><b class="${cls}">${s}</b></div>`;
    find('#slip-totals').innerHTML=`<div class="hero">
      <div class="eyebrow">${override?'Return at posted odds':'Estimated return'}</div>
      <div class="total">${gross ? usd(gross) : '—'}</div>
      ${gross ? `<div class="row slip-odds">If won · ${esc(MoonStake.split(gross))}</div>` : ''}
      <div class="row">${gross ? usd(gross-amount)+' potential profit' : 'Review your slip'}</div>
      ${odds ? `<div class="row slip-odds">${odds}× decimal odds</div>` : ''}
      </div>${notice ? `<div class="slip-cap alert">${icon('circle-alert')}<span>${esc(notice)}</span></div>` : ''}<div class="stats">
      ${metric('Break-even',breakEven ? pct(breakEven) : '—')}
      ${metric('Est. chance',chance ? pct(chance) : '—')}
      ${metric('Avg. net',value!==null ? usd(value) : '—',value===null?'':value<0?'negative':'positive')}
      </div>`;
    root.querySelectorAll('.slip-entry').forEach((el,i) => {
      const m=matches[i],msg=el.querySelector('small');
      const invalid = clean(rows[i].price) && !prices[i];
      msg.textContent = invalid ? 'Check this price' : m ? MoonPricing.side(m.e,m.index).label+' · '+m.e.league+' · '+m.e.title : rows[i].name?'No unique moneyline match':'';
      msg.hidden=!msg.textContent;
      msg.className=invalid?'alert':m?'positive':'';
    });
    const source=board.length && opts.getSource?.();
    const empty = !override && !review && !rows.some(r => clean(r.name) || clean(r.price));
    const intro = !board.length
      ? '<div class="slip-connect"><span>Load odds to match your picks and estimate their chances. You can calculate returns without a connection.</span><button type="button" class="secondary" data-action="data">Load odds</button></div>'
      : source ? `<strong>Odds board · ${esc(source)}</strong>` : '';
    find('#slip-note').innerHTML = intro + (empty ? '' : esc(notes.join(' ')));
    find('[data-slip=compare]').disabled = busy || !gross || !Number.isSafeInteger(Math.round(gross*100));
    find('[data-slip=draft]').disabled = busy || !amount || !chance || !rows.length || rows.length>12;
    return result;
  }
  function importText() {
    const data=parse(text.value);
    rows=data.rows;
    review={declared:data.declared,parlay:data.parlay};
    total.value=data.combined;
    if(data.stake) stake.value=data.stake;
    linked.checked=data.correlated;
    status=data.ambiguous?'Some prices were unclear or exceeded the 32-pick limit. Review the original slip.':'';
    paint();
    if (!data.combined && !data.rows.length) {
      notify('No clear prices found. Check the text or enter picks and odds manually.', true);
      find('.slip-raw').open=true;
      return;
    }
    notify(`Detected ${rows.length} individual prices${data.combined?' and a total':''}. Verify every pick, sign and amount against the original.`, true);
  }
  async function scan(image) {
    if(scanning) {notify('Wait for the current screenshot to finish.',true);return;}
    if (!image || !/^image\/(png|jpeg|webp)$/i.test(image.type) || image.size>16*1024*1024) {
      notify('Choose a PNG, JPEG or WebP image up to 16 MB.', true);return;
    }
    const id=++run;
    if (objectURL) URL.revokeObjectURL(objectURL);
    preview.hidden=true; preview.firstChild.removeAttribute('src'); objectURL='';
    text.value=''; rows=[]; total.value=''; linked.checked=false; review=null; status='';
    scanning=busy=true; paint(); notify('Reading screenshot on this device…');
    find('.slip-results .section').inert=true; text.readOnly=true;
    try {
      const raw=await globalThis.readSlipImage(image,p=>{
        if(id!==run || !Number.isFinite(p)) return;
        // The reader validates dimensions and format before reporting 10%.
        if(p>=10 && !objectURL) {
          preview.firstChild.src=objectURL=URL.createObjectURL(image);
          preview.hidden=false;
        }
        notify('Reading screenshot · '+Math.max(0,Math.min(100,Math.round(p)))+'%');
      });
      if(id!==run) return;
      text.value=String(raw||'').slice(0,30000);
      importText();
    } catch (err) {
      if(id===run) notify(err.message || 'Try a clear crop, paste the slip text or enter picks manually.', true);
    } finally {
      scanning=false;
      if(id===run) {busy=false;find('.slip-results .section').inert=false;text.readOnly=false;update();}
    }
  }
  file.addEventListener('change',()=>{const image=file.files[0];file.value='';if(image)scan(image);});
  document.addEventListener('paste',ev=>{
    if (!root.isConnected || root.closest('[hidden]') || document.querySelector('dialog[open]')) return;
    const image=Array.from(ev.clipboardData?.files||[]).find(f=>f.type.startsWith('image/'));
    if(image) {ev.preventDefault();scan(image);}
  });
  const drop = find('.slip-drop');
  root.addEventListener('dragover', ev=>{ev.preventDefault();drop.classList.add('hover');});
  root.addEventListener('dragleave', ev=>{if(!root.contains(ev.relatedTarget))drop.classList.remove('hover');});
  root.addEventListener('drop', ev=>{
    ev.preventDefault(); drop.classList.remove('hover');scan(ev.dataTransfer?.files?.[0]);
  });
  root.addEventListener('input',({target:el})=>{
    if(el===file)return;
    if(el!==confirm && el!==stake)confirm.checked=false;
    if(el.dataset.field)rows[+el.closest('.slip-entry').dataset.leg][el.dataset.field]=el.value;
    update();
  });
  root.addEventListener('click',ev=>{
    const button=ev.target.closest('[data-slip]');
    if(!button||button.disabled)return;
    switch(button.dataset.slip) {
      case 'file':file.click();break;
      case 'reset':reset();break;
      case 'read':if(!busy) {importText();update();}break;
      case 'add':
        rows.push({name:'',price:''});paint();
        find('.slip-entry:last-child input').focus();break;
      case 'remove':
        rows.splice(+button.closest('.slip-entry').dataset.leg,1);paint();break;
      case 'draft':case 'compare': {
        const r=update();
        if(button.disabled)return;
        try {
          if(button.dataset.slip==='draft') opts.onDraft(r.legs,r.amount);
          else opts.onCompare(r.amount,Math.round(r.gross*100)/100);
        } catch(err) { notify(err.message,true); }
        break;
      }
    }
  });
  mounts.set(root,next=>{opts=next;update();});
  reset();
}
globalThis.MoonSlip=Object.freeze({mount,parse,decimal,analyze});
})();
