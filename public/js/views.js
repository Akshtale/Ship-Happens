import { esc, applyDynamic, setHtml } from './util.js';

const ECG_OK = 'M0 11 H18 L22 3 L27 19 L31 11 H58 H78 L82 3 L87 19 L91 11 H118 H138 L142 3 L147 19 L151 11 H178';
const ECG_FLAT = 'M0 11 H180';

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
    <div class="sys-top"><span>${esc(s.label)}</span><span class="state">${esc(s.status)}</span></div>
    <div class="meter" role="meter" aria-label="${esc(s.label)} health" aria-valuemin="0" aria-valuemax="100"><i></i></div></div>`).join(''));
  if (changed) el.__meters = null;
  const meters = el.__meters || (el.__meters = [...el.querySelectorAll('.meter')]);
  systems.forEach((s, i) => {
    const m = meters[i]; if (!m) return;
    m.setAttribute('aria-valuenow', String(s.health));
    m.firstElementChild.style.setProperty('--w', String(s.health));
  });
}

export function renderCrew(el, crew, selectedId) {
  setHtml(el, crew.map((c) => {
    const k = crewClass(c);
    return `<button type="button" class="crew-card ${k}" data-id="${esc(c.id)}" aria-pressed="${c.id === selectedId}">
      <span class="name">${esc(c.label)}</span>
      <span class="status"><span>${STATUS_TEXT[k]}</span></span>
      <svg class="ecg" viewBox="0 0 120 22" preserveAspectRatio="none" aria-hidden="true"><path class="beat" d="${k === 'fail' ? ECG_FLAT : ECG_OK}"/></svg>
    </button>`;
  }).join(''));
}

export function renderInspector(el, crew, selectedId) {
  const c = crew.find((x) => x.id === selectedId);
  if (!c) { el.className = 'inspector-empty'; setHtml(el, 'Select a crew member to see the traits Flagsmith received and exactly how each flag was evaluated for them.'); return; }
  el.className = '';
  setHtml(el, `<div><b>${esc(c.label)}</b> <span class="dim">(${esc(c.id)})</span></div>
    <dl class="kv">${Object.entries(c.traits).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <div class="mono-caps dim">Flagsmith evaluation</div>
    ${Object.entries(c.flags).map(([k, f]) => `<div class="eval-row">
      <span class="switch ${f.enabled ? 'on' : 'off'}">${f.enabled ? 'ON' : 'OFF'}</span> <b>${esc(k)}</b>
      <div class="reason ${/TARGETING/.test(f.reason) ? 'match' : ''}">reason: ${esc(f.reason)}</div></div>`).join('')}
    ${c.failing
      ? `<div class="verdict bad">${mark('critical')}${esc(c.failures.map((f) => f.effect).join(' '))}</div>`
      : `<div class="verdict good">${mark('verified')}No active failure for this crew member.</div>`}`);
}

export function renderLog(el, log) {
  setHtml(el, log.slice().reverse().map((l) => `<div class="${esc(l.kind)}"><time>${new Date(l.t).toLocaleTimeString()}</time>${esc(l.text)}${l.kind === 'change' ? ` <b>(affected ${l.affectedBefore} → ${l.affectedAfter})</b>` : ''}</div>`).join(''));
}

export function renderConsole(featuresEl, segmentsEl, data) {
  featuresEl.innerHTML = data.features.map((f) => `<article class="feature" data-f="${esc(f.name)}">
    <div class="feature-head"><span class="feature-name">${esc(f.name)}</span><span class="switch ${f.enabled ? 'on' : 'off'}">${f.enabled ? 'ENABLED' : 'DISABLED'}</span></div>
    <div class="feature-desc">${esc(f.description)}</div>
    ${f.overrides.map((o) => `<div class="override"><span>↳ segment override <b>${esc(o.segment)}</b> → ${o.enabled ? 'ON' : 'OFF'}</span><button type="button" class="btn small ghost" data-act="remove" data-f="${esc(f.name)}" data-s="${esc(o.segment)}">Remove</button></div>`).join('')}
    <div class="actions">
      <button type="button" class="btn small danger" data-act="global" data-f="${esc(f.name)}" data-en="${!f.enabled}">${f.enabled ? 'Disable for everyone' : 'Enable for everyone'}</button>
      <select aria-label="Segment for ${esc(f.name)}" data-sel="${esc(f.name)}">${data.segments.map((s) => `<option>${esc(s.name)}</option>`).join('')}</select>
      <button type="button" class="btn small safe" data-act="segment" data-f="${esc(f.name)}" data-en="false">Override off</button>
      <button type="button" class="btn small" data-act="segment" data-f="${esc(f.name)}" data-en="true">Override on</button>
    </div></article>`).join('');
  segmentsEl.innerHTML = data.segments.map((s) => `<div class="segment"><b>${esc(s.name)}</b> <code>${s.rules.map(esc).join(' AND ')}</code><div class="desc">${esc(s.description)}</div></div>`).join('');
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
