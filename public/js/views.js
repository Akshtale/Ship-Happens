import { esc, setHtml } from './util.js';

export function crewClass(c) {
  if (c.failing) return 'fail';
  return c.protected ? 'saved' : 'ok';
}

const MARKS = 'assets/brand/marks/';
export const mark = (name, cls = '') => `<img class="mark ${cls}" src="${MARKS}status-${name}.svg" alt="" width="14" height="14">`;
const STATUS_TEXT = { fail: `${mark('critical')}failing`, saved: '<span class="mark" aria-hidden="true">◆</span>protected', ok: `${mark('verified')}stable` };

export function renderSystems(el, systems) {
  // structure (labels + status) changes rarely; the health value changes every tick and is patched in place
  const changed = setHtml(el, systems.map((s, i) => `<div class="sys ${s.status}" data-id="${esc(s.id)}">
    <span class="sys-num" aria-hidden="true">${i + 1}</span>
    <div class="sys-top"><span>${esc(s.label.toLowerCase())}</span><span class="state">${esc(s.status.toLowerCase())}</span></div>
    <output class="sys-pct" aria-live="off"></output>
    <div class="meter" role="meter" aria-label="${esc(s.label)} health" aria-valuemin="0" aria-valuemax="100"><i></i></div></div>`).join(''));
  if (changed) el.__meters = null;
  const meters = el.__meters || (el.__meters = [...el.querySelectorAll('.meter')]);
  systems.forEach((s, i) => {
    const m = meters[i]; if (!m) return;
    m.setAttribute('aria-valuenow', String(s.health));
    m.firstElementChild.style.setProperty('--w', String(s.health));
    const pct = m.parentElement.querySelector('.sys-pct');
    if (pct.textContent !== `${s.health}%`) pct.textContent = `${s.health}%`;
  });
}

/** "Lt. Varga" -> "VA", "Priya Nair" -> "PN", "Bob (Android 4.0)" -> "BO". */
function initials(label) {
  const words = label.replace(/\(.*?\)/g, '').split(/\s+/).filter((w) => w && !w.endsWith('.'));
  return (words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] || label).slice(0, 2)).toUpperCase();
}

export function renderCrew(el, crew, selectedId) {
  setHtml(el, crew.map((c) => {
    const k = crewClass(c);
    return `<button type="button" class="crew-card ${k}" data-id="${esc(c.id)}" aria-pressed="${c.id === selectedId}">
      <span class="avatar" aria-hidden="true">${esc(initials(c.label))}</span>
      <span class="name">${esc(c.label)}</span>
      <span class="status"><span>${STATUS_TEXT[k]}</span></span>
    </button>`;
  }).join(''));
}

export function renderInspector(el, crew, selectedId, noun = 'crew member') {
  const c = crew.find((x) => x.id === selectedId);
  if (!c) { el.className = 'inspector-empty'; setHtml(el, `Select a ${noun} to see the traits Flagsmith received and exactly how each flag was evaluated for them.`); return; }
  el.className = '';
  setHtml(el, `<div><b>${esc(c.label)}</b> <span class="dim">(${esc(c.id)})</span></div>
    <dl class="kv">${Object.entries(c.traits).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <div class="mono-caps dim">Flagsmith evaluation</div>
    ${Object.entries(c.flags).map(([k, f]) => `<div class="eval-row">
      <span class="switch ${f.enabled ? 'on' : 'off'}">${f.enabled ? 'On' : 'Off'}</span> <b>${esc(k)}</b>
      <div class="reason ${/TARGETING/.test(f.reason) ? 'match' : ''}">reason: ${esc(f.reason)}</div></div>`).join('')}
    ${c.failing
      ? `<div class="verdict bad">${mark('critical')}${esc(c.failures.map((f) => f.effect).join(' '))}</div>`
      : `<div class="verdict good">${mark('verified')}No active failure for this ${noun}.</div>`}`);
}

export function renderLog(el, log) {
  setHtml(el, log.slice().reverse().map((l) => `<div class="${esc(l.kind)}"><time>${new Date(l.t).toLocaleTimeString()}</time>${esc(l.text)}${l.kind === 'change' ? ` <b>(affected ${l.affectedBefore} to ${l.affectedAfter})</b>` : ''}</div>`).join(''));
}

export function renderConsole(featuresEl, segmentsEl, data) {
  const open = featuresEl.querySelector('details.feature[open]')?.dataset.f;
  featuresEl.innerHTML = data.features.map((f) => `<details class="feature" name="flag" data-f="${esc(f.name)}"${f.name === open ? ' open' : ''}>
    <summary><span class="feature-head"><span class="feature-name">${esc(f.name)}</span><span class="switch ${f.enabled ? 'on' : 'off'}">${f.enabled ? 'On' : 'Off'}</span></span>
      <span class="feature-desc">${esc(f.description)}</span>
      ${f.overrides.map((o) => `<span class="override-tag">${o.enabled ? 'On' : 'Off'} for ${esc(o.segment)}</span>`).join('')}</summary>
    <div class="feature-body">
      ${f.overrides.map((o) => `<div class="override"><span>Segment override: <b>${esc(o.segment)}</b> gets ${o.enabled ? 'On' : 'Off'}</span><button type="button" class="btn small ghost" data-act="remove" data-f="${esc(f.name)}" data-s="${esc(o.segment)}">Remove</button></div>`).join('')}
      <label class="field">For the segment<select aria-label="Segment for ${esc(f.name)}" data-sel="${esc(f.name)}">${data.segments.map((s) => `<option>${esc(s.name)}</option>`).join('')}</select></label>
      <button type="button" class="btn safe wide-btn" data-act="segment" data-f="${esc(f.name)}" data-en="false">Turn off for this segment</button>
      <details class="more"><summary>Other changes</summary><div class="actions">
        <button type="button" class="btn small" data-act="segment" data-f="${esc(f.name)}" data-en="true">Turn on for this segment</button>
        <button type="button" class="btn small danger" data-act="global" data-f="${esc(f.name)}" data-en="${!f.enabled}">${f.enabled ? 'Turn off for everyone' : 'Turn on for everyone'}</button>
      </div></details>
    </div></details>`).join('');
  segmentsEl.innerHTML = data.segments.map((s) => `<div class="segment"><b>${esc(s.name)}</b> <code>${s.rules.map(esc).join(' AND ')}</code><div class="desc">${esc(s.description)}</div></div>`).join('');
}

/** Side by side: the last failing and last healthy identity the player opened, with differing traits marked. */
export function renderCompare(el, crew, failingId, healthyId) {
  const a = crew.find((c) => c.id === failingId), b = crew.find((c) => c.id === healthyId);
  if (!a || !b) { setHtml(el, ''); return; }
  const rows = Object.keys({ ...a.traits, ...b.traits }).map((k) => `<tr class="${a.traits[k] !== b.traits[k] ? 'differs' : ''}"><th scope="row">${esc(k)}</th><td>${esc(a.traits[k])}</td><td>${esc(b.traits[k])}</td></tr>`).join('');
  setHtml(el, `<table class="compare"><caption>Compare traits. Highlighted rows differ.</caption><thead><tr><th scope="col">Trait</th><th scope="col" class="bad">${esc(a.label)}</th><th scope="col" class="ok">${esc(b.label)}</th></tr></thead><tbody>${rows}</tbody></table>`);
}

export function renderImpact(p) {
  if (p.available === false) return '<p class="fine">No reliable blast-radius estimate is available yet. Flagsmith will decide the outcome once applied.</p>';
  const chips = p.crew.map((c) => `<span class="chip ${c.rescued ? 'fix' : 'collateral'}">${mark(c.rescued ? 'verified' : 'warning')}${esc(c.label)}</span>`).join('');
  return `<div class="ico-head mono-caps"><img src="assets/brand/ui/blast-radius-light.svg" alt="" width="18" height="18">Blast radius (estimate)</div><div class="impact">
      <div class="rescue"><span class="mono-caps dim">Would rescue</span><output>${p.rescues}</output></div>
      <div class="collateral"><span class="mono-caps dim">Collateral</span><output>${p.collateral}</output></div>
      <div><span class="mono-caps dim">Blast radius</span><output>${p.count}/${p.total}</output></div></div>
    <div class="chips" aria-label="Affected by this change">${chips}</div>`;
}

/** The CLI command equivalent to a change made through the Admin API (syntax of @flagsmith/cli 2.0.0). */
/** A name as one shell word: these commands get copied into terminals. */
const word = (name) => (/^[A-Za-z0-9_.:-]+$/.test(name) ? name : `'${String(name).replace(/'/g, "'\\''")}'`);

export function cliFor(a) {
  const seg = a.segment ? ` --segment ${word(a.segment)}` : '';
  if (a.type === 'remove_override') return `flagsmith flag delete ${word(a.feature)}${seg} --yes`;
  return `flagsmith flag update ${word(a.feature)} ${a.enabled ? '--enable' : '--disable'}${seg} --yes`;
}

export const CAPABILITY = { segment_override: 'Segment override', set_flag: 'Environment default (affects everyone)', remove_override: 'Override removal (rollback)' };

/** What Flagsmith is doing for the player right now, built from the live state: evaluations, reasons and recorded calls. */
export function renderFlagsmith(el, s, selectedId) {
  const c = s.crew.find((x) => x.id === selectedId);
  const flags = c ? Object.keys(c.flags).length : Object.keys(s.crew[0]?.flags || {}).length;
  const items = [`<li><b>Identity evaluation</b><p>The app sends each identity's traits to Flagsmith and shows only what comes back: ${flags} flags for each of ${s.total} identities.</p><code>POST /api/v1/identities/</code></li>`];
  if (c) {
    const targeted = Object.entries(c.flags).filter(([, f]) => /TARGETING_MATCH/.test(f.reason));
    items.push(targeted.length
      ? `<li><b>Evaluation reason</b><p><code>${esc(targeted[0][0])}</code> was decided by a rule: <code>${esc(targeted[0][1].reason)}</code></p></li>`
      : '<li><b>Evaluation reason</b><p><code>STATIC</code> means the environment default decided. No segment targets this identity yet.</p></li>');
  }
  for (const change of s.log.filter((l) => l.kind === 'change' && l.action).slice(-3)) {
    items.push(`<li class="did"><b>${esc(CAPABILITY[change.action.type])}</b><p>Affected went from ${change.affectedBefore} to ${change.affectedAfter}, with no redeploy.</p>
      <ul>${(change.calls || []).map((x) => `<li><code>${esc(x)}</code></li>`).join('')}</ul><p class="cli"><code>${esc(cliFor(change.action))}</code></p></li>`);
  }
  setHtml(el, `<ol>${items.join('')}</ol>`);
}
