// The Flight Manual: the app's help, laid out like a real aircraft operating handbook. Each chapter is a two-page
// spread (one column on a phone). All content is fixed text written here, so it is safe to set as HTML.
import { $ } from './util.js';

const note = (kind, text) => `<aside class="mn-note ${kind}"><b>${kind}</b><p>${text}</p></aside>`;
const checklist = (title, items) => `<div class="mn-check" role="group" aria-label="${title}"><h4>${title}</h4>${items
  .map(([challenge, response], i) => `<label><input type="checkbox" id="mn-${title.replace(/\W+/g, '-')}-${i}"><span>${challenge}</span><i></i><em>${response}</em></label>`)
  .join('')}<button type="button" class="mn-clear">Reset checklist</button></div>`;
const table = (head, rows) => `<table><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows
  .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const steps = (...items) => `<ol class="mn-steps">${items.map((s) => `<li>${s}</li>`).join('')}</ol>`;
const when = (symptom, ...actions) => `<section class="mn-qrh"><h4>${symptom}</h4>${steps(...actions)}</section>`;

// A line drawing of the vessel with its systems numbered as on the live hull view.
const SCHEMATIC = `<svg class="mn-ship" viewBox="0 0 400 190" role="img" aria-label="Side view of the vessel with four numbered system stations">
  <g class="mn-hull">
    <path d="M376 100 L322 84 L262 78 L236 78 L226 68 L150 68 L140 80 L112 80 L104 66 L58 66 L48 80 L48 118 L58 130 L104 130 L112 116 L140 116 L150 126 L226 126 L236 118 L262 118 L322 114 Z"/>
    <ellipse cx="196" cy="97" rx="17" ry="66"/><ellipse cx="196" cy="97" rx="9" ry="56"/>
    <path d="M76 66 L50 26 L34 26 L40 66"/><path d="M76 130 L60 154 L46 154 L50 130"/>
    <path d="M112 98 H140 M118 84 V112 M126 84 V112 M134 84 V112"/>
    <path d="M118 126 L96 168 H152 L160 126 Z M106 150 H156 M112 138 H158 M126 128 L112 168 M144 128 L134 168"/>
    <path d="M48 86 H26 M48 98 H20 M48 112 H26"/><path d="M292 80 V50 M286 50 H298 M322 90 H350"/>
  </g>
  <g class="mn-pins">${[[318, 99], [72, 60], [196, 31], [128, 150]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="11"/><text x="${x}" y="${y}">${i + 1}</text>`).join('')}</g>
</svg>`;

export const CHAPTERS = [
  {
    code: 'GEN', tab: 'Cover', title: 'Flight Manual',
    left: `<div class="mn-cover"><p class="mn-kicker">Flight operations manual</p><h3>SHIP HAPPENS</h3><p class="mn-sub">Feature-flag incident response</p>${SCHEMATIC}<dl><dt>Applies to</dt><dd>Self-hosted Flagsmith 2.295.2</dd><dt>Revision</dt><dd>29 November 2026</dd></dl></div>`,
    right: `<h3>Contents</h3><ol class="mn-toc"><li data-goto="1"><span>1</span>Before you fly</li><li data-goto="2"><span>2</span>The vessel and its control room</li><li data-goto="3"><span>3</span>Normal procedure: incident triage</li><li data-goto="4"><span>4</span>Flagsmith systems</li><li data-goto="5"><span>5</span>Non-normal procedures</li><li data-goto="6"><span>6</span>The incident agent</li><li data-goto="7"><span>7</span>Your own vessel</li><li data-goto="8"><span>8</span>Appendix: controls and terms</li></ol>${note('Note', 'Turn pages with the arrow keys, the buttons below, or the tabs. Opening this manual does not stop the incident clock.')}`,
  },
  {
    code: '1', tab: 'Intro', title: 'Before you fly',
    left: `<h3>1.1 Purpose</h3><p>A release works for most users and fails for one group. This manual covers finding <b>what that group shares</b>, switching the feature off <b>only for them</b>, and proving what changed.</p><h3>1.2 What is real</h3>${table(['Real', 'Simulated'], [['Flags, segments, identities and overrides in your Flagsmith', 'The incidents and the people in them'], ['Every evaluation that closes an incident', 'System health draining over time'], ['The experiment and its results', 'The experiment’s traffic']])}`,
    right: `<h3>1.3 How to read the notices</h3>${note('Warning', 'The action can harm users or cannot be taken back easily. Read it before acting.')}${note('Caution', 'The action has a side effect you may not expect.')}${note('Note', 'Information that helps you do the job.')}<h3>1.4 The rule above all others</h3>${note('Warning', 'Never roll a feature back for everyone when a segment override would protect the same users. A global rollback takes a working feature from people who had no problem.')}`,
  },
  {
    code: '2', tab: 'Vessel', title: 'The vessel and its control room',
    left: `<h3>2.1 Systems</h3>${SCHEMATIC}<p>Each scenario has four systems, shown with numbered pins on the 3D view and on the cards below it. In the store scenario the four systems are the stations of a checkout pipeline.</p>${table(['Status', 'Meaning'], [['Nominal', 'Nobody’s error touches this system'], ['Degraded', 'Someone is failing on it'], ['Critical', 'Failing, and health is below 40%'], ['Recovering', 'No new errors; health is coming back']])}`,
    right: `<h3>2.2 Control room</h3>${table(['Station', 'Use it to'], [['Header', 'Read time left, affected count and status; ask the agent'], ['Next-step guide', 'See what to do now'], ['Console (left)', 'Read flags, release notes and segment rules; make a change'], ['Centre', 'Watch the systems; select a person'], ['Inspect (right)', 'See their traits and what Flagsmith gave them, and compare two people'], ['Flagsmith tab', 'See the real API calls behind each change'], ['Log', 'See every change and who approved it']])}${note('Note', 'Drag the 3D view to rotate it. Double-click to reset it.')}`,
  },
  {
    code: '3', tab: 'Checklist', title: 'Normal procedure: incident triage',
    left: `<h3>3.1 Diagnose and target</h3>${checklist('Diagnose', [['Failing person', 'Selected'], ['Healthy person', 'Selected'], ['Traits that differ', 'Noted'], ['Release notes of live flags', 'Read']])}${checklist('Target', [['Segment rule', 'Matches every failing person'], ['Same rule', 'Matches no healthy person'], ['Suspect flag', 'On for every failing person']])}`,
    right: `<h3>3.2 Mitigate and verify</h3>${checklist('Mitigate', [['Change', 'Segment override, off'], ['Estimated blast radius', 'Reviewed'], ['Rollback command', 'Known'], ['Approval', 'Given by a person']])}${checklist('Verify', [['Affected count', 'Zero'], ['Healthy people', 'Kept the feature'], ['Incident report', 'Read'], ['Release itself', 'Still to be repaired']])}${note('Caution', 'The blast radius before approval is an estimate from the segment rule. Flagsmith decides the real result, which is why you verify.')}`,
  },
  {
    code: '4', tab: 'Flagsmith', title: 'Flagsmith systems',
    left: `<h3>4.1 How a flag is decided</h3><p>The app sends an identity and its <b>traits</b>. Flagsmith answers each flag with a state, a value and a <b>reason</b>.</p>${table(['Reason', 'Meaning'], [['STATIC', 'The environment default decided. Normal when a release is on for everyone'], ['DEFAULT', 'Also the environment default, as reported once an override exists'], ['TARGETING_MATCH; segment=…', 'That segment’s override decided']])}<h3>4.2 Segments and overrides</h3><p>A <b>segment</b> is a rule over traits, such as <code>suit_firmware &lt; 3</code>. A <b>segment override</b> changes one flag for whoever matches, with no redeploy.</p>`,
    right: `<h3>4.3 Feature Health</h3><p>When an incident is resolved, the faulty flag is marked <b>unhealthy</b> in Flagsmith with the reason: the fix protects users, but the release is still broken. Open the flag’s <b>Health</b> tab in Flagsmith to read it. A new run clears it.</p><h3>4.4 Experiments</h3><p>A multivariate flag splits players between two guides, and Flagsmith computes the result. See <b>Experiment</b> in the side bar.</p>${note('Note', 'The experiment’s players are simulated, with success rates set in a script. It shows that the measurement works, not how people behave.')}<h3>4.5 One environment per scenario</h3><p>Each scenario has its own Flagsmith environment, so one incident’s changes do not reach another.</p>`,
  },
  {
    code: '5', tab: 'Non-normal', title: 'Non-normal procedures',
    left: `${when('Errors continue after your change', 'Open someone still failing. Compare their traits with someone healthy.', 'In the console, <b>Remove</b> your override.', 'Pick the next segment or flag, and verify again.')}${when('You overrode the wrong flag or segment', 'Open that flag in the console.', 'Press <b>Remove</b> beside the override, then approve.')}${when('No segment fits the failing group', 'Do not force one. Compare more people.', 'If the causes differ, treat one error at a time.')}`,
    right: `${when('Nothing else works and people are being harmed', 'Open <b>Other changes</b> on the suspect flag.', 'Read who would lose the feature.', 'Only then switch it off for everyone.')}${note('Warning', 'A global rollback ends the incident and is graded “Mitigated with collateral”.')}${when('You are stuck', 'Press <b>Hint</b> (H).', 'Or ask the agent (A), and check its evidence.')}${when('The 3D view shows a flat diagram', 'Turn on graphics (hardware) acceleration in your browser, then reload. Everything else works without it.')}`,
  },
  {
    code: '6', tab: 'Agent', title: 'The incident agent',
    left: `<h3>6.1 What it does</h3>${steps('Reads every identity’s evaluation and error', 'Reads segment rules and release notes', 'Proposes one segment override, or says it has none', 'Waits for you to review and approve', 'If errors continue, asks to roll back and tries the next suspect')}<p>With a model configured (any OpenAI-compatible server, such as Ollama), the model investigates using read-only tools. Without one, or if it fails, fixed rules do. The window says which one answered.</p>`,
    right: `<h3>6.2 What code guarantees</h3><p>Before you see a model’s proposal, code checks that the segment matches <b>every</b> affected identity and <b>no</b> healthy one in the scenario, and that the flag is on for all affected. The agent has no tool that changes anything.</p><h3>6.3 What nothing guarantees</h3>${note('Warning', 'No check proves that the chosen flag causes the errors. Both the model and the rules have picked wrong flags in our tests. Read the evidence before you approve.')}${note('Note', 'A local model can take a couple of minutes the first time it loads.')}`,
  },
  {
    code: '7', tab: 'Your ship', title: 'Your own vessel',
    left: `<h3>7.1 Prepare your project</h3>${steps('Put each risky change behind its own flag', 'Write what the release needs in the flag’s description', 'Send Flagsmith the traits releases depend on: version, region, plan, schema', 'Create segments for the groups that tend to break')}<h3>7.2 Export the incident</h3><p>A CSV with <code>id</code>, <code>status</code> (failing or healthy), <code>error</code>, then one column per trait. The repository has a SQL export and recorders for Node.js and Python.</p>`,
    right: `<h3>7.3 Run it</h3><pre>node --env-file=triage.env \\\n  connect/triage.js check\n\nnode --env-file=triage.env \\\n  connect/triage.js run incident.csv</pre><p>It reads only. To apply, add <code>--apply</code> and type the environment name. It saves an undo record.</p>${note('Caution', 'Only your own logs can show that the errors stopped. The tool shows what Flagsmith now serves.')}${note('Note', 'Tested with self-hosted Flagsmith 2.295.2, not with hosted Flagsmith.')}<p><a class="btn small" href="https://github.com/Akshtale/Ship-Happens/tree/main/connect#readme" target="_blank" rel="noopener noreferrer">Full guide</a></p>`,
  },
  {
    code: '8', tab: 'Appendix', title: 'Controls and terms',
    left: `<h3>8.1 Keyboard</h3><dl class="keys"><dt><kbd>A</kbd></dt><dd>Ask the incident agent</dd><dt><kbd>H</kbd></dt><dd>Show a hint</dd><dt><kbd>[</kbd> <kbd>]</kbd></dt><dd>Show or hide the side panels</dd><dt><kbd>M</kbd></dt><dd>Sound on or off</dd><dt><kbd>?</kbd></dt><dd>Open this manual</dd><dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>Turn pages here; rotate the 3D view when it has focus</dd><dt><kbd>Esc</kbd></dt><dd>Close</dd></dl><p><b>Reset</b> needs two presses and replays the same cause. <b>Run again, new cause</b> picks another where a scenario has several.</p>`,
    right: `<h3>8.2 Terms</h3>${table(['Term', 'Meaning'], [['Identity', 'One user, tenant, device or service Flagsmith evaluates'], ['Trait', 'A fact about an identity, such as app version'], ['Blast radius', 'Everyone a change reaches'], ['Collateral', 'Unaffected people who lose a working feature'], ['Targeted mitigation', 'Everyone healthy, no collateral'], ['Mitigated with collateral', 'Everyone healthy, but some lost a feature they could have kept'], ['Not contained', 'Time ran out or a system reached 0%']])}<p class="mn-end">End of manual</p>`,
  },
];

let at = 0;
function show(index, direction = 0) {
  const dialog = $('#dlgHelp');
  at = Math.max(0, Math.min(CHAPTERS.length - 1, index));
  // every chapter is built once and then only hidden, so ticked checklists survive page turns
  for (const spread of dialog.querySelectorAll('.mn-spread')) spread.hidden = Number(spread.dataset.chapter) !== at;
  const current = dialog.querySelector(`.mn-spread[data-chapter="${at}"]`);
  current.classList.remove('turn-next', 'turn-back');
  if (direction) { void current.offsetWidth; current.classList.add(direction > 0 ? 'turn-next' : 'turn-back'); }
  $('#mnPages').scrollTop = 0;
  for (const page of current.querySelectorAll('.mn-page')) page.scrollTop = 0;
  for (const tab of dialog.querySelectorAll('.mn-tabs button')) {
    const on = Number(tab.dataset.goto) === at;
    tab.setAttribute('aria-current', on ? 'page' : 'false');
    if (on) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  $('#helpTitle').textContent = CHAPTERS[at].title;
  $('#mnFolio').textContent = `${at + 1} of ${CHAPTERS.length}`;
  $('#mnPrev').disabled = at === 0;
  $('#mnNext').disabled = at === CHAPTERS.length - 1;
}

export function startManual() {
  const dialog = $('#dlgHelp');
  $('#mnPages').innerHTML = CHAPTERS.map((c, i) => `<div class="mn-spread" data-chapter="${i}" hidden>${['left', 'right'].map((side, n) =>
    `<article class="mn-page ${side}">${c[side]}<footer><span>SHIP HAPPENS FLIGHT MANUAL</span><b>${c.code}-${n + 1}</b></footer></article>`).join('')}</div>`).join('');
  dialog.querySelector('.mn-tabs').innerHTML = CHAPTERS.map((c, i) => `<button type="button" data-goto="${i}"><b>${c.code}</b><span>${c.tab}</span></button>`).join('');
  for (const item of dialog.querySelectorAll('.mn-toc li')) { item.tabIndex = 0; item.setAttribute('role', 'button'); }
  dialog.addEventListener('click', (e) => {
    const target = e.target.closest('[data-goto]');
    if (target) return show(Number(target.dataset.goto), Number(target.dataset.goto) > at ? 1 : -1);
    const clear = e.target.closest('.mn-clear');
    if (clear) for (const box of clear.parentElement.querySelectorAll('input')) box.checked = false;
  });
  dialog.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.mn-toc li')) { e.preventDefault(); return show(Number(e.target.dataset.goto), 1); }
    if (e.key === 'ArrowRight' && at < CHAPTERS.length - 1) { e.preventDefault(); show(at + 1, 1); }
    if (e.key === 'ArrowLeft' && at > 0) { e.preventDefault(); show(at - 1, -1); }
  });
  $('#mnPrev').onclick = () => show(at - 1, -1);
  $('#mnNext').onclick = () => show(at + 1, 1);
  show(0);
}

/** Open the manual where the reader left it. */
export function openManual() { $('#dlgHelp').showModal(); show(at); }
