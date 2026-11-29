import { $, $$, api, esc, fmtTime, announce, toast, store, reducedMotion, setHtml } from './util.js';
import { beep, jingle, isMuted, setMuted } from './audio.js';
import { startStars } from './stars.js';
import { renderShip } from './ship.js';
import { createShip3D, has3d } from './ship3d.js';
import { paintLogos } from './logos.js';
import { startManual, openManual, openManualAt } from './manual.js';
import { startShippy } from './shippy.js';
import { startModels, openModels, restoreModel } from './models-ui.js';
import { renderSystems, renderCompare, renderCrew, renderInspector, renderLog, renderConsole, renderImpact, renderFlagsmith, cliFor, CAPABILITY, mark } from './views.js';
import { createGuide } from './guide.js';
import { startFx, setTheme } from './fx.js';
import { paintIcons } from './icons.js';
import { startShell, setPanel, revealPanel } from './shell.js';

const EXPERIMENT_MISSION = 'oxygen-crisis';
let stateVersion = 0;
const state = { mission: null, snap: null, console: null, sel: null, seenFailing: false, seenHealthy: false, proposed: false, retry: false, cmpFail: null, cmpOk: null, agentTried: [], agentUsed: false, agentPlan: null, missions: [], busy: false, lastStatus: null, pending: null, poll: null, variant: 'control', diagnosedSent: false };
const guide = createGuide({ showTab: (tab) => { revealPanel(tab); setTab(tab); } });

const setTitle = (title, subtitle) => { $('#pageTitle').textContent = title; $('#missionName').textContent = subtitle; document.title = `${title} | Ship Happens`; };

/* the shell shows header and rail controls that fit the current view */
function setView(view, title, subtitle) {
  $('#app').dataset.view = view;
  $('#title').hidden = view !== 'home'; $('#game').hidden = view !== 'game';
  document.body.classList.toggle('in-game', view === 'game');
  setTitle(title, subtitle);
  if (view === 'home') $('#btnMenu').setAttribute('aria-current', 'page'); else $('#btnMenu').removeAttribute('aria-current');
}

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
let titleShip = null;
function showTitleShip() {
  if (titleShip) return;
  const box = $('#titleShip');
  titleShip = createShip3D(box, { showcase: true });
  if (titleShip) return titleShip.update([]);
  box.innerHTML = '<img src="assets/brand/illustrations/orbital-hero-overlay.svg" alt=""><p class="fine">The 3D ship needs WebGL. Turn on hardware (graphics) acceleration in your browser settings, then reload.</p>';
}

const best = (id) => store.get('sh_best_' + id);
const missionIcon = (m) => (m.practice ? 'cap' : m.generated ? 'spark' : m.scene === 'commerce' ? 'cart' : 'oxygen');
const OUTCOME = { S: 'Targeted mitigation', B: 'Mitigated with collateral', F: 'Not contained' };
function missionCard(m, label) {
  const grade = best(m.id);
  return `<button type="button" class="mission-card" data-id="${esc(m.id)}">
      <span class="chipico" data-icon="${missionIcon(m)}"></span>
      <span class="meta"><span>${esc(label)}</span><span>${m.practice ? 'Untimed' : `${Math.round(m.timeLimitSec / 60)} min`}</span>${m.causes > 1 ? '<span>Cause changes each run</span>' : ''}</span>
      <h3>${esc(m.title)}</h3>
      <span class="sub">${esc(m.ship)}${grade && OUTCOME[grade] ? ` <span class="best">${OUTCOME[grade]}</span>` : ''}</span></button>`;
}

async function showTitle() {
  clearInterval(state.poll);
  stateVersion += 1;
  setView('home', 'Overview', 'Feature-flag incident response on self-hosted Flagsmith');
  guide.stop();
  dropVessel();
  showTitleShip();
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
  state.missions = await api('GET', '/missions');
  restoreModel();
  const campaign = state.missions.filter((m) => !m.generated);
  const generated = state.missions.filter((m) => m.generated);
  box.innerHTML = campaign.map((m, i) => missionCard(m, m.practice ? 'Walkthrough' : `Scenario ${i + (campaign[0].practice ? 0 : 1)}`)).join('')
    + `<button type="button" class="mission-card director" id="director"><span class="chipico" data-icon="spark"></span><span class="meta"><span>Generator</span><span>Template-driven</span></span><h3>Chaos Director</h3><span class="sub">Provisions a new scenario in Flagsmith, after you approve it</span></button>`;
  $('#extra').hidden = !generated.length;
  $('#extraSummary').textContent = `Generated incidents (${generated.length})`;
  $('#generated').innerHTML = generated.map((m) => missionCard(m, 'Generated')).join('');
  $$('.mission-card[data-id]').forEach((b) => (b.onclick = () => showBrief(b.dataset.id)));
  paintIcons($('#title'));
  $('#director').onclick = proposeIncident;
  const q = new URLSearchParams(location.search).get('mission');
  if (q && state.missions.some((m) => m.id === q)) { history.replaceState(null, '', location.pathname); enter(q, 'base'); } // links and scripts get the same incident every time // deep link is consumed once
}

/* the briefing comes before the clock: story and win conditions first, then the player chooses to start */
function showBrief(id) {
  const m = state.missions.find((x) => x.id === id); if (!m) return;
  const many = m.scene === 'commerce' ? 'customers' : 'crew';
  $('#brShip').textContent = m.ship;
  $('#brTitle').textContent = m.title;
  $('#brStory').innerHTML = m.briefing.map((line) => `<p>${esc(line)}</p>`).join('');
  $('#brReal').innerHTML = m.realWorld ? `<dt>In your product</dt><dd>${esc(m.realWorld.equivalent)}</dd><dt>Why it matters</dt><dd>${esc(m.realWorld.impact)}</dd>` : '';
  $('#brReal').hidden = !m.realWorld;
  $('#brGoals').innerHTML = [
    ['S', 'Targeted mitigation', `Everyone is healthy and no unaffected ${many} lost the feature.`],
    ['B', 'Mitigated with collateral', `Everyone is healthy, but unaffected ${many} lost a feature they could have kept.`],
    ['F', 'Not contained', m.practice ? 'Not possible in the walkthrough.' : 'Time runs out, or a system reaches 0% health.'],
  ].map(([g, name, t]) => `<li><span class="grade-chip ${g}" aria-hidden="true"></span><span><b>${name}.</b> ${t}</span></li>`).join('');
  $('#brClock').textContent = m.practice ? 'Untimed. The next-step guide walks you through each capability.' : `You have ${Math.round(m.timeLimitSec / 60)} minutes from the moment the control room opens.`;
  $('#brGo').onclick = () => { dlg.brief.close(); enter(id); };
  dlg.brief.showModal();
}

/* ---------------- game ---------------- */
const SCENES = {
  space: { systems: 'Vessel systems', crew: 'Crew', inspector: 'Crew inspector', log: 'Incident log', healthy: 'Crew healthy', integrity: 'Hull integrity' },
  commerce: { systems: 'Checkout pipeline', crew: 'Customers', inspector: 'Customer inspector', log: 'Incident log', healthy: 'Customers healthy', integrity: 'Service health' },
};
const nouns = () => (state.snap?.mission.scene === 'commerce' ? { one: 'customer', many: 'customers' } : { one: 'crew member', many: 'crew' });
function applyScene(scene) {
  const t = SCENES[scene] || SCENES.space;
  for (const el of document.querySelectorAll('[data-lbl]')) el.textContent = t[el.dataset.lbl];
}

async function enter(id, variant = 'random') {
  if (state.busy) return;
  state.busy = true;
  beep(660, 0.08);
  stateVersion += 1; clearInterval(state.poll); // drop any in-flight poll from the previous mission
  state.mission = id; state.sel = null; state.snap = null; state.seenFailing = false; state.seenHealthy = false; state.proposed = false; state.retry = false; state.diagnosedSent = false;
  state.cmpFail = null; state.cmpOk = null; state.agentTried = []; state.agentUsed = false; setDetails('inspect');
  if (titleShip) { titleShip.destroy(); titleShip = null; }
  setView('game', 'Control room', 'Loading mission…'); $('#loading').hidden = false;
  window.scrollTo(0, 0);
  guide.stop(); setTab('ship');
  for (const sel of ['#features', '#segments', '#crew', '#log', '#fsWork']) { const el = $(sel); el.innerHTML = ''; el.__html = undefined; }
  try {
    state.variant = 'control';
    if (id === EXPERIMENT_MISSION) {
      try { state.variant = (await api('POST', '/experiment/assign', { player: player() })).variant; } catch { /* experiment is optional */ }
    }
    const entered = stateVersion;
    state.snap = await api('POST', `/missions/${id}/start`, { player: player(), variant });
    if (entered !== stateVersion) return; // the player left while it was loading
    state.lastStatus = 'running';
    setTitle(state.snap.mission.title, state.snap.mission.ship);
    applyScene(state.snap.mission.scene);
    $('#envName').textContent = id;
    // on the experiment mission Flagsmith's variant decides how much help the guide gives; elsewhere everyone gets all of it
    guide.start({ words: nouns(), detailed: id !== EXPERIMENT_MISSION || state.variant === 'coach' });
    render(); await loadConsole();
    if (entered !== stateVersion) return;
    state.poll = setInterval(refresh, 1000);
    tell('start', state.snap);
    announce(`Mission started. ${state.snap.affected} of ${state.snap.total} ${nouns().many} affected.`);
  } catch (e) {
    toast(`Could not start the mission: ${e.message}`, 'error');
    showTitle();
  } finally {
    state.busy = false; $('#loading').hidden = true;
  }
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

/** Tell the helper what just happened: counts only, never a cause. */
const tell = (type, s) => window.dispatchEvent(new CustomEvent('sh:event', { detail: { type, affected: s.affected, total: s.total, practice: !!s.mission.practice } }));
function onStatus() {
  const s = state.snap;
  if (s.status === state.lastStatus) return;
  state.lastStatus = s.status;
  if (s.status === 'resolved' || s.status === 'failed') {
    tell(s.status, s);
    guide.stop(); loadConsole(); showDebrief();
    if (s.status === 'resolved') track('resolved');
  }
}

/* the 3D viewport is mounted once per scene and then only fed new status; without a model or WebGL, flat diagrams */
let ship3d = null, ship3dScene = null, ship3dFailed = false;
function dropVessel() { if (ship3d) { ship3d.destroy(); ship3d = null; } }
function renderVessel(s) {
  const scene = s.mission.scene || 'space';
  const wants3d = !ship3dFailed && has3d(scene, s.systems.length);
  if (ship3d && (!wants3d || ship3dScene !== scene)) dropVessel();
  if (wants3d && !ship3d) { ship3d = createShip3D($('#ship'), { scene }); ship3dScene = scene; ship3dFailed = !ship3d; }
  if (ship3d) { $('#vessel').dataset.layout = 'viewport'; ship3d.update(s.systems); return; }
  const ship = renderShip(s.systems);
  $('#vessel').dataset.layout = ship.layout;
  setHtml($('#ship'), ship.html);
}

function render() {
  const s = state.snap; if (!s) return;
  const t = $('#timer');
  t.value = s.mission.practice ? 'Practice' : fmtTime(s.status === 'ready' ? s.mission.timeLimitSec : s.remaining);
  t.className = !s.mission.practice && s.status === 'running' && s.remaining < 60 ? 'bad' : '';
  const a = $('#affected'); a.value = `${s.affected}/${s.total}`; a.className = s.affected ? 'bad' : 'ok';
  const st = $('#status');
  st.value = { running: s.affected ? 'Incident' : 'Verifying', resolved: 'Resolved', failed: 'Lost', ready: 'Ready' }[s.status];
  st.className = s.status === 'resolved' ? 'ok' : s.status === 'failed' ? 'bad' : s.affected ? 'warn' : 'ok';

  renderVessel(s);
  renderSystems($('#systems'), s.systems);
  renderCrew($('#crew'), s.crew, state.sel);
  renderInspector($('#inspector'), s.crew, state.sel, nouns().one);
  renderCompare($('#compare'), s.crew, state.cmpFail, state.cmpOk);
  $('#btnAgent').disabled = s.status !== 'running' || !s.affected;
  renderLog($('#log'), s.log);
  renderFlagsmith($('#fsWork'), s, state.sel);
  const hint = $('#btnHint');
  $('#hintLabel').textContent = `Hint ${s.hints.used}/${s.hints.total}`;
  hint.title = 'Shows the next hint';
  hint.disabled = s.status !== 'running' || s.hints.used >= s.hints.total;
  updateGuide();
}

const updateGuide = () => guide.update({ seenFailing: state.seenFailing, seenHealthy: state.seenHealthy, proposed: state.proposed, retry: state.retry });

async function loadConsole() {
  state.console = await api('GET', `/missions/${state.mission}/console`);
  renderConsole($('#features'), $('#segments'), state.console);
}

/* crew selection (event delegation: the grid re-renders every second) */
$('#crew').addEventListener('click', (e) => {
  const card = e.target.closest('.crew-card'); if (!card) return;
  state.sel = card.dataset.id;
  const c = state.snap.crew.find((x) => x.id === state.sel);
  if (c) { if (c.failing) state.cmpFail = c.id; else state.cmpOk = c.id; }
  setDetails('inspect');
  if (c && c.failing) {
    state.seenFailing = true;
    if (!state.diagnosedSent) { state.diagnosedSent = true; track('diagnosed'); }
  } else if (c && state.seenFailing) state.seenHealthy = true;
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

const dlg = { agent: $('#dlgAgent'), brief: $('#dlgBrief'), approve: $('#dlgApprove'), debrief: $('#dlgDebrief'), post: $('#dlgPost'), help: $('#dlgHelp'), about: $('#dlgAbout') };

let proposalTicket = 0;
async function propose(action, fromAgent = null) {
  const ticket = ++proposalTicket;
  if (state.snap.status !== 'running') return toast('The mission is not running.', 'error');
  const verb = { set_flag: `${action.enabled ? 'Enable' : 'Disable'} ${action.feature} for EVERYONE`, segment_override: `Override ${action.feature} = ${action.enabled ? 'ON' : 'OFF'} for segment "${action.segment}"`, remove_override: `Remove override on ${action.feature} for "${action.segment}"` }[action.type];
  $('#apTitle').textContent = verb;
  $('#apDiff').textContent = `feature : ${action.feature}\n${action.enabled === undefined ? 'change  : remove segment override' : `enabled : ${action.enabled}`}\n${action.segment ? `segment : ${action.segment}` : 'scope   : all identities in this environment'}`;
  $('#apImpact').innerHTML = '<p class="dim">Asking the server for a proposal…</p>';
  $('#apNote').textContent = 'Best result: everyone failing is rescued and collateral is 0. This is applied through the Flagsmith Admin API and recorded in the log.';
  $('#apYes').textContent = 'Approve & apply'; $('#apYes').disabled = true;
  state.pending = null;
  $('#apFlagsmith').innerHTML = `<span>Flagsmith ${esc(CAPABILITY[action.type].toLowerCase())}. The same change from the CLI:</span><code>${esc(cliFor(action))}</code>`;
  dlg.approve.showModal();
  try {
    // the server issues a single-use approval bound to exactly this action; approving redeems it
    const p = await api('POST', `/missions/${state.mission}/proposals`, action);
    if (ticket !== proposalTicket || !dlg.approve.open) return;
    state.pending = { kind: 'action', proposalId: p.proposalId, agent: fromAgent };
    state.proposed = action.type === 'segment_override'; state.retry = false; updateGuide();
    $('#apImpact').innerHTML = p.preview ? renderImpact(p.preview) + '<p class="fine">Estimated from the segment rule. Flagsmith decides the real outcome once applied.</p>' : '';
    $('#apYes').disabled = false;
  } catch (e) { if (ticket === proposalTicket) $('#apImpact').innerHTML = `<p class="fine" role="alert">${esc(e.message)}</p>`; }
}

async function proposeIncident() {
  try {
    const p = await api('POST', '/director/propose', {});
    state.pending = { kind: 'plan', planId: p.planId };
    $('#apFlagsmith').innerHTML = '';
    $('#apTitle').textContent = `Chaos Director: ${p.summary.title}`;
    $('#apDiff').textContent = `${p.summary.briefing[0]}\n\nexpected affected: ${p.summary.expectedAffected}/${p.summary.population}\non approval it will:\n - ${p.willDo.join('\n - ')}`;
    $('#apImpact').innerHTML = '';
    $('#apNote').textContent = 'Nothing has been created yet. The Director is deterministic and template-driven (no LLM).';
    $('#apYes').textContent = 'Approve & create'; $('#apYes').disabled = false;
    dlg.approve.showModal();
  } catch (e) { toast(e.message, 'error'); }
}

const abort = () => { proposalTicket += 1; state.pending = null; state.proposed = false; if (state.snap) updateGuide(); };
$('#apNo').onclick = () => { abort(); dlg.approve.close(); };
dlg.approve.addEventListener('cancel', abort);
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
    stateVersion++; state.snap = r.state;
    if (r.state.status === 'running' && r.affectedAfter !== r.affectedBefore) tell(r.affectedAfter < r.affectedBefore ? 'better' : 'worse', r.state); beep(r.affectedAfter < r.affectedBefore ? 784 : 180, 0.2, 'triangle', 0.05);
    dlg.approve.close(); render(); await loadConsole(); onStatus();
    if (pending.agent) state.agentUsed = true;
    if (state.snap.status === 'running' && state.snap.affected > 0) {
      state.proposed = false; state.retry = true; updateGuide();
      if (pending.agent) { // the agent verifies its own change: it did not work, so offer the rollback and move on
        const a = pending.agent.proposal;
        state.agentTried.push(a.feature);
        toast('The agent checked Flagsmith: some are still failing. Review the rollback, then ask again.', 'error');
        propose({ type: 'remove_override', feature: a.feature, segment: a.segment });
      }
    }
  } catch (e) { dlg.approve.close(); toast(e.message, 'error'); } finally { btn.disabled = false; }
};

/* ---------------- the incident agent: investigate, propose, wait for the human, verify ---------------- */
/* which investigator answered, in words a viewer can check */
function sourceLine({ kind, model, turns, tokens, ms, fallback }) {
  if (kind === 'model') return `Investigated by the model ${model}: ${turns} model calls, ${Number(tokens).toLocaleString()} tokens, ${(ms / 1000).toFixed(1)} s.`;
  return fallback ? `The model was not used (${fallback}), so the rule-based agent investigated.` : 'Investigated by the rule-based agent (no model).';
}
let agentRun = 0;
async function askAgent(mode = 'auto') {
  if (!state.snap || state.snap.status !== 'running') return;
  state.agentPlan = null;
  const ticket = ++agentRun, mission = state.mission;
  const agentModel = mode === 'rules' ? null : await api('GET', '/agent').then((a) => a.model).catch(() => null);
  if (ticket !== agentRun) return;
  const usingModel = agentModel && mode !== 'rules';
  const stale = () => ticket !== agentRun || mission !== state.mission || !dlg.agent.open;
  $('#agTitle').textContent = 'Investigating…'; $('#agSteps').innerHTML = ''; $('#agResult').innerHTML = ''; $('#agReview').hidden = true; $('#agRules').hidden = true;
  if (!dlg.agent.open) dlg.agent.showModal();
  const started = Date.now();
  // the elapsed seconds sit outside the live region's first announcement, so a screen reader is not told every second
  const waiting = () => { $('#agSource').textContent = usingModel ? `${agentModel} is reading from Flagsmith… ${Math.round((Date.now() - started) / 1000)} s. A local model can take a couple of minutes the first time.` : ''; };
  waiting();
  const clock = setInterval(waiting, 1000);
  try {
    const plan = await api('POST', `/missions/${mission}/agent`, { exclude: state.agentTried, mode });
    clearInterval(clock);
    if (stale()) return;
    $('#agSource').textContent = sourceLine(plan.source);
    $('#agRules').hidden = plan.source.kind !== 'model';
    for (const step of plan.steps) {
      if (stale()) return;
      $('#agSteps').insertAdjacentHTML('beforeend', `<li><b>${esc(step.capability)}</b><p>${esc(step.finding)}</p><code>${esc(step.call)}</code></li>`);
      if (!reducedMotion()) await new Promise((r) => setTimeout(r, 550));
    }
    if (!plan.proposal) { $('#agTitle').textContent = 'No safe change to propose'; $('#agResult').innerHTML = `<p>${esc(plan.reason)}</p>`; return; }
    state.agentPlan = plan;
    $('#agTitle').textContent = 'Proposed mitigation';
    const label = plan.source.kind === 'model'
      ? '<span class="tag">Blast radius checked by code</span><p class="fine">The model’s own reason, which code cannot check:</p>'
      : `<span class="tag confidence ${esc(plan.confidence)}">${esc(plan.confidence)} confidence</span>`;
    $('#agResult').innerHTML = `<div class="agent-proposal">${label}<p>${esc(plan.reason)}</p><code class="block-code">${esc(cliFor(plan.proposal))}</code></div>`;
    $('#agReview').hidden = false; $('#agReview').focus();
  } catch (e) {
    if (stale()) return;
    $('#agSource').textContent = '';
    $('#agTitle').textContent = 'The agent could not finish'; $('#agResult').innerHTML = `<p role="alert">${esc(e.message)}</p>`;
  } finally { clearInterval(clock); }
}
$('#btnAgent').onclick = () => askAgent();
$('#agRules').onclick = () => askAgent('rules');
$('#agClose').onclick = () => dlg.agent.close();
$('#agReview').onclick = () => {
  const plan = state.agentPlan; if (!plan) return;
  dlg.agent.close();
  propose(plan.proposal, plan);
};

/* ---------------- debrief, postmortem ---------------- */
function showDebrief() {
  const s = state.snap, r = s.result; if (!r) return;
  const changes = s.log.filter((l) => l.kind === 'change' && l.action);
  $('#dbGrade').textContent = OUTCOME[r.grade]; $('#dbGrade').className = 'outcome ' + r.grade;
  $('#dbTitle').textContent = s.mission.title;
  $('#dbText').textContent = r.text;
  const cause = (r.cause || []).map((c) => `<p><code>${esc(c.feature)}</code> broke for every identity with <code>${esc(c.rule)}</code>. ${esc(c.effect)}</p>`).join('');
  const used = changes.length
    ? `<ol class="used">${changes.map((l) => `<li><b>${esc(CAPABILITY[l.action.type])}</b> <span class="dim">affected ${l.affectedBefore} to ${l.affectedAfter}</span><code>${esc(cliFor(l.action))}</code></li>`).join('')}</ol>`
    : '<p>No change was made.</p>';
  const rollback = changes.filter((l) => l.action.type === 'segment_override').map((l) => cliFor({ ...l.action, type: 'remove_override' }));
  $('#dbLesson').innerHTML = `<h3>Root cause</h3>${cause}
    <h3>What Flagsmith did</h3>${used}
    ${r.grade !== 'S' && r.solution ? `<h3>The targeted mitigation</h3><code class="block-code">${esc(cliFor({ type: 'segment_override', ...r.solution }))}</code>` : ''}
    ${rollback.length ? `<h3>Rollback</h3>${rollback.map((c) => `<code class="block-code">${esc(c)}</code>`).join('')}` : ''}
    ${s.takeaway ? `<h3>In your own product</h3><p>${esc(s.takeaway)}</p>` : ''}`;
  $('#dbStats').innerHTML = s.status === 'resolved'
    ? [['Time to mitigate', fmtTime(r.elapsedSec)], ['Changes', r.actions], ['Unaffected users who lost the feature', r.collateral], ['Hints', r.hints]].map(([k, v]) => `<div class="stat"><label>${k}</label><output>${v}</output></div>`).join('')
    : `<div class="stat"><label>Still affected</label><output>${r.affected}</output></div>`;
  $('#dbVerify').innerHTML = r.verifiedByFlagsmith ? `${mark('verified', 'lg')}Verified by re-evaluating every identity against Flagsmith.` : `${mark('warning', 'lg')}Compare the traits the affected identities share.`;
  if (r.markedUnhealthy && r.markedUnhealthy.length) $('#dbLesson').insertAdjacentHTML('beforeend', `<h3>Recorded in Flagsmith</h3><p><code>${esc(r.markedUnhealthy.join(', '))}</code> is now marked <b>unhealthy</b> in Flagsmith Feature Health, with the reason, so the team sees that the release still needs a fix.</p>`);
  if (state.agentUsed) $('#dbLesson').insertAdjacentHTML('afterbegin', '<p class="agent-note">The incident agent proposed the change. You approved it.</p>');
  else if (s.status === 'resolved' && best(state.mission) !== 'S') store.set('sh_best_' + state.mission, r.grade);
  $('#dbNext').textContent = s.status === 'failed' ? 'All scenarios' : nextMission() ? 'Next scenario' : 'All scenarios';
  dlg.debrief.showModal(); jingle(s.status === 'resolved');
  announce(`${OUTCOME[r.grade]}.`);
}

function nextMission() {
  const campaign = state.missions.filter((m) => !m.generated);
  const at = campaign.findIndex((m) => m.id === state.mission);
  return at >= 0 ? campaign[at + 1] : undefined;
}
$('#dbNext').onclick = async () => {
  const next = state.snap.status === 'resolved' ? nextMission() : undefined;
  dlg.debrief.close();
  await showTitle();
  if (next) showBrief(next.id);
};
$('#dbClose').onclick = () => dlg.debrief.close();
$('#dbAgain').onclick = async () => { // a new run picks a different cause
  dlg.debrief.close();
  try { await api('POST', `/missions/${state.mission}/reset`, {}); } catch (e) { return toast(`Could not reset: ${e.message}`, 'error'); }
  return enter(state.mission);
};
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

/* ---------------- details panel: Inspect, Flagsmith, Log ---------------- */
function setDetails(view) {
  for (const b of $$('.segmented [data-view]')) {
    const on = b.dataset.view === view;
    b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
    $('#view-' + b.dataset.view).hidden = !on;
  }
}
$('.segmented').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) setDetails(b.dataset.view); });
$('.segmented').addEventListener('keydown', (e) => {
  const tabs = $$('.segmented [data-view]'); const i = tabs.indexOf(document.activeElement);
  if (i < 0 || !['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
  const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
  setDetails(next.dataset.view); next.focus();
});

/* ---------------- top bar, tabs, shortcuts ---------------- */
let resetArmed = 0;
function disarmReset() { clearTimeout(resetArmed); resetArmed = 0; const b = $('#btnReset'); b.classList.remove('danger'); b.setAttribute('aria-label', 'Reset mission'); }
$('#btnReset').onclick = async () => {
  if (!resetArmed) {
    const b = $('#btnReset'); b.classList.add('danger'); b.setAttribute('aria-label', 'Press again to reset the mission');
    toast('Press Reset again to restart. Your progress in this run will be lost.');
    resetArmed = setTimeout(disarmReset, 3000);
    return;
  }
  disarmReset();
  try { await api('POST', `/missions/${state.mission}/reset`, {}); } catch (e) { return toast(`Could not reset: ${e.message}`, 'error'); }
  return enter(state.mission, 'same'); // restart the same incident
};
$('#btnMenu').onclick = showTitle;
paintLogos(dlg.about);
$('#btnAbout').onclick = () => dlg.about.showModal();
$('#aboutClose').onclick = () => dlg.about.close();
startManual();
$('#btnHelp').onclick = openManual;
$('#helpClose').onclick = () => dlg.help.close();
$('#btnHint').onclick = async () => {
  try { const h = await api('POST', `/missions/${state.mission}/hint`, {}); if (h.hint) { toast('Hint: ' + h.hint); tell('hint', state.snap); } await refresh(); } catch (e) { toast(e.message, 'error'); }
};
function syncSound() {
  const on = !isMuted();
  $('#soundLabel').textContent = on ? 'Sound on' : 'Sound off';
  $('#soundIcon').dataset.icon = on ? 'soundOn' : 'soundOff';
  $('#btnSound').title = on ? 'Sound on (M)' : 'Sound off (M)';
  paintIcons($('#btnSound'));
}
$('#btnSound').onclick = () => { setMuted(!isMuted()); syncSound(); beep(500, 0.06); };
syncSound();
function syncGuide() { $('#guideLabel').textContent = guide.visible ? 'Guide on' : 'Guide off'; $('#btnGuide').setAttribute('aria-pressed', String(guide.visible)); }
$('#btnGuide').onclick = () => { guide.toggle(); syncGuide(); };
$('#guide').addEventListener('click', () => queueMicrotask(syncGuide)); // "Hide guide" lives inside the guide itself
syncGuide();
const startPractice = () => { const first = state.missions[0]; if (first) showBrief(first.id); else toast('Still starting up. Try again in a moment.'); };
$('#btnStart').onclick = startPractice; $('#btnStartHero').onclick = startPractice;
$('#brBack').onclick = () => dlg.brief.close();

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
  if (e.key === 'm' || e.key === 'M') return $('#btnSound').click();
  if (e.key === '?') return openManual();
  if ($('#game').hidden) return;
  if ((e.key === 'a' || e.key === 'A') && !$('#btnAgent').disabled) return askAgent();
  if (e.key === 'h' || e.key === 'H') { if (!$('#btnHint').disabled) $('#btnHint').click(); }
});

/* Shippy sees what is on screen, never a scenario's answer. Everything it can do is listed here, and none of it changes a flag. */
const running = () => !$('#game').hidden && state.snap && state.snap.status === 'running';
let dashboardUrl = 'http://localhost:8000';
api('GET', '/config').then((c) => { dashboardUrl = c.dashboardUrl; for (const a of $$('[data-dashboard]')) a.href = dashboardUrl; }).catch(() => {});
function shippyContext() {
  const s = $('#game').hidden ? null : state.snap;
  if (!s) return { view: 'home', scenarios: state.missions };
  return {
    view: 'game', title: s.mission.title, practice: !!s.mission.practice, status: s.status, affected: s.affected, total: s.total, remaining: s.remaining, noun: nouns().one,
    people: s.crew.map((c) => ({ id: c.id, label: c.label, traits: c.traits, flags: c.flags, failing: c.failing, errors: c.failures.map((f) => f.effect) })),
    flags: (state.console && state.console.features) || [], segments: (state.console && state.console.segments) || [],
    log: s.log.map((l) => l.text), scenarios: state.missions, selected: state.sel, seenFailing: state.seenFailing, seenHealthy: state.seenHealthy,
  };
}
startShippy({
  context: shippyContext,
  actions: {
    manual: (chapter) => openManualAt(chapter ?? 0),
    about: () => dlg.about.showModal(),
    models: () => openModels(),
    start: () => startPractice(),
    scenario: async (id) => { if (!$('#game').hidden) await showTitle(); showBrief(id); },
    home: () => showTitle(),
    theme: (name) => setTheme(name === 'light' ? 'light' : 'dark', $('#btnShippy')),
    dashboard: () => { window.open(dashboardUrl, '_blank', 'noopener,noreferrer'); },
    panel: (side) => (running() ? setPanel(side === 'right' ? 'right' : 'left') : false),
    details: (view) => (running() ? setDetails(view) : false),
    select: (id) => { const card = running() && [...$$('.crew-card')].find((c) => c.dataset.id === id); if (!card) return false; card.click(); return true; },
    agent: () => (running() && !$('#btnAgent').disabled ? askAgent() : false),
    hint: () => (running() && !$('#btnHint').disabled ? $('#btnHint').click() : false),
  },
});
startModels();

paintIcons();
startShell();
startFx();
startStars($('#stars'));
showTitle();
