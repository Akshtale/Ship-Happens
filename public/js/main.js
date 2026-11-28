import { $, $$, api, esc, fmtTime, announce, toast, store, reducedMotion, setHtml } from './util.js';
import { beep, jingle, alarm, isMuted, setMuted } from './audio.js';
import { startStars } from './stars.js';
import { renderShip } from './ship.js';
import { renderSystems, renderCrew, renderInspector, renderLog, renderConsole, renderImpact, mark } from './views.js';
import { createCoach } from './coach.js';

const EXPERIMENT_MISSION = 'oxygen-crisis';
let stateVersion = 0;
const state = { mission: null, snap: null, console: null, sel: null, seenFailing: false, proposed: false, lastStatus: null, pending: null, poll: null, variant: 'control', diagnosedSent: false };
const coach = createCoach();

function player() {
  let id = store.get('sh_player');
  if (!id) { id = 'p-' + crypto.randomUUID().slice(0, 12); store.set('sh_player', id); }
  return id;
}
const track = async (event) => {
  try {
    let r = await api('POST', '/experiment/event', { player: player(), event });
    if (!r.accepted && r.reason === 'not-exposed') { // e.g. the bridge restarted since this player was exposed: re-expose, retry once
      await api('POST', '/experiment/assign', { player: player() });
      r = await api('POST', '/experiment/event', { player: player(), event });
    }
  } catch { /* experiment is optional */ }
};

/* ---------------- title screen ---------------- */
const TRANSMISSION = ['VESSEL: SS PRODUCTION', 'STATUS: CRITICAL', 'LAST DEPLOYMENT: 7 MINUTES AGO', 'CAUSE: UNKNOWN', '', 'YOU ARE THE LAST ENGINEER ONLINE.'].join('\n');

function typeTransmission() {
  const out = $('#transmission');
  if (reducedMotion()) { out.textContent = TRANSMISSION; return; }
  out.textContent = '';
  let i = 0;
  const tick = () => { if (i <= TRANSMISSION.length) { out.textContent = TRANSMISSION.slice(0, i++); setTimeout(tick, 16); } };
  tick();
}

async function showTitle() {
  clearInterval(state.poll);
  $('#game').hidden = true; $('#title').hidden = false;
  document.body.classList.remove('red-alert');
  coach.stop();
  typeTransmission();
  const box = $('#missions');
  for (;;) {
    try {
      const h = await api('GET', '/health');
      if (h.initError) { box.innerHTML = `<p role="alert">${esc(h.initError)}</p>`; return; }
      if (h.ready) break;
    } catch { /* bridge still starting */ }
    box.innerHTML = '<p class="dim">Booting self-hosted Flagsmith and provisioning flags…</p>';
    await new Promise((r) => setTimeout(r, 2000));
  }
  const missions = await api('GET', '/missions');
  const icon = (name) => `<span class="chipico"><img src="assets/brand/ui/${name}-light.svg" alt="" width="24" height="24"></span>`;
  const missionIcon = (m) => (m.generated ? 'repair' : /oxygen|life|air/.test(m.id) ? 'life-support' : 'flag-target');
  box.innerHTML = missions.map((m) => `<button type="button" class="mission-card" data-id="${esc(m.id)}">
      ${icon(missionIcon(m))}
      <span class="meta"><span>${'★'.repeat(m.difficulty)}${'☆'.repeat(Math.max(0, 3 - m.difficulty))} · ${Math.round(m.timeLimitSec / 60)} min</span>${m.generated ? '<span class="tag">Director</span>' : ''}</span>
      <h3>${esc(m.title)}</h3><span class="dim">${esc(m.ship)}</span><span class="go">Enter control room →</span></button>`).join('')
    + `<button type="button" class="mission-card director" id="director">${icon('preview')}<span class="meta"><span class="tag">Template-driven</span></span><h3>Chaos Director</h3><span class="dim">Generates a brand-new incident. Asks for your approval first, then proves it is solvable.</span><span class="go">Generate an incident →</span></button>`;
  $$('.mission-card[data-id]', box).forEach((b) => (b.onclick = () => enter(b.dataset.id)));
  $('#director').onclick = proposeIncident;
  const q = new URLSearchParams(location.search).get('mission');
  if (q && missions.some((m) => m.id === q)) { history.replaceState(null, '', location.pathname); enter(q); } // deep link is consumed once
}

/* ---------------- game ---------------- */
const SCENES = {
  space: { systems: 'Vessel systems', crew: 'Crew', inspector: 'Crew inspector', log: "Captain's log" },
  commerce: { systems: 'Checkout pipeline', crew: 'Customers', inspector: 'Customer inspector', log: 'Incident log' },
};
function applyScene(scene) {
  const t = SCENES[scene] || SCENES.space;
  for (const el of document.querySelectorAll('[data-lbl]')) el.textContent = t[el.dataset.lbl];
}

async function enter(id) {
  beep(660, 0.08);
  stateVersion += 1; clearInterval(state.poll); // drop any in-flight poll from the previous mission
  state.mission = id; state.sel = null; state.seenFailing = false; state.proposed = false; state.diagnosedSent = false;
  $('#title').hidden = true; $('#game').hidden = false;
  state.variant = 'control';
  if (id === EXPERIMENT_MISSION) {
    try { state.variant = (await api('POST', '/experiment/assign', { player: player() })).variant; } catch { /* experiment is optional */ }
  }
  state.snap = await api('POST', `/missions/${id}/start`, { player: player() });
  state.lastStatus = 'running';
  $('#missionName').textContent = `${state.snap.mission.ship} · ${state.snap.mission.title}`;
  applyScene(state.snap.mission.scene);
  $('#envName').textContent = id;
  $('#objective').textContent = state.snap.mission.scene === 'commerce' ? 'Find what the failing customers share, then fix it with the smallest blast radius.' : 'Find what the failing crew share, then fix it with the smallest blast radius.';
  coach.start(id === EXPERIMENT_MISSION && state.variant === 'coach');
  render(); await loadConsole();
  clearInterval(state.poll); state.poll = setInterval(refresh, 1000);
  announce(`Mission started. ${state.snap.affected} of ${state.snap.total} crew affected.`);
}

// A poll that was already in flight when an action completed can return STALE state after the action's fresh state.
// Without this guard the status flips resolved -> running -> resolved and the debrief opens a second time.
async function refresh() {
  const v = ++stateVersion;
  let next;
  try { next = await api('GET', `/missions/${state.mission}/state`); } catch { return; }
  if (v !== stateVersion) return; // superseded by a newer response or an applied action
  state.snap = next;
  render(); onStatus();
}

function onStatus() {
  const s = state.snap;
  if (s.status === state.lastStatus) return;
  state.lastStatus = s.status;
  if (s.status === 'resolved' || s.status === 'failed') {
    coach.stop(); loadConsole(); showDebrief();
    if (s.status === 'resolved') track('resolved');
  }
}

function render() {
  const s = state.snap; if (!s) return;
  const t = $('#timer');
  t.value = fmtTime(s.status === 'ready' ? s.mission.timeLimitSec : s.remaining);
  t.className = s.status === 'running' && s.remaining < 60 ? 'bad' : '';
  const a = $('#affected'); a.value = `${s.affected}/${s.total}`; a.className = s.affected ? 'bad' : 'ok';
  const st = $('#status');
  st.value = { running: s.affected ? 'INCIDENT' : 'VERIFYING', resolved: 'RESOLVED', failed: 'LOST', ready: 'READY' }[s.status];
  st.className = s.status === 'resolved' ? 'ok' : s.status === 'failed' ? 'bad' : s.affected ? 'warn' : 'ok';
  const alert = s.status === 'running' && s.affected > 0;
  if (alert && !document.body.classList.contains('red-alert')) alarm();
  document.body.classList.toggle('red-alert', alert);

  const ship = renderShip(s.systems, s.mission.scene);
  $('#vessel').dataset.layout = ship.layout;
  setHtml($('#ship'), ship.html);
  renderSystems($('#systems'), s.systems);
  renderCrew($('#crew'), s.crew, state.sel);
  renderInspector($('#inspector'), s.crew, state.sel);
  renderLog($('#log'), s.log);
  const hint = $('#btnHint');
  hint.textContent = `Hint ${s.hints.used}/${s.hints.total}`;
  hint.title = `Reveals a hint. Costs ${s.hints.cost} points each.`;
  hint.disabled = s.status !== 'running' || s.hints.used >= s.hints.total;
  coach.update({ crew: s.crew, sel: state.sel, seenFailing: state.seenFailing, proposed: state.proposed });
}

async function loadConsole() {
  state.console = await api('GET', `/missions/${state.mission}/console`);
  renderConsole($('#features'), $('#segments'), state.console);
}

/* crew selection (event delegation: the grid re-renders every second) */
$('#crew').addEventListener('click', (e) => {
  const card = e.target.closest('.crew-card'); if (!card) return;
  state.sel = card.dataset.id;
  const c = state.snap.crew.find((x) => x.id === state.sel);
  if (c && c.failing) {
    state.seenFailing = true;
    if (!state.diagnosedSent) { state.diagnosedSent = true; track('diagnosed'); }
  }
  beep(880, 0.04); render();
  if (matchMedia('(max-width: 1080px)').matches) setTab('inspect');
});

/* ---------------- console actions + approval ---------------- */
$('#features').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const feature = b.dataset.f;
  if (b.dataset.act === 'global') return propose({ type: 'set_flag', feature, enabled: b.dataset.en === 'true' });
  const segment = b.dataset.act === 'remove' ? b.dataset.s : $(`[data-sel="${CSS.escape(feature)}"]`).value;
  if (b.dataset.act === 'remove') return propose({ type: 'remove_override', feature, segment });
  propose({ type: 'segment_override', feature, segment, enabled: b.dataset.en === 'true' });
});

const dlg = { approve: $('#dlgApprove'), debrief: $('#dlgDebrief'), post: $('#dlgPost'), help: $('#dlgHelp') };

async function propose(action) {
  if (state.snap.status !== 'running') return toast('The mission is not running.', 'error');
  const verb = { set_flag: `${action.enabled ? 'Enable' : 'Disable'} ${action.feature} for EVERYONE`, segment_override: `Override ${action.feature} = ${action.enabled ? 'ON' : 'OFF'} for segment "${action.segment}"`, remove_override: `Remove override on ${action.feature} for "${action.segment}"` }[action.type];
  $('#apTitle').textContent = verb;
  $('#apDiff').textContent = `feature : ${action.feature}\n${action.enabled === undefined ? 'change  : remove segment override' : `enabled : ${action.enabled}`}\n${action.segment ? `segment : ${action.segment}` : 'scope   : all identities in this environment'}`;
  $('#apImpact').innerHTML = '<p class="dim">Asking the server for a proposal…</p>';
  $('#apNote').textContent = 'Applies to the training environment via the Flagsmith Admin API. Recorded in the captain\'s log.';
  $('#apYes').textContent = 'Approve & apply'; $('#apYes').disabled = true;
  state.pending = null;
  dlg.approve.showModal(); alarm();
  try {
    // the server issues a single-use approval bound to exactly this action; approving redeems it
    const p = await api('POST', `/missions/${state.mission}/proposals`, action);
    state.pending = { kind: 'action', proposalId: p.proposalId };
    state.proposed = action.type === 'segment_override';
    $('#apImpact').innerHTML = p.preview ? renderImpact(p.preview) + '<p class="fine">Estimated from the segment rule. Flagsmith decides the real outcome once applied.</p>' : '';
    $('#apYes').disabled = false;
  } catch (e) { $('#apImpact').innerHTML = `<p class="fine" role="alert">${esc(e.message)}</p>`; }
}

async function proposeIncident() {
  try {
    const p = await api('POST', '/director/propose', {});
    state.pending = { kind: 'plan', planId: p.planId };
    $('#apTitle').textContent = `Chaos Director: ${p.summary.title}`;
    $('#apDiff').textContent = `${p.summary.briefing[0]}\n\nexpected affected: ${p.summary.expectedAffected}/${p.summary.population}\non approval it will:\n - ${p.willDo.join('\n - ')}`;
    $('#apImpact').innerHTML = '';
    $('#apNote').textContent = 'Nothing has been created yet. The Director is deterministic and template-driven (no LLM).';
    $('#apYes').textContent = 'Approve & create'; $('#apYes').disabled = false;
    dlg.approve.showModal();
  } catch (e) { toast(e.message, 'error'); }
}

$('#apNo').onclick = () => { state.pending = null; dlg.approve.close(); };
dlg.approve.addEventListener('cancel', () => { state.pending = null; });
$('#apYes').onclick = async () => {
  const pending = state.pending; state.pending = null;
  if (!pending) return dlg.approve.close();
  const btn = $('#apYes'); btn.disabled = true; btn.textContent = 'Working…';
  try {
    if (pending.kind === 'plan') {
      const r = await api('POST', '/director/approve', { planId: pending.planId, approver: 'engineer' });
      toast(`Incident created and self-verified: ${r.selfCheck.startedBroken} affected at start, surgical fix → grade ${r.selfCheck.grade}.`);
      dlg.approve.close(); return showTitle();
    }
    const r = await api('POST', `/missions/${state.mission}/actions`, { proposalId: pending.proposalId, approver: 'engineer' });
    stateVersion++; state.snap = r.state; beep(r.affectedAfter < r.affectedBefore ? 784 : 180, 0.2, 'triangle', 0.05);
    dlg.approve.close(); render(); await loadConsole(); onStatus();
  } catch (e) { dlg.approve.close(); toast(e.message, 'error'); } finally { btn.disabled = false; }
};

/* ---------------- debrief, postmortem ---------------- */
function showDebrief() {
  const s = state.snap, r = s.result; if (!r) return;
  $('#dbGrade').textContent = r.grade; $('#dbGrade').className = 'grade ' + r.grade;
  $('#dbTitle').textContent = s.status === 'resolved' ? (r.grade === 'S' ? 'Ship saved — surgically' : 'Ship saved — with collateral') : 'Ship lost';
  $('#dbText').textContent = r.text;
  $('#dbStats').innerHTML = s.status === 'resolved'
    ? [['Score', r.score], ['Time', fmtTime(r.elapsedSec)], ['Changes', r.actions], ['Hints', r.hints], ['Collateral', r.collateral]].map(([k, v]) => `<div class="stat"><label>${k}</label><output>${v}</output></div>`).join('')
    : `<div class="stat"><label>Still affected</label><output>${r.affected}</output></div>`;
  $('#dbVerify').innerHTML = r.verifiedByFlagsmith ? `${mark('verified', 'lg')}Verified by re-evaluating every identity against live Flagsmith.` : `${mark('warning', 'lg')}Look at what the failing crew have in common.`;
  dlg.debrief.showModal(); jingle(s.status === 'resolved');
  announce(`${s.status === 'resolved' ? 'Ship saved' : 'Ship lost'}. Grade ${r.grade}.`);
}
$('#dbClose').onclick = () => dlg.debrief.close();
$('#dbAgain').onclick = async () => { dlg.debrief.close(); await api('POST', `/missions/${state.mission}/reset`, {}); enter(state.mission); };
$('#dbRec').onclick = async () => {
  try {
    const rec = await api('GET', `/missions/${state.mission}/recorder`);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(rec, null, 2)], { type: 'application/json' }));
    a.download = `flight-recorder-${state.mission}.json`; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) { toast(e.message, 'error'); }
};
$('#dbPost').onclick = async () => {
  try { $('#pmBody').textContent = await api('GET', `/missions/${state.mission}/postmortem`); dlg.post.showModal(); } catch (e) { toast(e.message, 'error'); }
};
$('#pmClose').onclick = () => dlg.post.close();
$('#pmCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#pmBody').textContent); toast('Copied.'); } catch { toast('Copy failed.', 'error'); } };

/* ---------------- top bar, tabs, shortcuts ---------------- */
$('#btnReset').onclick = async () => { await api('POST', `/missions/${state.mission}/reset`, {}); enter(state.mission); };
$('#btnMenu').onclick = showTitle;
$('#btnHelp').onclick = () => dlg.help.showModal();
$('#helpClose').onclick = () => dlg.help.close();
$('#btnHint').onclick = async () => {
  try { const h = await api('POST', `/missions/${state.mission}/hint`, {}); if (h.hint) toast('Hint: ' + h.hint); await refresh(); } catch (e) { toast(e.message, 'error'); }
};
function syncSound() { const b = $('#btnSound'); b.textContent = isMuted() ? 'Sound off' : 'Sound on'; b.setAttribute('aria-pressed', String(!isMuted())); }
$('#btnSound').onclick = () => { setMuted(!isMuted()); syncSound(); beep(500, 0.06); };
syncSound();

function setTab(tab) {
  $('#game').dataset.tab = tab;
  $$('.tabbar button').forEach((b) => { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
}
$('.tabbar').addEventListener('keydown', (e) => { // arrow keys / Home / End move between tabs (roving tabindex)
  const tabs = $$('.tabbar button'); const i = tabs.indexOf(document.activeElement);
  if (i < 0 || !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const n = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  setTab(tabs[n].dataset.tab); tabs[n].focus();
});
$$('.tabbar button').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
  if ($('#game').hidden) return;
  if (e.key === 'h' || e.key === 'H') { if (!$('#btnHint').disabled) $('#btnHint').click(); }
  else if (e.key === 'm' || e.key === 'M') $('#btnSound').click();
  else if (e.key === '?') dlg.help.showModal();
});

startStars($('#stars'));
showTitle();
