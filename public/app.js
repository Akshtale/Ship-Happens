/* SHIP HAPPENS front-end. All truth comes from the bridge, which asks real Flagsmith. */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let mission = null, state = null, consoleData = null, sel = null, poll = null, lastStatus = null, pendingAction = null;

const api = async (method, path, body) => {
  const r = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};

/* ---------- audio (tiny WebAudio alarm; muted until first click) ---------- */
let actx = null;
const beep = (f = 440, d = 0.12, type = 'square', v = 0.03) => {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = f; g.gain.value = v; o.connect(g); g.connect(actx.destination);
    o.start(); o.stop(actx.currentTime + d);
  } catch { /* audio is optional */ }
};
const jingle = (ok) => (ok ? [523, 659, 784, 1046] : [220, 196, 164]).forEach((f, i) => setTimeout(() => beep(f, 0.18, 'triangle', 0.05), i * 160));

/* ---------- intro ---------- */
async function boot() {
  const lines = ['VESSEL: SS PRODUCTION', 'STATUS: CRITICAL', 'LAST DEPLOYMENT: 7 MINUTES AGO', 'CAUSE: UNKNOWN', '', 'YOU ARE THE LAST ENGINEER ONLINE.'];
  const out = $('typed'); let i = 0, j = 0, buf = '';
  const tick = () => { if (i >= lines.length) return; if (j < lines[i].length) { buf += lines[i][j++]; } else { buf += '\n'; i++; j = 0; } out.textContent = buf; setTimeout(tick, 18); };
  tick();
  for (;;) {
    try {
      const h = await (await fetch('/api/health')).json();
      if (h.initError) { $('missions').innerHTML = `<div class="warn">Flagsmith provisioning failed: ${esc(h.initError)}</div>`; return; }
      if (h.ready) break;
    } catch { /* bridge booting */ }
    $('missions').innerHTML = '<div class="blink muted">Booting self-hosted Flagsmith and provisioning flags…</div>';
    await new Promise((r) => setTimeout(r, 2000));
  }
  const ms = await api('GET', '/missions');
  $('missions').innerHTML = ms.map((m) => `<button class="mcard" data-id="${m.id}"><h4>${esc(m.title)}</h4><small>${esc(m.ship)} · difficulty ${'★'.repeat(m.difficulty)}</small><br><span class="go">▶ ENTER CONTROL ROOM</span></button>`).join('');
  $('missions').insertAdjacentHTML('beforeend', `<button class="mcard" id="director"><h4>🎲 Chaos Director</h4><small>AI-style scenario generator · asks for your approval first</small><br><span class="go">▶ GENERATE A NEW INCIDENT</span></button>`);
  document.querySelectorAll('.mcard[data-id]').forEach((b) => (b.onclick = () => enter(b.dataset.id)));
  $('director').onclick = proposeIncident;
  const q = new URLSearchParams(location.search).get('mission');
  if (q && ms.find((m) => m.id === q)) enter(q);
}

async function enter(id) {
  beep(660, 0.1);
  mission = id;
  $('intro').classList.add('hidden'); $('game').classList.remove('hidden');
  state = await api('POST', `/missions/${id}/start`, { player: 'p-' + Math.random().toString(36).slice(2, 8) });
  lastStatus = 'running'; sel = null;
  $('shipName').textContent = '· ' + state.mission.ship + ' · ' + state.mission.title;
  $('envName').textContent = id;
  render(); await loadConsole();
  clearInterval(poll); poll = setInterval(refresh, 1000);
}

async function refresh() {
  try { state = await api('GET', `/missions/${mission}/state`); } catch { return; }
  render();
  if (state.status !== lastStatus) { onStatus(state.status); lastStatus = state.status; }
}

function onStatus(s) {
  document.body.classList.toggle('redalert', s === 'running' && state.affected > 0);
  if (s === 'resolved' || s === 'failed') { loadConsole(); showDebrief(); }
}

/* ---------- rendering ---------- */
const fmt = (s) => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
const COLOR = { NOMINAL: '#38f2a0', DEGRADED: '#ffb020', CRITICAL: '#ff4258', RECOVERING: '#4fd8ff' };

function render() {
  const s = state; if (!s) return;
  $('timer').textContent = fmt(s.status === 'running' ? s.remaining : s.status === 'ready' ? s.mission.timeLimitSec : s.remaining);
  $('timer').style.color = s.remaining < 60 && s.status === 'running' ? 'var(--bad)' : '#fff';
  $('affected').textContent = `${s.affected}/${s.total}`;
  $('affected').style.color = s.affected ? 'var(--bad)' : 'var(--ok)';
  const st = { running: s.affected ? 'INCIDENT' : 'VERIFYING', resolved: 'RESOLVED', failed: 'LOST', ready: 'READY' }[s.status];
  $('status').textContent = st; $('status').style.color = s.status === 'resolved' ? 'var(--ok)' : s.status === 'failed' ? 'var(--bad)' : s.affected ? 'var(--warn)' : 'var(--ok)';
  document.body.classList.toggle('redalert', s.status === 'running' && s.affected > 0);

  // ship svg
  const n = s.systems.length, w = 640, rw = 130, gap = 16, x0 = (w - (n * rw + (n - 1) * gap)) / 2;
  $('shipSvg').innerHTML = `<path class="hull" d="M20 100 Q30 30 110 28 L540 28 Q620 30 628 100 Q620 170 540 172 L110 172 Q30 170 20 100Z"/>` +
    s.systems.map((y, i) => {
      const x = x0 + i * (rw + gap);
      return `<g><rect class="room ${y.status}" x="${x}" y="58" width="${rw}" height="84" rx="4"/>
        <text class="roomlabel" x="${x + rw / 2}" y="86" text-anchor="middle">${esc(y.label)}</text>
        <text class="roomstat" x="${x + rw / 2}" y="108" text-anchor="middle" fill="${COLOR[y.status]}">${y.status}</text>
        <text class="roomstat" x="${x + rw / 2}" y="128" text-anchor="middle" fill="${COLOR[y.status]}">${y.health}%</text></g>`;
    }).join('');
  $('systems').innerHTML = s.systems.map((y) => `<div class="sys ${y.status}"><div class="n"><span>${esc(y.label)}</span><span class="st">${y.status}</span></div><div class="bar"><i style="width:${y.health}%"></i></div></div>`).join('');

  // crew
  $('crew').innerHTML = s.crew.map((c) => {
    const cls = c.failing ? 'fail' : (Object.values(c.flags).some((f) => /TARGETING/.test(f.reason)) ? 'saved' : 'ok');
    const sub = c.failing ? 'FAILING' : cls === 'saved' ? 'PROTECTED' : 'OK';
    return `<button class="pip ${cls} ${sel === c.id ? 'sel' : ''}" data-id="${c.id}"><div class="nm">${esc(c.label)}</div><div class="sub">${sub}</div></button>`;
  }).join('');
  document.querySelectorAll('.pip').forEach((p) => (p.onclick = () => { sel = p.dataset.id; beep(880, 0.04); render(); }));
  renderInspector();

  // log
  $('log').innerHTML = s.log.slice().reverse().map((l) => `<div class="${l.kind}"><time>${new Date(l.t).toLocaleTimeString()}</time>${esc(l.text)}${l.kind === 'change' ? ` <b>(affected ${l.affectedBefore} → ${l.affectedAfter})</b>` : ''}</div>`).join('');
}

function renderInspector() {
  const c = state.crew.find((x) => x.id === sel);
  if (!c) return;
  $('inspector').className = '';
  $('inspector').innerHTML = `<b>${esc(c.label)}</b> <span class="muted">(${esc(c.id)})</span>
    <div class="kv">${Object.entries(c.traits).map(([k, v]) => `<span>${esc(k)}</span><span>${esc(v)}</span>`).join('')}</div>
    <div class="muted" style="font-size:11px;letter-spacing:.15em">FLAGSMITH EVALUATION</div>
    ${Object.entries(c.flags).map(([k, f]) => `<div class="flagrow"><span class="sw ${f.enabled ? 'on' : 'off'}">${f.enabled ? 'ON' : 'OFF'}</span> <b>${esc(k)}</b><div class="reason ${/TARGETING/.test(f.reason) ? 't' : ''}">reason: ${esc(f.reason)}</div></div>`).join('')}
    ${c.failing ? `<div class="verdict bad">✖ ${esc(c.failures.map((f) => f.effect).join(' '))}</div>` : `<div class="verdict good">✔ no active failure for this crew member</div>`}`;
}

/* ---------- Flagsmith console ---------- */
async function loadConsole() {
  consoleData = await api('GET', `/missions/${mission}/console`);
  const c = consoleData;
  $('features').innerHTML = c.features.map((f) => `
    <div class="feat" data-f="${f.name}">
      <div class="top"><span class="nm">${esc(f.name)}</span><span class="sw ${f.enabled ? 'on' : 'off'}">${f.enabled ? 'ENABLED' : 'DISABLED'}</span></div>
      <div class="desc">${esc(f.description)}</div>
      ${f.overrides.map((o) => `<div class="ov">↳ segment override: <b>${esc(o.segment)}</b> → ${o.enabled ? 'ON' : 'OFF'} <button class="rm" data-f="${f.name}" data-s="${esc(o.segment)}">remove</button></div>`).join('')}
      <div class="acts">
        <button class="danger" data-act="global" data-f="${f.name}" data-en="${!f.enabled}">${f.enabled ? 'DISABLE for EVERYONE' : 'ENABLE for EVERYONE'}</button>
        <select data-sel="${f.name}">${c.segments.map((s) => `<option>${esc(s.name)}</option>`).join('')}</select>
        <button class="safe" data-act="seg" data-f="${f.name}" data-en="false">override OFF</button>
        <button data-act="seg" data-f="${f.name}" data-en="true">override ON</button>
      </div>
    </div>`).join('');
  $('segments').innerHTML = c.segments.map((s) => `<div class="seg"><span class="nm">${esc(s.name)}</span> <code>${s.rules.map(esc).join(' AND ')}</code><div class="d">${esc(s.description)}</div></div>`).join('');
  document.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => propose(b)));
  document.querySelectorAll('.rm').forEach((b) => (b.onclick = () => ask({ type: 'remove_override', feature: b.dataset.f, segment: b.dataset.s }, `Remove override on ${b.dataset.f} for "${b.dataset.s}"`)));
}

function propose(b) {
  const feature = b.dataset.f, en = b.dataset.en === 'true';
  if (b.dataset.act === 'global') return ask({ type: 'set_flag', feature, enabled: en }, `${en ? 'Enable' : 'Disable'} ${feature} for EVERYONE`);
  const segment = document.querySelector(`[data-sel="${feature}"]`).value;
  ask({ type: 'segment_override', feature, segment, enabled: en }, `Override ${feature} = ${en ? 'ON' : 'OFF'} for segment "${segment}"`);
}

function ask(action, title) {
  if (state.status !== 'running') return;
  pendingAction = action;
  $('apTitle').textContent = title;
  const scope = action.type === 'set_flag' ? 'ALL crew in this environment' : `only identities matching segment "${action.segment}"`;
  $('apDiff').textContent = `POST /api/v1/environments/${mission}/featurestates/\n  feature : ${action.feature}\n  enabled : ${action.enabled === undefined ? '(remove override)' : action.enabled}\n  blast radius : ${scope}`;
  $('approve').classList.remove('hidden'); beep(300, 0.15, 'sawtooth');
}
let pendingPlan = null;
async function proposeIncident() {
  const p = await api('POST', '/director/propose', {});
  pendingPlan = p.planId; pendingAction = null;
  $('apTitle').textContent = 'CHAOS DIRECTOR PROPOSAL: ' + p.summary.title;
  $('apDiff').textContent = `${p.summary.briefing[0]}\n\nexpected affected: ${p.summary.expectedAffected}/${p.summary.population}\nwill, on approval:\n - ${p.willDo.join('\n - ')}`;
  $('approve').classList.remove('hidden'); beep(300, 0.15, 'sawtooth');
}
$('apNo').onclick = () => { $('approve').classList.add('hidden'); pendingAction = null; pendingPlan = null; };
$('apYes').onclick = async () => {
  $('approve').classList.add('hidden');
  if (pendingPlan) {
    const plan = pendingPlan; pendingPlan = null;
    try { const r = await api('POST', '/director/approve', { planId: plan, approver: 'engineer' }); alert(`Incident created and self-verified (starts broken: ${r.selfCheck.startedBroken} affected; surgical fix => grade ${r.selfCheck.grade}).`); } catch (e) { alert(e.message); }
    return boot();
  }
  try {
    const r = await api('POST', `/missions/${mission}/actions`, { ...pendingAction, approved: true, approver: 'engineer' });
    state = r.state; beep(r.affectedAfter < r.affectedBefore ? 784 : 180, 0.2, 'triangle', 0.05);
  } catch (e) { alert(e.message); }
  pendingAction = null; render(); await loadConsole();
  if (state.status !== lastStatus) { onStatus(state.status); lastStatus = state.status; }
};

/* ---------- debrief ---------- */
function showDebrief() {
  const r = state.result; if (!r) return;
  $('dbGrade').textContent = r.grade; $('dbGrade').className = 'grade ' + r.grade;
  $('dbTitle').textContent = state.status === 'resolved' ? (r.grade === 'S' ? 'SHIP SAVED — SURGICALLY' : 'SHIP SAVED — WITH COLLATERAL') : 'SHIP LOST';
  $('dbText').textContent = r.text;
  $('dbStats').innerHTML = state.status === 'resolved'
    ? [['SCORE', r.score], ['TIME', fmt(r.elapsedSec)], ['CHANGES', r.actions], ['COLLATERAL', r.collateral]].map(([a, b]) => `<div class="stat"><label>${a}</label><span>${b}</span></div>`).join('')
    : `<div class="stat"><label>STILL AFFECTED</label><span>${r.affected}</span></div>`;
  $('dbVerify').textContent = r.verifiedByFlagsmith ? '✔ Outcome verified by re-evaluating every identity against live Flagsmith.' : 'Check the console: look for what the affected crew have in common.';
  $('debrief').classList.remove('hidden'); jingle(state.status === 'resolved');
}
$('dbPost').onclick = () => window.open(`/api/missions/${mission}/postmortem`, '_blank');
$('dbClose').onclick = () => $('debrief').classList.add('hidden');
$('dbAgain').onclick = async () => { $('debrief').classList.add('hidden'); await api('POST', `/missions/${mission}/reset`); enter(mission); };
$('btnReset').onclick = async () => { await api('POST', `/missions/${mission}/reset`); enter(mission); };
$('btnMenu').onclick = () => { clearInterval(poll); $('game').classList.add('hidden'); $('intro').classList.remove('hidden'); document.body.classList.remove('redalert'); boot(); };

boot();
