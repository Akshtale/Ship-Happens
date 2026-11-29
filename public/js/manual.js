// The Flight Manual: the app's help as a ship's operating handbook you can leaf through. Two pages to a spread, a hard
// cover that swings open, and pages that turn in 3D (one column without the turning on a phone or with reduced motion).
// All content is fixed text written here, so it is safe to set as HTML.
import { $, reducedMotion } from './util.js';
import { icon } from './icons.js';
import { createShip3D } from './ship3d.js';
import { makeLeaf, dragProgress, shouldFinish } from './pageturn.js';
import * as art from './manual-art.js';

const note = (kind, text) => `<aside class="mn-note ${kind}"><span class="mn-sign" aria-hidden="true">${kind === 'Note' ? 'i' : '!'}</span><div><b>${kind}</b><p>${text}</p></div></aside>`;
const checklist = (title, items) => `<div class="mn-check" role="group" aria-label="${title}"><h4>${title}<button type="button" class="mn-clear">Reset</button></h4>${items
  .map(([challenge, response]) => `<label><input type="checkbox"><span>${challenge}</span><i></i><em>${response}</em></label>`).join('')}</div>`;
const table = (head, rows, cls = '') => `<table class="${cls}"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows
  .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const procedure = (symptom, kind, ...actions) => `<section class="mn-qrh ${kind}"><h4>${symptom}</h4><ol>${actions.map((a) => `<li>${a}</li>`).join('')}</ol></section>`;
const head = (code, title, glyph) => `<header class="mn-head"><span class="mn-num">${code}</span><h3>${title}</h3><span class="mn-glyph">${icon(glyph)}</span></header>`;
const lamp = (cls, text) => `<span class="mn-lamp ${cls}"></span>${text}`;

export const CHAPTERS = [
  {
    code: 'GEN', tab: 'Contents', title: 'Flight Manual', hue: 'a',
    left: `<div class="mn-title"><p class="mn-kicker">Flight operations manual</p><h3>SHIP HAPPENS</h3><p class="mn-sub">Feature-flag incident response</p><div class="mn-sheet">${art.blueprint()}</div><dl><dt>Applies to</dt><dd>Self-hosted Flagsmith 2.295.2</dd><dt>Revision</dt><dd>29 November 2026</dd></dl></div>`,
    right: `${head('0', 'Contents', 'manual')}<ol class="mn-toc">${[
      [1, 'inspect', 'Before you fly', 'What is real, and how to read notices'], [2, 'overview', 'The vessel', '3D model and control room'], [3, 'shield', 'Triage checklist', 'The normal procedure'], [4, 'flag', 'Flagsmith systems', 'How a flag is decided'],
      [5, 'pulse', 'Non-normal procedures', 'When it goes wrong'], [6, 'spark', 'The incident agent', 'What it can and cannot prove'], [7, 'code', 'Your own vessel', 'Use it on your project'], [8, 'help', 'Appendix', 'Controls and terms'],
    ].map(([n, i, name, text]) => `<li data-goto="${n}"><span class="mn-ico">${icon(i)}</span><span><b>${name}</b><small>${text}</small></span><i></i><em>${n}-1</em></li>`).join('')}</ol><p class="mn-hint">Grab a page and pull it across, or use a corner, the arrow keys or the tabs. The incident clock keeps running.</p>`,
  },
  {
    code: '1', tab: 'Intro', title: 'Before you fly', hue: 'b',
    left: `${head('1', 'Before you fly', 'inspect')}<p class="mn-lead">A release works for most users and fails for one group. Find <b>what that group shares</b>, switch the feature off <b>only for them</b>, and prove what changed.</p>${art.triageFlow()}<h4>What is real here</h4><div class="mn-two"><section class="real"><h5>${icon('shield')}Real</h5><ul><li>Flags, segments, identities and overrides in your Flagsmith</li><li>Every evaluation that closes an incident</li><li>The experiment and its computed results</li></ul></section><section class="sim"><h5>${icon('flask')}Simulated</h5><ul><li>The incidents and the people in them</li><li>System health draining over time</li><li>The experiment’s traffic</li></ul></section></div>`,
    right: `<h4>How to read the notices</h4>${note('Warning', 'The action can harm users or is hard to take back. Read it before acting.')}${note('Caution', 'The action has a side effect you may not expect.')}${note('Note', 'Information that helps you do the job.')}<h4>The rule above all others</h4>${note('Warning', 'Do not roll a feature back for everyone when a segment override would protect the same users.')}${art.blastRadius()}`,
  },
  {
    code: '2', tab: 'Vessel', title: 'The vessel and its control room', hue: 'c',
    left: `${head('2', 'The vessel', 'overview')}<div class="mn-plate"><div class="mn-model" data-model="space">${art.blueprint(false)}</div><div class="mn-switch" role="group" aria-label="Model"><button type="button" data-scene="space" aria-pressed="true">Vessel</button><button type="button" data-scene="commerce" aria-pressed="false">Checkout pipeline</button></div><p><b>Plate 2-A.</b> Live model. Drag to rotate; double-click to reset.</p></div><h4>System lamps</h4>${table(['Lamp', 'Meaning'], [[lamp('ok', 'Nominal'), 'No one’s error touches this system'], [lamp('warn', 'Degraded'), 'Someone is failing on it'], [lamp('bad', 'Critical'), 'Failing, with health below 40%'], [lamp('info', 'Recovering'), 'No new errors; health returning']], 'tight')}`,
    right: `<h4>Control room</h4>${art.controlRoom()}${art.cards([['flag', 'Console', 'Flags, release notes, segment rules, changes'], ['inspect', 'Inspect', 'Traits, what Flagsmith returned, comparison'], ['code', 'Flagsmith tab', 'The real API calls behind each change'], ['log', 'Log', 'Every change and who approved it']], 'grid')}`,
  },
  {
    code: '3', tab: 'Checklist', title: 'Normal procedure: incident triage', hue: 'a',
    left: `${head('3', 'Triage checklist', 'shield')}${art.triageFlow()}${checklist('Diagnose', [['Failing person', 'Selected'], ['Healthy person', 'Selected'], ['Traits that differ', 'Noted'], ['Release notes of live flags', 'Read']])}${checklist('Target', [['Segment rule', 'Fits every failing'], ['Same rule', 'Fits no healthy'], ['Suspect flag', 'On for all failing']])}`,
    right: `${checklist('Mitigate', [['Change', 'Segment override, off'], ['Estimated blast radius', 'Reviewed'], ['Rollback command', 'Known'], ['Approval', 'By a person']])}${checklist('Verify', [['Affected count', 'Zero'], ['Healthy people', 'Kept the feature'], ['Incident report', 'Read'], ['Release itself', 'Still to repair']])}${note('Caution', 'The blast radius before approval is an estimate from the segment rule. Flagsmith decides the real result, which is why you verify.')}`,
  },
  {
    code: '4', tab: 'Flagsmith', title: 'Flagsmith systems', hue: 'b',
    left: `${head('4', 'How a flag is decided', 'flag')}${art.decision()}<h4>Reading the reason</h4>${table(['Reason', 'It means'], [['<code>STATIC</code>', 'The environment default decided. Normal when a release is on for everyone'], ['<code>DEFAULT</code>', 'Also the default, as reported once an override exists'], ['<code>TARGETING_<wbr>MATCH; <wbr>segment=…</code>', 'That segment’s override decided']], 'tight')}`,
    right: `<h4>Capabilities used in an incident</h4>${art.cards([['inspect', 'Identity evaluation', 'Traits go in; each flag comes back with a reason'], ['segments', 'Segments', 'A rule over traits, such as suit_firmware < 3'], ['shield', 'Segment override', 'One flag changes for those who match, with no redeploy'], ['pulse', 'Feature Health', 'After the fix the faulty flag is marked unhealthy, with the reason. See the flag’s Health tab'], ['flask', 'Experiments', 'A multivariate flag splits players; Flagsmith computes the result'], ['server', 'Environments', 'One per scenario, so incidents stay apart']])}${note('Note', 'The experiment’s players are simulated with success rates set in a script. It proves the measurement works, not how people behave.')}`,
  },
  {
    code: '5', tab: 'Non-normal', title: 'Non-normal procedures', hue: 'warn',
    left: `${head('5', 'Non-normal procedures', 'pulse')}<p class="mn-lead">Find the symptom, then follow its steps in order.</p>${procedure('Errors continue after your change', 'amber', 'Open someone still failing. Compare with someone healthy.', 'In the console, <b>Remove</b> your override.', 'Pick the next segment or flag, then verify again.')}${procedure('Wrong flag or segment overridden', 'amber', 'Open that flag in the console.', 'Press <b>Remove</b> beside the override, then approve.')}${procedure('No segment fits the failing group', 'blue', 'Do not force one. Compare more people.', 'If causes differ, treat one error at a time.')}`,
    right: `${procedure('People are being harmed and nothing else works', 'red', 'Open <b>Other changes</b> on the suspect flag.', 'Read who would lose the feature.', 'Only then switch it off for everyone.')}${note('Warning', 'A global rollback ends the incident and is graded “Mitigated with collateral”.')}${procedure('You are stuck', 'blue', 'Press <b>Hint</b> (key H).', 'Or ask the agent (key A) and check its evidence.')}${procedure('3D view shows a flat drawing', 'blue', 'Turn on graphics (hardware) acceleration in the browser.', 'Reload. Everything else works without it.')}`,
  },
  {
    code: '6', tab: 'Agent', title: 'The incident agent', hue: 'c',
    left: `${head('6', 'The incident agent', 'spark')}${art.agentLoop()}<p>Choose any model in <b>AI model</b> (Ollama, LM Studio, llama.cpp or any OpenAI-compatible server) and it investigates. Without one, or if it fails, fixed rules do. The window says which answered.</p>`,
    right: `<h4>What code guarantees</h4><p>The proposed segment matches <b>every</b> affected identity and <b>no</b> healthy one in the scenario, and the flag is on for all affected.</p><h4>What nothing guarantees</h4>${note('Warning', 'No check proves the chosen flag causes the errors. Read the evidence before you approve.')}<h4>Measured on eight incidents outside the scenarios</h4>${art.scoreStrip('A 4B model *', 7, 8)}${art.scoreStrip('Fixed rules', 6, 8)}<p class="mn-fine">* qwen3.5:4b, the one we measured; yours will differ. These cases are small, written by us, and not unseen: failures on them led to changes. Both got some wrong.</p>${note('Note', 'A local model can take a couple of minutes the first time it loads.')}`,
  },
  {
    code: '7', tab: 'Your ship', title: 'Your own vessel', hue: 'a',
    left: `${head('7', 'Your own vessel', 'code')}${art.ownPipeline()}<h4>Prepare your project</h4>${art.cards([['flag', 'One flag per risky change', 'It is what can be switched off'], ['log', 'Write what each release needs', 'In the flag description; it links errors to releases'], ['users', 'Send the traits that matter', 'Version, region, plan, schema'], ['segments', 'Create segments', 'For the groups that tend to break']], 'grid')}`,
    right: `<h4>Export the incident</h4><p>A CSV with <code>id</code>, <code>status</code>, <code>error</code>, then one column per trait. The repository has a SQL export and recorders for Node.js and Python.</p><pre class="mn-term"><span class="dim"># read-only</span>\n$ node --env-file=triage.env \\\n    connect/triage.js check\n$ node --env-file=triage.env \\\n    connect/triage.js run incident.csv\n\n<span class="dim"># asks you to type the environment name</span>\n$ … run incident.csv --apply</pre>${note('Caution', 'Only your own logs can show the errors stopped. The tool shows what Flagsmith now serves.')}${note('Note', 'Tested with self-hosted Flagsmith 2.295.2, not with hosted Flagsmith.')}<p><a class="mn-link" href="https://github.com/Akshtale/Ship-Happens/tree/main/connect#readme" target="_blank" rel="noopener noreferrer">${icon('code')}Open the full guide</a></p>`,
  },
  {
    code: '8', tab: 'Appendix', title: 'Controls and terms', hue: 'b',
    left: `${head('8', 'Controls', 'help')}<ul class="mn-keys">${[['A', 'Ask the incident agent'], ['H', 'Show a hint'], ['[ ]', 'Show or hide side panels'], ['M', 'Sound on or off'], ['?', 'Open this manual'], ['← →', 'Turn pages; rotate a 3D view when it has focus'], ['Esc', 'Close']].map(([k, t]) => `<li><span>${k.split(' ').map((x) => `<kbd>${x}</kbd>`).join('')}</span>${t}</li>`).join('')}</ul>${note('Note', '<b>Reset</b> needs two presses and replays the same cause. <b>Run again, new cause</b> picks another where a scenario has several.')}`,
    right: `<h4>Terms</h4>${table(['Term', 'Meaning'], [['Identity', 'One user, tenant, device or service Flagsmith evaluates'], ['Trait', 'A fact about it, such as app version'], ['Blast radius', 'Everyone a change reaches'], ['Collateral', 'Unaffected people who lose a working feature']], 'tight')}<h4>Outcomes</h4>${table(['Outcome', 'When'], [[lamp('ok', 'Targeted mitigation'), 'All healthy, no collateral'], [lamp('warn', 'Mitigated with collateral'), 'All healthy, some lost a feature they could have kept'], [lamp('bad', 'Not contained'), 'Time ran out or a system reached 0%']], 'tight')}<p class="mn-end">End of manual</p>`,
  },
];

/* ---------------- the two covers ---------------- */
const FRONT = -1, BACK = CHAPTERS.length;
const FRONT_COVER = `<div class="mn-hardcover front" data-goto="0" role="button" tabindex="0" aria-label="Open the manual"><img class="mn-cover-mark" src="assets/brand/logo/ship-happens-symbol-light.svg" alt="" width="200" height="200"><p>Flight operations manual</p><img class="mn-cover-word" src="assets/brand/logo/ship-happens-wordmark-light.svg" alt="Ship Happens" width="338" height="106"><span>Feature-flag incident response</span><em>Rev. 29 November 2026</em><u>Open the manual</u></div>`;
const BACK_COVER = `<div class="mn-hardcover back" data-goto="${CHAPTERS.length - 1}" role="button" tabindex="0" aria-label="Open the manual at the last page"><p>Quick reference</p><ol>${[['inspect', 'Diagnose', 'Compare a failing and a healthy identity'], ['segments', 'Target', 'A rule that fits only the failing'], ['shield', 'Mitigate', 'Override for that segment, after approval'], ['pulse', 'Verify', 'Ask Flagsmith again; keep the rollback']]
  .map(([i, name, text]) => `<li>${icon(i)}<b>${name}</b><small>${text}</small></li>`).join('')}</ol><img class="mn-cover-patch" src="assets/brand/logo/mission-patch-sh01.svg" alt="Mission patch SH-01" width="240" height="240"><strong>Break it here, not in production.</strong><span>github.com/Akshtale/Ship-Happens</span><div class="mn-bars" aria-hidden="true">${'<i></i>'.repeat(34)}</div><u>Turn back</u></div>`;

const FLIP_MS = 950;
let at = FRONT, running = null, model = null, modelScene = 'space';

const dialog = () => $('#dlgHelp');
const spread = (i) => dialog().querySelector(`.mn-spread[data-chapter="${i}"]`);
const canFlip = () => !reducedMotion() && matchMedia('(min-width: 861px)').matches && typeof Element.prototype.animate === 'function';

/* ---------------- the live 3D plate ---------------- */
function dropModel() { if (model) { model.destroy(); model = null; } }
function mountModel() {
  dropModel();
  const plate = spread(at)?.querySelector('.mn-model');
  if (!plate || !dialog().open) return;
  plate.innerHTML = art.blueprint(false); // what stays if WebGL is unavailable
  const holder = document.createElement('div');
  holder.className = 'mn-live';
  plate.append(holder);
  model = createShip3D(holder, { showcase: true, scene: modelScene });
  if (model) { plate.classList.add('on'); model.update([]); } else holder.remove();
}

/* ---------------- turning pages ---------------- */
const isCover = (i) => i === FRONT || i === BACK;
// inside a copy, a live 3D plate becomes its blueprint drawing
const tidy = (copy) => { const live = copy.querySelector('.mn-model'); if (live) { live.classList.remove('on'); live.innerHTML = art.blueprint(false); } };

/** Make `index` the spread that is showing, without any animation. */
function lay(index) {
  at = index;
  // every spread is built once and then only hidden, so ticked checklists survive page turns
  for (const s of dialog().querySelectorAll('#mnPages > .mn-spread')) { s.hidden = Number(s.dataset.chapter) !== index; s.classList.remove('slide-next', 'slide-back'); }
  $('#mnPages').scrollTop = 0;
  mark();
  keepFocus();
}

/**
 * Lift a leaf from the spread `from` towards `to`. The new spread is laid underneath at once; the returned turn is
 * then drawn or played, and settled one way (kept) or the other (put back).
 */
function lift(from, to) {
  const book = $('#mnPages');
  const forward = to > from;
  const page = (i, side) => spread(i).querySelector(`.mn-page.${side}`);
  const near = forward ? 'right' : 'left', far = forward ? 'left' : 'right';
  dropModel();
  lay(to);
  for (const p of spread(to).querySelectorAll('.mn-body')) p.scrollTop = 0;
  const bare = page(from, far).classList.contains('mn-void');
  const covered = page(to, far);
  if (bare) covered.classList.add('mn-hold'); // nothing lies there yet, so it must stay empty until the leaf lands
  const leaf = makeLeaf(book, { forward, front: page(from, near), back: page(to, far), under: bare ? null : page(from, far), rigid: isCover(from) || isCover(to), tidy });
  const turn = {
    from, to, forward, leaf,
    settle(keep) {
      if (running !== turn) return;
      running = null;
      leaf.remove();
      covered.classList.remove('mn-hold');
      if (!keep) lay(from);
      mountModel();
    },
    stop() { turn.settle(true); },
  };
  running = turn;
  return turn;
}

function mark() {
  for (const tab of dialog().querySelectorAll('.mn-tabs button')) {
    const on = Number(tab.dataset.goto) === at;
    tab.setAttribute('aria-current', on ? 'page' : 'false');
    if (on) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  $('#helpTitle').textContent = at === FRONT ? 'Front cover' : at === BACK ? 'Back cover' : CHAPTERS[at].title;
  $('#mnFolio').textContent = at === FRONT ? 'Front cover' : at === BACK ? 'Back cover' : `${at + 1} of ${CHAPTERS.length}`;
  $('#mnPrev').disabled = at === FRONT;
  $('#mnNext').disabled = at === BACK;
  $('#mnNext').textContent = at === FRONT ? 'Open the manual' : at === CHAPTERS.length - 1 ? 'Close the book' : 'Next page';
  $('#mnPrev').textContent = at === 0 ? 'Front cover' : 'Previous page';
  const book = $('#mnPages');
  book.dataset.read = String(at); // the page stacks at the edges thicken and thin as you go
  // a closed book sits in the middle of the table
  book.classList.toggle('shut-front', at === FRONT);
  book.classList.toggle('shut-back', at === BACK);
  $('#mnProgress').value = at + 2;
}

/** Turning a page can hide or disable whatever had focus; without focus inside the book the arrow keys go dead. */
function keepFocus() {
  const active = document.activeElement;
  if (!dialog().contains(active) || active.disabled || active.closest('[hidden]')) dialog().focus({ preventScroll: true });
}

function show(index, animate = true) {
  if (running) running.stop();
  const to = Math.max(FRONT, Math.min(BACK, index));
  const from = at;
  const direction = Math.sign(to - from);
  if (animate && direction && canFlip()) {
    const turn = lift(from, to);
    return turn.leaf.play(1, isCover(from) || isCover(to) ? 1100 : FLIP_MS, () => turn.settle(true));
  }
  dropModel();
  lay(to);
  for (const p of spread(to).querySelectorAll('.mn-body')) p.scrollTop = 0;
  if (animate && direction) spread(to).classList.add(direction > 0 ? 'slide-next' : 'slide-back');
  mountModel();
}

/* ---------------- taking hold of a page ---------------- */
// text that people copy, and things that are used rather than turned
const KEEP = 'button:not(.mn-corner), a, input, label, canvas, pre, code, summary';

function startDragging(root) {
  const book = $('#mnPages');
  let held = null, swallowClick = false;
  root.addEventListener('pointerdown', (e) => {
    swallowClick = false;
    if (e.button !== 0 || !e.target.closest('#mnPages .mn-page') || e.target.closest(KEEP)) return;
    const box = book.getBoundingClientRect();
    const flat = !canFlip();
    const spineX = box.left + box.width / 2;
    held = { id: e.pointerId, x: e.clientX, y: e.clientY, spineX, width: box.width / 2, flat, turn: null, last: { x: e.clientX, t: e.timeStamp }, speed: 0 };
  });
  root.addEventListener('pointermove', (e) => {
    if (!held || e.pointerId !== held.id) return;
    const dx = e.clientX - held.x, dy = e.clientY - held.y;
    if (!held.turn) {
      if (Math.hypot(dx, dy) > 9) swallowClick = true; // a pull, even one that turns nothing, is not a click
      if (Math.abs(dx) < 9 || Math.abs(dx) < Math.abs(dy)) return;
      if (held.flat) return;
      if (running) running.stop();
      const to = at + (dx < 0 ? 1 : -1);
      if (to < FRONT || to > BACK) return;
      held.turn = lift(at, to);
      root.setPointerCapture(held.id);
      book.classList.add('holding');
      window.getSelection()?.removeAllRanges();
    }
    const dt = Math.max(1, e.timeStamp - held.last.t);
    held.speed = ((held.turn.forward ? held.last.x - e.clientX : e.clientX - held.last.x) / dt) * 0.7 + held.speed * 0.3;
    held.last = { x: e.clientX, t: e.timeStamp };
    const p = dragProgress({ startX: held.x, x: e.clientX, spineX: held.spineX, width: held.width, forward: held.turn.forward });
    // pulling up or down bends the sheet more or less and leans it that way
    held.turn.leaf.draw(p, Math.max(22, Math.min(96, 58 + dy * 0.22)), Math.max(-4, Math.min(4, -dy * 0.02)));
    e.preventDefault();
  });
  const release = (e, cancelled) => {
    if (!held || e.pointerId !== held.id) return;
    const { turn, speed, flat, x, y, last } = held;
    held = null;
    book.classList.remove('holding');
    if (!turn) { // without the 3D turn (phone, reduced motion) a swipe changes page
      const dx = e.clientX - x;
      if (flat && !cancelled && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(e.clientY - y) * 1.6) show(at + (dx < 0 ? 1 : -1));
      return;
    }
    swallowClick = true;
    if (running !== turn) return;
    const keep = !cancelled && shouldFinish(turn.leaf.progress, e.timeStamp - last.t > 120 ? 0 : speed);
    const left = keep ? 1 - turn.leaf.progress : turn.leaf.progress;
    turn.leaf.play(keep ? 1 : 0, 180 + left * 520, () => turn.settle(keep), 40);
  };
  root.addEventListener('pointerup', (e) => release(e, false));
  root.addEventListener('pointercancel', (e) => release(e, true));
  // a drag that ends over a corner or the cover must not also count as a click on it
  root.addEventListener('click', (e) => { if (swallowClick) { swallowClick = false; e.stopPropagation(); e.preventDefault(); } }, true);
}

export function startManual() {
  const root = dialog();
  const pages = CHAPTERS.map((c, i) => `<div class="mn-spread hue-${c.hue}" data-chapter="${i}" hidden>${['left', 'right'].map((side, n) =>
    `<article class="mn-page ${side}"><div class="mn-body">${c[side]}</div><footer><span>SHIP HAPPENS FLIGHT MANUAL</span><b>${c.code}-${n + 1}</b></footer><button type="button" class="mn-corner" data-turn="${n ? 1 : -1}" tabindex="-1" aria-hidden="true"></button></article>`).join('')}</div>`).join('');
  const nothing = (side) => `<article class="mn-page ${side} mn-void" aria-hidden="true"></article>`;
  const cover = (side, art_) => `<article class="mn-page ${side} mn-cover-page">${art_}</article>`;
  $('#mnPages').innerHTML = `<div class="mn-spread" data-chapter="${FRONT}" hidden>${nothing('left')}${cover('right', FRONT_COVER)}</div>${pages}<div class="mn-spread" data-chapter="${BACK}" hidden>${cover('left', BACK_COVER)}${nothing('right')}</div>`;
  const tab = (i, code, name, hue) => `<button type="button" data-goto="${i}" class="hue-${hue}"><b>${code}</b><span>${name}</span></button>`;
  root.querySelector('.mn-tabs').innerHTML = tab(FRONT, '▮', 'Front', 'a') + CHAPTERS.map((c, i) => tab(i, c.code, c.tab, c.hue)).join('') + tab(BACK, '▮', 'Back', 'a');
  root.insertAdjacentHTML('beforeend', art.DEFS);
  for (const item of root.querySelectorAll('.mn-toc li')) { item.tabIndex = 0; item.setAttribute('role', 'button'); }

  root.addEventListener('click', (e) => {
    const target = e.target.closest('[data-goto]');
    if (target) return show(Number(target.dataset.goto));
    const corner = e.target.closest('.mn-corner');
    if (corner) return show(at + Number(corner.dataset.turn));
    const clear = e.target.closest('.mn-clear');
    if (clear) for (const input of clear.closest('.mn-check').querySelectorAll('input')) input.checked = false;
    const scene = e.target.closest('[data-scene]');
    if (scene) {
      modelScene = scene.dataset.scene;
      for (const b of scene.parentElement.children) b.setAttribute('aria-pressed', String(b === scene));
      mountModel();
    }
  });
  root.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.mn-toc li, .mn-hardcover')) { e.preventDefault(); return show(Number(e.target.dataset.goto)); }
    if (e.target.tagName === 'CANVAS') return; // the arrows rotate the model
    if (e.key === 'ArrowRight' && at < BACK) { e.preventDefault(); show(at + 1); }
    if (e.key === 'ArrowLeft' && at > FRONT) { e.preventDefault(); show(at - 1); }
  });
  startDragging(root);
  // the book floats: a click on the dimmed space around it puts it away
  root.addEventListener('click', (e) => { if (e.target === root || e.target.classList.contains('mn-book')) root.close(); });
  root.addEventListener('close', () => { if (running) running.stop(); dropModel(); });
  $('#mnPrev').onclick = () => show(at - 1);
  $('#mnNext').onclick = () => show(at + 1);
  $('#mnProgress').max = CHAPTERS.length + 2;
}

/** Open the manual at a chapter: 0 is the contents, -1 the front cover. */
export function openManualAt(chapter) {
  if (!dialog().open) dialog().showModal();
  show(chapter, false);
}

/** Open the manual where the reader left it; the first time that is the closed book, front cover up. */
export function openManual() {
  dialog().showModal();
  show(at, false);
}
