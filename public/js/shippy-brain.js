// Shippy's brain without a model: short notes about the app, a small search that forgives typos, answers read from what
// is on screen, follow-ups, slash commands and navigation. Pure functions, no browser or Node APIs, so the app, the server and
// the tests share it. It never knows a scenario's answer.

const manual = (chapter, label = 'Open the manual') => ({ label, run: 'manual', arg: chapter });
const AGENT = { label: 'Ask the incident agent', run: 'agent' };
const HINT = { label: 'Give me a hint', run: 'hint' };
const START = { label: 'Start the walkthrough', run: 'start' };
const ask = (label) => ({ label, run: 'ask', arg: label });
const link = (label, href) => ({ label, run: 'link', arg: href });
const REPO = 'https://github.com/Akshtale/Ship-Happens';

const note = (id, title, asks, text, actions = []) => ({ id, title, asks, text, actions });

export const NOTES = [
  note('what-is', 'What Ship Happens is', 'what is ship happens; what does this app do; explain this tool; purpose; who is this for', 'Ship Happens is a place to practise feature-flag incidents on a self-hosted Flagsmith: a release works for most users and breaks one group, and you switch the feature off only for that group. The same triage also works on your own Flagsmith from the command line.', [START, manual(1, 'Read the introduction'), ask('How do I use it on my own project?')]),
  note('get-started', 'How to start', 'how do I start; where do I begin; first time; walkthrough; tutorial; getting started', 'Start the walkthrough. It is untimed and has a next-step guide that walks you through each step. Then try The Oxygen Crisis or The Checkout Meltdown.', [START, manual(3, 'Open the checklist')]),
  note('triage', 'How to solve an incident', 'how do I solve an incident; how to fix; triage steps; procedure; how do I win; what are the steps', 'Four steps. Diagnose: open a failing and a healthy person and note the traits that differ. Target: find the segment whose rule fits only the failing ones. Mitigate: turn the flag off for that segment and approve. Verify: check that nobody is affected and healthy people kept the feature.', [manual(3, 'Open the checklist')]),
  note('scenarios', 'The scenarios', 'what scenarios are there; missions; levels; oxygen crisis; checkout meltdown; airlock; chaos director', 'First Day: The Stuck Airlock is the untimed walkthrough. The Oxygen Crisis and The Checkout Meltdown last 5 minutes and each has three possible causes, so a new run can differ. Chaos Director generates a new scenario from a template after you approve it.', [START]),
  note('control-room', 'The control room', 'where is everything; screen layout; console; inspector; panels; interface', 'Left: the console with flags, release notes and segment rules. Centre: the 3D view and the people. Right: Inspect, the Flagsmith tab and the Log. Use [ and ] to hide or show the side panels.', [manual(2, 'See the map')]),
  note('inspect', 'Inspecting people', 'how do I inspect a user; see traits; compare two users; why is this user failing; crew card; customer', 'Select a failing person, then a healthy one. The Inspect panel shows their traits, what Flagsmith gave them and why, and highlights the traits that differ.', [manual(3)]),
  note('flags', 'Feature flags', 'what is a feature flag; toggle; flags console; release note', 'A feature flag switches a feature on or off without a new deployment. Each flag in the console shows its release note, which says what the release needs.', [manual(4)]),
  note('traits', 'Identities and traits', 'what is a trait; what is an identity; attributes of users', 'An identity is one user, device, tenant or service that Flagsmith evaluates. A trait is a fact about it, such as app version, firmware or region.', [manual(8, 'Open the glossary')]),
  note('segments', 'Segments', 'what is a segment; cohort; group of users; segment rule', 'A segment is a rule over traits, such as suit_firmware below 3. Whoever matches the rule is in the segment, so you never list users one by one.', [manual(4)]),
  note('override', 'Segment override', 'what is a segment override; turn off for one group; targeted mitigation; how do I turn off a flag for a segment', 'A segment override changes one flag only for people who match a segment, with no redeploy. Open the flag in the console, pick the segment, press Turn off for this segment, check the blast radius and approve.', [manual(3)]),
  note('blast-radius', 'Blast radius and collateral', 'what is blast radius; collateral; who is affected by my change', 'Blast radius is everyone a change reaches. Collateral is unaffected people who lose a working feature. Before you approve, the app shows an estimate; Flagsmith decides the real result.', [manual(1)]),
  note('rollback', 'Undo a change', 'how do I undo; roll back; revert; remove override; I made a mistake; wrong flag', 'Open the flag in the console and press Remove beside the segment override, then approve. The incident report also gives the rollback command.', [manual(5, 'Non-normal procedures')]),
  note('global', 'Global rollback', 'turn off for everyone; disable the whole flag; global rollback; kill switch', 'You can switch a flag off for everyone under Other changes. It ends the incident but takes the feature from people who had no problem, so it is graded Mitigated with collateral. Use a segment override when one fits.', [manual(5)]),
  note('still-failing', 'Errors continue after a change', 'my fix did not work; still failing; errors continue; nothing changed', 'Open someone still failing and compare with a healthy person. Remove your override, then try the next segment or flag and verify again.', [manual(5), AGENT]),
  note('reasons', 'Evaluation reasons', 'what does STATIC mean; DEFAULT reason; TARGETING_MATCH; why did they get this flag', 'STATIC means the environment default decided, which is normal when a release is on for everyone. DEFAULT is also the default, as reported once an override exists. TARGETING_MATCH with a segment name means that segment’s override decided.', [manual(4)]),
  note('grades', 'Outcomes and grades', 'grading; score; targeted mitigation; mitigated with collateral; not contained; how am I judged', 'Targeted mitigation: everyone healthy and no collateral. Mitigated with collateral: everyone healthy but some lost a feature they could have kept. Not contained: time ran out or a system reached 0%.', [manual(8)]),
  note('timer', 'Time and system health', 'time limit; timer; health percent; why is health dropping; does the clock stop', 'Timed scenarios last 5 minutes and affected systems lose health. The walkthrough is untimed. Opening the manual does not stop the clock.', [manual(2)]),
  note('lamps', 'System status colours', 'what do the colours mean; nominal; degraded; critical; recovering; pins', 'Nominal: no error touches the system. Degraded: someone is failing on it. Critical: failing with health below 40%. Recovering: no new errors and health returning.', [manual(2)]),
  note('hint', 'Hints', 'I need a hint; I am stuck; help me solve; clue', 'Press Hint, or the H key. You can also ask the incident agent and check its evidence.', [HINT, AGENT, manual(5)]),
  note('reset', 'Reset and run again', 'how do I restart; reset the mission; run again; different cause', 'Reset needs two presses and replays the same cause. After an incident, Run again, new cause picks another where a scenario has several.', [manual(8)]),
  note('agent', 'The incident agent', 'what is the incident agent; ask the agent; AI agent; how does the agent work; automated triage', 'The incident agent reads identity evaluations, segment rules and release notes, then proposes one segment override and waits for your approval. With a model configured, the model investigates with read-only tools; otherwise fixed rules do.', [AGENT, manual(6)]),
  note('agent-safety', 'Can the agent be trusted', 'can the agent change flags; is it safe; can AI break things; approval; guardrails; how accurate is it', 'The agent cannot change anything: you approve each change. Code checks that its segment fits every affected identity and no healthy one. Nothing proves its chosen flag is the cause. On eight small incidents we wrote, the local model got 7 right and the rules 6.', [manual(6)]),
  note('ollama', 'Connect and choose a model', 'ollama setup; local model; openai compatible; configure the model; choose a model; change model; connect ollama; use my own LLM; lm studio', 'No model is required. If Ollama, LM Studio or a llama.cpp server is running on your machine, open AI model in the side bar and pick any model it offers; the incident agent needs one with tool calling. For another OpenAI-compatible server, set AGENT_BASE_URL, and AGENT_API_KEY if needed.', [{ label: 'Choose a model', run: 'models' }, link('Setup guide', `${REPO}#optional-let-a-local-model-run-the-agent`)]),
  note('own-project', 'Use it on your own project', 'my own website; my backend; my database; use for my work; own flagsmith; real project; connect my app', 'Use the command-line tool in the connect folder. Export failing and healthy users with their traits and error texts to a CSV, point the tool at your Flagsmith, and run node connect/triage.js run incident.csv. It only reads until you add --apply and type the environment name.', [manual(7), link('Full guide', `${REPO}/tree/main/connect#readme`)]),
  note('report', 'Make the incident report file', 'how to export users; csv format; sql export; collect errors; node recorder; python recorder; logs', 'The CSV needs id, status (failing or healthy), error, then one column per trait. The repository has a PostgreSQL export query and drop-in recorders for Node.js and Python. Healthy users are required.', [link('Report format', `${REPO}/tree/main/connect#3-make-the-report`), manual(7)]),
  note('own-safety', 'Is it safe on a real project', 'is it safe on production; will it change my flags; read only; permissions; change requests', 'The own-project tool reads only unless you pass --apply and type the environment name at a terminal. It refuses environments with change requests or Feature Versioning, saves an undo record, and checks that looking users up stores nothing. It has not had an independent security review.', [link('Safety rules', `${REPO}/tree/main/connect#safety`)]),
  note('feature-health', 'Feature Health', 'what is feature health; unhealthy tag; health tab; mark a flag unhealthy', 'Feature Health is Flagsmith’s way to mark a flag unhealthy with a reason. When you resolve an incident here, the faulty flag is marked unhealthy because the release is still broken. See the flag’s Health tab in Flagsmith. A new run clears it.', [manual(4)]),
  note('experiment', 'The experiment', 'A/B test; experiment results; briefing style; statistics', 'A Flagsmith experiment compares a guide with spotlight and reasons against a plain guide. Its players are simulated with success rates set in a script, so it shows that measurement works, not how people behave.', [link('Open the results', 'experiment.html'), manual(4)]),
  note('flagsmith', 'How Flagsmith is used', 'which flagsmith features are used; flagsmith capabilities; how is flagsmith connected; api calls', 'Identity evaluation with traits, segments, segment overrides, one environment per scenario, experiments and Feature Health. The Flagsmith tab in the control room lists the real API calls behind each change.', [manual(4), { label: 'Open the Flagsmith dashboard', run: 'dashboard' }]),
  note('skill', 'The agent skill', 'agent skill; CLI skill; claude code; coding agent; track 4', 'The flagsmith-incident-triage skill lets a coding agent do the triage with only the Flagsmith CLI: investigate, propose, stop for a human yes, apply, verify and give a rollback.', [link('Read the skill', `${REPO}/blob/main/skill/flagsmith-incident-triage/SKILL.md`)]),
  note('install', 'Install and run', 'how to install; run locally; docker; requirements; setup the app', 'You need Docker with Compose. Clone the repository and run docker compose up -d --build. The app is at localhost:3000 and Flagsmith at localhost:8000. The app has no npm packages.', [link('Quick start', `${REPO}#quick-start`)]),
  note('add-scenario', 'Add your own scenario', 'create a scenario; custom mission; add mission json', 'Scenarios are JSON files in the missions folder with flags, segments, people and failure rules. Add one and it is provisioned into Flagsmith.', [link('How to add one', `${REPO}#add-your-own-scenario`)]),
  note('keys', 'Keyboard shortcuts', 'keyboard shortcuts; hotkeys; keys', 'A asks the agent, H shows a hint, [ and ] toggle the side panels, M toggles sound, ? opens the manual, arrows turn manual pages or rotate a focused 3D view, and Esc closes.', [manual(8)]),
  note('theme', 'Light and dark', 'dark mode; light mode; change theme; colours', 'Use the sun and moon switch at the top right.'),
  note('sound', 'Sound', 'turn off sound; mute; volume', 'Use Sound in the side bar, or press M. Sound starts muted.'),
  note('three-d', '3D view problems', '3d not showing; ship not loading; flat picture; webgl error; rotate model', 'Drag the 3D view to rotate it and double-click to reset. If you see a flat drawing, turn on graphics (hardware) acceleration in your browser and reload.', [manual(5)]),
  note('manual', 'The Flight Manual', 'where is the help; manual; documentation; guide book', 'The Flight Manual is the book in the side bar, or press ?. It has checklists, non-normal procedures, diagrams and live 3D plates.', [manual(0, 'Open the manual')]),
  note('about', 'Who made it', 'who made this; author; about; contact; source code; licence', 'Akash Tiwari built Ship Happens with AI coding assistance, for the WeMakeDevs and Flagsmith Toggle Wars hackathon. It is MIT licensed.', [{ label: 'Open About', run: 'about' }, link('Source code', REPO)]),
  note('limits', 'What it cannot do', 'limitations; what does not work; hosted flagsmith; sign in; multiple users', 'The web app has no sign-in and one shared run per scenario, so keep it on your own machine. The own-project tool was tested with self-hosted Flagsmith 2.295.2, not hosted Flagsmith. Only causes that switching a flag off for a segment can fix are handled.', [link('All limits', `${REPO}/tree/main/connect#limits`)]),
  note('shippy', 'About Shippy', 'who are you; what is shippy; what can you do; are you an AI; help', 'I am Shippy. I know how Ship Happens works from its own notes, and I can read what is on your screen. With a local model configured, the model words my answers from those notes. I cannot change flags, and I do not give away a scenario’s answer.', [ask('What should I do now?'), ask('How do I use it on my own project?')]),
  note('environments', 'Environments and keys', 'what is an environment; sdk key; client side key; server side key; api key; project; organisation', 'An organisation holds projects; a project holds flags and segments; each environment, such as staging or production, has its own flag states and SDK keys. A client-side key is safe to ship in a browser. Server-side keys and API keys are secrets.', [manual(4)]),
  note('multivariate', 'Flag values and variants', 'multivariate; remote config; flag value; variants; percentage', 'A Flagsmith flag has an on or off state and can carry a value. A multivariate flag has several values split by percentage, which is what the experiment uses.', [ask('The experiment')]),
  note('percentage', 'Percentage rollouts', 'percentage rollout; gradual rollout; canary release; percentage split', 'A percentage-split segment rolls a flag out to a share of identities. The own-project tool cannot decide membership of a percentage split outside Flagsmith, so it skips those segments and tells you.', [manual(7)]),
  note('kill-switch', 'Kill switch or targeted fix', 'kill switch; incident response; mitigate first; fix forward; hotfix; what is mitigation', 'Turning a flag off is a mitigation: it stops the harm without a deployment, but the release still needs repairing. Prefer switching it off only for the affected segment, then fix the code and remove the override.', [manual(1)]),
  note('why-healthy', 'Why healthy users matter', 'why healthy users; why do I need healthy users; false positive; sample size; how many users', 'Healthy users show who else a change would hit. Without them there is no way to tell whether a rule is too wide. For your own project, aim for at least 3 failing and 10 healthy, including healthy ones that resemble the failing ones.', [manual(7)]),
  note('cli-commands', 'Own-project commands', 'cli commands; command line options; triage commands; flags of the tool; exit codes; json output', 'node connect/triage.js check, models, run <report>, rollback <record>, and health <flag> healthy|unhealthy. run accepts --apply, --rules, --model, --exclude, --json and --allow-remote-model. Exit codes: 0 done, 1 error, 2 nothing proposed, 3 applied but Flagsmith does not show the expected result.', [link('Full guide', `${REPO}/tree/main/connect#readme`)]),
  note('undo-record', 'Undo records', 'undo record; triage records; rollback file; how to roll back the cli change', 'After applying, the own-project tool saves a record in triage-records with no credentials in it. Run node connect/triage.js rollback <file> and type the environment name.', [manual(7)]),
  note('privacy', 'Where data goes', 'privacy; is my data sent anywhere; data protection; does it send traits to openai; telemetry', 'The app talks to your own Flagsmith. With a model on your machine, nothing leaves it. A hosted model server receives identity traits, error texts, release notes and segment rules, so use test data. The own-project tool refuses a remote model unless you pass --allow-remote-model.', [link('Security notes', `${REPO}/blob/main/SECURITY.md`)]),
  note('model-slow', 'The model is slow or missing', 'model slow; model not working; no model found; ollama not detected; agent takes long; timeout', 'The first call can take minutes while the model loads. Check the server is running, then open AI model and press Refresh. A model without tool calling cannot run the incident agent. If a model fails, the rules answer and say so.', [{ label: 'Choose a model', run: 'models' }]),
  note('booting', 'Flagsmith is still starting', 'booting; provisioning; still starting; app not loading; cannot connect to flagsmith; blank page', 'The first start downloads images and sets up Flagsmith, which takes a minute or two. Check docker compose ps and docker compose logs bridge.', [link('Quick start', `${REPO}#quick-start`)]),
  note('clean-start', 'Start from a clean database', 'delete all data; clean database; fresh install; reset flagsmith database', 'docker compose down -v removes the local Flagsmith database, including experiment data and anything you created in it, so only run it when you mean to lose that. A normal docker compose down keeps it.', []),
  note('director', 'Chaos Director', 'chaos director; generate a scenario; random incident; new generated mission', 'Chaos Director builds a new scenario from a template, shows you what it will create in Flagsmith, waits for your approval, and checks that the incident can be solved. It uses no AI model.', [{ label: 'Overview', run: 'home' }]),
  note('approvals', 'How approval works', 'how does approval work; single use approval; can a script approve; who approved', 'Each change gets a single-use approval from the server, bound to that exact change and run, and it expires. The log records every change and who approved it. This is a protocol guarantee, not a sign-in.', [manual(6)]),
  note('tour-note', 'A tour of the screen', 'tour; show me around; interface walkthrough', 'I can point at each part of the screen. I never click anything for you.', [{ label: 'Show me around', run: 'tour' }]),
];

/* ---------------- words, typos ---------------- */
const STOP = new Set('a an and are as at be but by can could do does for from get got had has have how i in is it its me my of on or our so that the their them then there these this to was we what when where which who why will with would you your please tell show about some any'.split(' '));
const SAME = { revert: 'undo', rollback: 'undo', rollbacks: 'undo', toggle: 'flag', toggles: 'flag', ai: 'agent', bot: 'agent', llm: 'model', models: 'model', shortcuts: 'shortcut', hotkey: 'shortcut', hotkeys: 'shortcut', db: 'database', site: 'website', cohort: 'segment', group: 'segment', mission: 'scenario', missions: 'scenario', level: 'scenario', docs: 'manual', documentation: 'manual', quit: 'close', begin: 'start', restart: 'reset', picture: 'diagram', color: 'colour', colors: 'colour', colours: 'colour', setup: 'install', user: 'user', users: 'user' };
const stem = (word) => {
  const w = SAME[word] || word;
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
};
const raw = (text) => String(text).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
export const tokens = (text) => raw(text).filter((w) => !STOP.has(w)).map((w) => stem(SAME[w] || w));

/** One slip: a letter added, dropped, changed, or two neighbours swapped. */
export function oneEditAway(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.slice(i) === long.slice(i + 1);
}

/* ---------------- search ---------------- */
const index = NOTES.map((n) => ({ n, strong: tokens(`${n.title} ${n.asks}`), weak: tokens(n.text) }));
const vocabulary = new Set(index.flatMap((d) => d.strong));
const rarity = (() => {
  const df = new Map();
  for (const d of index) for (const t of new Set([...d.strong, ...d.weak])) df.set(t, (df.get(t) || 0) + 1);
  return (t) => Math.log(1 + (index.length - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5));
})();
const known = new Set(index.flatMap((d) => [...d.strong, ...d.weak]));

/** Mend words the notes never use that are one slip from a word they do. Short words are left alone. */
export function mend(words) {
  const fixed = [];
  return {
    words: words.map((w) => {
      if (known.has(w) || w.length < 4 || /\d/.test(w)) return w;
      const hit = [...vocabulary].filter((v) => v.length > 3 && oneEditAway(w, v));
      if (hit.length !== 1) return w;
      fixed.push([w, hit[0]]);
      return hit[0];
    }),
    fixed,
  };
}

/** The notes that best match a question, best first, with a score and the share of the question's words they cover. */
export function search(question, limit = 4) {
  const asked = [...new Set(mend(tokens(question)).words)];
  if (!asked.length) return [];
  return index.map((d) => {
    let score = 0, covered = 0, inStrong = 0;
    for (const t of asked) {
      const strong = d.strong.filter((x) => x === t).length, weak = d.weak.filter((x) => x === t).length;
      if (!strong && !weak) continue;
      covered += 1;
      if (strong) inStrong += 1;
      score += rarity(t) * ((strong ? 2.6 + Math.min(strong, 3) * 0.25 : 0) + (weak ? weak / (weak + 1.2) : 0));
    }
    // a whole example question that matches is the strongest sign
    const phrases = d.n.asks.split(';').map(tokens);
    if (phrases.some((p) => p.length && p.every((t) => asked.includes(t)))) score += 3 + Math.max(...phrases.filter((p) => p.every((t) => asked.includes(t))).map((p) => p.length));
    return { note: d.n, score, coverage: covered / asked.length, inStrong };
  }).filter((r) => r.inStrong > 0 && r.score > 2 && r.coverage >= 0.34).sort((a, b) => b.score - a.score).slice(0, limit);
}

/* ---------------- what is on screen ---------------- */
const reply = (text, actions = [], extra = {}) => ({ text, actions, ...extra });
const inGame = (c) => c && c.view === 'game';
const list = (items, max = 6) => `${items.slice(0, max).join(', ')}${items.length > max ? ` and ${items.length - max} more` : ''}`;

/** Find a person, flag or segment named in the question. Only an unambiguous match counts. */
export function findEntity(question, c) {
  if (!inGame(c)) return null;
  const q = ` ${String(question).toLowerCase().replace(/[?!.,’']/g, ' ')} `;
  const words = raw(question);
  const named = [];
  const add = (type, item, ...aliases) => {
    for (const alias of aliases.filter(Boolean)) {
      const a = String(alias).toLowerCase();
      if (q.includes(` ${a} `)) { named.push({ type, item, length: a.length }); return; }
    }
  };
  for (const f of c.flags || []) add('flag', f, f.name, f.name.replace(/_/g, ' '));
  for (const s of c.segments || []) add('segment', s, s.name, s.name.replace(/-/g, ' '));
  for (const p of c.people || []) {
    const parts = p.label.toLowerCase().replace(/\(.*?\)/g, '').split(/[\s.]+/).filter((x) => x.length > 2);
    add('person', p, p.label, p.id, parts[parts.length - 1]);
  }
  if (!named.length) { // a flag named with one slip
    const near = (c.flags || []).filter((f) => words.some((w) => w.length > 5 && oneEditAway(w, f.name.toLowerCase())));
    if (near.length === 1) return { type: 'flag', item: near[0] };
    return null;
  }
  named.sort((a, b) => b.length - a.length);
  const best = named.filter((n) => n.length === named[0].length);
  return best.length === 1 ? { type: best[0].type, item: best[0].item } : { type: 'many', items: best };
}

const show = (p) => ({ label: `Show ${p.label}`, run: 'select', arg: p.id });
const traitsOf = (p) => Object.entries(p.traits || {}).map(([k, v]) => `${k} = ${v}`).join(', ');

function describePerson(p, c) {
  const on = Object.entries(p.flags || {}).filter(([, f]) => f.enabled);
  const state = p.failing ? `is failing: ${p.errors.join(' ') || 'no error text'}` : 'is healthy';
  return reply(`${p.label} ${state}\nTraits: ${traitsOf(p) || 'none'}.\nFlags on: ${on.map(([n, f]) => `${n}${f.reason ? ` (${f.reason})` : ''}`).join(', ') || 'none'}.`, [show(p), manual(4, 'What the reasons mean')],
    { card: { type: 'person', failing: !!p.failing, rows: Object.entries(p.traits || {}).map(([k, v]) => [k, String(v)]), chips: on.map(([n, f]) => [n, f.reason || '']) } });
}

function compare(a, b) {
  const keys = [...new Set([...Object.keys(a.traits || {}), ...Object.keys(b.traits || {})])];
  const differ = keys.filter((k) => String(a.traits[k]) !== String(b.traits[k]));
  const same = keys.filter((k) => !differ.includes(k));
  return reply(`${a.label} (${a.failing ? 'failing' : 'healthy'}) and ${b.label} (${b.failing ? 'failing' : 'healthy'}).\nDifferent: ${differ.map((k) => `${k}: ${a.traits[k] ?? 'not set'} and ${b.traits[k] ?? 'not set'}`).join('; ') || 'nothing'}.${same.length ? `\nSame: ${same.join(', ')}.` : ''}`, [show(a), show(b)],
    { card: { type: 'compare', heads: [[a.label, !!a.failing], [b.label, !!b.failing]], rows: keys.map((k) => [k, String(a.traits[k] ?? '–'), String(b.traits[k] ?? '–'), differ.includes(k)]) } });
}

function describeFlag(f) {
  const over = (f.overrides || []).map((o) => `${o.enabled ? 'on' : 'off'} for ${o.segment}`);
  return reply(`${f.name} is ${f.enabled ? 'on' : 'off'} by default.${over.length ? ` Overrides: ${over.join(', ')}.` : ' No segment overrides.'}\nRelease note: ${f.description || 'none written. Without one it is hard to link errors to this release.'}`, [{ label: 'Open the console', run: 'panel', arg: 'left' }, ask('What is a segment override?')], { card: { type: 'flag', on: !!f.enabled } });
}

const describeSegment = (s) => reply(`Segment ${s.name}${s.description ? `: ${s.description}` : ''}.\nRule: ${(s.rules || []).join(' and ') || 'not shown'}.\nI show the rule and leave matching it to you: that is the diagnosis.`, [{ label: 'Open the console', run: 'panel', arg: 'left' }, ask('What is a segment?')]);

function nextStep(c) {
  if (!inGame(c)) return reply('You are on the overview. Start the walkthrough: it guides you through every step.', [START, TOUR]);
  if (c.status === 'resolved') return reply('This incident is resolved. Read the report, then run it again with a new cause or open another scenario.', [manual(3, 'Review the checklist')]);
  if (c.status === 'failed') return reply('This run was not contained. Press Reset twice to try the same cause again.', [manual(5)]);
  const failing = (c.people || []).filter((p) => p.failing);
  if (!c.seenFailing) return reply(`Select a failing ${c.noun} (a red card)${failing.length ? `, for example ${failing[0].label}` : ''}. You will see their traits and what Flagsmith gave them.`, [...(failing.length ? [show(failing[0])] : []), manual(3)]);
  const healthy = (c.people || []).filter((p) => !p.failing);
  if (!c.seenHealthy) return reply(`Now select a healthy ${c.noun} and compare. Look for the traits that differ.`, [...(healthy.length ? [show(healthy[0])] : []), manual(3)]);
  return reply('Read the segment rules in the console and find one that fits every failing person and no healthy one. Then open the suspect flag, turn it off for that segment, check the blast radius and approve.', [HINT, AGENT, manual(3)]);
}

function status(c) {
  if (!inGame(c)) return reply('No incident is open. Choose a scenario on the overview.', [START]);
  const failing = (c.people || []).filter((p) => p.failing).map((p) => p.label);
  const clock = c.practice ? ' This one is untimed.' : c.status === 'running' ? ` ${Math.floor(c.remaining / 60)} min ${c.remaining % 60} s left.` : '';
  return reply(`${c.title}: ${c.affected} of ${c.total} affected, status ${c.status}.${failing.length ? ` Failing: ${list(failing)}.` : ''}${clock}`, [manual(2)], { card: { type: 'status', affected: c.affected, total: c.total } });
}

function errorsNow(c) {
  const seen = new Map();
  for (const p of c.people || []) if (p.failing) for (const e of p.errors) seen.set(e, (seen.get(e) || 0) + 1);
  if (!seen.size) return reply('Nobody is reporting an error right now.', []);
  return reply([...seen].map(([e, n]) => `${n} × ${e}`).join('\n'), [ask('What should I do now?')]);
}

const history = (c) => reply(c.log && c.log.length ? `Latest in the log:\n${c.log.slice(-5).join('\n')}` : 'Nothing has been changed in this run.', [{ label: 'Open the log', run: 'details', arg: 'log' }]);

function listThing(kind, c) {
  if (kind === 'scenarios') {
    const all = (c && c.scenarios) || [];
    if (!all.length) return reply('I cannot see the scenario list yet. Open the overview.', [{ label: 'Overview', run: 'home' }]);
    return reply(all.map((s) => `${s.title}: ${s.practice ? 'walkthrough, untimed' : `${Math.round(s.timeLimitSec / 60)} minutes`}${s.causes > 1 ? `, ${s.causes} possible causes` : ''}${s.generated ? ', generated' : ''}`).join('\n'), all.slice(0, 4).map((s) => ({ label: `Open ${s.title}`, run: 'scenario', arg: s.id })));
  }
  if (!inGame(c)) return reply(`Open a scenario first, then I can list its ${kind}.`, [START]);
  if (kind === 'flags') return reply((c.flags || []).map((f) => `${f.name}: ${f.enabled ? 'on' : 'off'}`).join('\n') || 'No flags loaded yet.', (c.flags || []).slice(0, 4).map((f) => ask(`What does ${f.name} do?`)));
  if (kind === 'segments') return reply((c.segments || []).map((s) => `${s.name}: ${(s.rules || []).join(' and ')}`).join('\n') || 'No segments loaded yet.', [ask('What is a segment?')]);
  const people = c.people || [];
  return reply(people.map((p) => `${p.label}: ${p.failing ? 'failing' : 'healthy'}`).join('\n'), people.filter((p) => p.failing).slice(0, 3).map(show));
}

/* ---------------- things Shippy can do (navigation only; nothing here changes a flag) ---------------- */
const COMMANDS = [
  { name: 'help', hint: 'what I can do' }, { name: 'next', hint: 'what to do now' }, { name: 'status', hint: 'the incident right now' }, { name: 'errors', hint: 'what the errors say' },
  { name: 'flags', hint: 'list the flags' }, { name: 'segments', hint: 'list the segment rules' }, { name: 'people', hint: 'who is failing and who is fine' }, { name: 'scenarios', hint: 'list the scenarios' },
  { name: 'explain', hint: 'explain a flag, segment, person or topic' }, { name: 'compare', hint: 'compare two people' }, { name: 'log', hint: 'what changed' }, { name: 'topics', hint: 'everything I know about' },
  { name: 'tour', hint: 'show me around' }, { name: 'manual', hint: 'open the flight manual' }, { name: 'model', hint: 'choose the AI model' }, { name: 'clear', hint: 'forget this conversation' },
];
export { COMMANDS };

const TOUR = { label: 'Show me around', run: 'tour' };

const DOINGS = [
  [/\b(show me around|tour|walk me through the (screen|app|interface))\b/, () => reply('I will point at each part of the screen. I never click anything for you.', [], { run: { name: 'tour' } })],
  [/^(please )?(choose|change|select|pick|switch|connect)\b.*\b(model|ollama)\b/, () => reply('Opening the model settings. Pick any model your server offers, or none.', [], { run: { name: 'models' } })],
  [/\b(dark|night)\b.*\b(mode|theme)\b|^(go )?dark$/, () => reply('Switching to the dark theme.', [], { run: { name: 'theme', arg: 'dark' } })],
  [/\b(light|day)\b.*\b(mode|theme)\b|^(go )?light$/, () => reply('Switching to the light theme.', [], { run: { name: 'theme', arg: 'light' } })],
  [/\b(open|show)\b.*\b(manual|handbook|book)\b/, () => reply('Opening the Flight Manual.', [], { run: { name: 'manual', arg: 0 } })],
  [/\b(open|show)\b.*\babout\b/, () => reply('Opening About.', [], { run: { name: 'about' } })],
  [/\b(open|show|hide|close|toggle)\b.*\b(console|flag panel)\b/, () => reply('Toggling the console.', [], { run: { name: 'panel', arg: 'left' } })],
  [/\b(open|show|hide|close|toggle)\b.*\b(inspector|details panel|right panel)\b/, () => reply('Toggling the details panel.', [], { run: { name: 'panel', arg: 'right' } })],
  [/\b(open|show)\b.*\blog\b/, () => reply('Opening the log.', [], { run: { name: 'details', arg: 'log' } })],
  [/\b(open|show)\b.*\bexperiment\b/, () => reply('Here are the experiment results.', [{ label: 'Open the results', run: 'link', arg: 'experiment.html' }])],
  [/\b(go|back|take me)\b.*\b(home|overview)\b/, () => reply('Going to the overview.', [], { run: { name: 'home' } })],
  [/^(please )?(start|open|play|run)\b.*\b(walkthrough|tutorial|oxygen|checkout|airlock|scenario)\b/, (q, c) => {
    const all = (c && c.scenarios) || [];
    const hit = all.find((s) => s.title.toLowerCase().split(/[^a-z]+/).some((w) => w.length > 4 && q.includes(w))) || (/walkthrough|tutorial/.test(q) ? all.find((s) => s.practice) : null);
    return hit ? reply(`Opening the brief for ${hit.title}. You decide when to begin.`, [], { run: { name: 'scenario', arg: hit.id } }) : listThing('scenarios', c);
  }],
];

const SPOILER = /\b(which|what)\b.*\b(flag|segment|cause|culprit)\b.*\b(broke|broken|breaking|causing|caused|is wrong|is failing|should i (turn|disable|switch|override)|to (turn off|disable|override)|is it)\b|\b(which|what) (flag|segment) is it\b|\b(give|tell) me the (answer|solution)\b|\bsolve (it|this)( for me)?\b|\bwhat(s| is) the (answer|solution|root cause|culprit)\b|\bwho matches\b|\bwhich segment (matches|fits)\b|\bfix it for me\b/;
const refuse = () => reply('I will not give a scenario’s answer away. Compare a failing and a healthy person and read the segment rules. A hint or the incident agent can help.', [HINT, AGENT, manual(3)], { kind: 'spoiler', used: [] });

const fromScreen = (r) => ({ used: [], ...r, kind: 'screen' });
const fromNote = (n, extra = [], used = [n.id]) => ({ ...reply(n.text, [...n.actions, ...extra], { title: n.title }), kind: 'note', used });
const unknown = (near = []) => ({ ...reply(near.length ? 'I am not sure about that. Did you mean one of these?' : 'I do not know that yet. I only answer about Ship Happens, Flagsmith as it uses it, and what is on your screen. Try one of these, or type /help.', near.length ? near.map((n) => ask(n.title)) : [ask('What is Ship Happens?'), ask('How do I solve an incident?'), ask('How do I use it on my own project?'), manual(0)]), kind: near.length ? 'clarify' : 'unknown', used: [] });

function help(c) {
  return reply(`I work without any AI model.\n• Ask how anything works, in your own words.\n• ${inGame(c) ? 'Ask about the screen: “what now?”, “why is … failing?”, “compare … and …”, “what does … do?”' : 'Open a scenario and I can read the screen with you.'}\n• Tell me to open or switch things: “dark mode”, “open the manual”, “show me around”.\n• Commands: ${COMMANDS.map((x) => `/${x.name}`).join(' ')}\nI never change a flag.`, [TOUR, ask(inGame(c) ? 'What should I do now?' : 'How do I start?')]);
}

function command(text, c, memory) {
  const [name, ...rest] = text.slice(1).trim().split(/\s+/);
  const arg = rest.join(' ');
  const found = COMMANDS.filter((x) => x.name.startsWith(String(name || 'help').toLowerCase()));
  const exact = found.find((x) => x.name === name) || (found.length === 1 ? found[0] : null);
  if (!exact) return fromScreen(reply(found.length ? `Which command? ${found.map((x) => `/${x.name}`).join(' ')}` : 'There is no such command. Type /help.', found.map((x) => ({ label: `/${x.name}`, run: 'ask', arg: `/${x.name}` }))));
  switch (exact.name) {
    case 'help': return fromScreen(help(c));
    case 'next': return fromScreen(nextStep(c));
    case 'status': return fromScreen(status(c));
    case 'errors': return fromScreen(inGame(c) ? errorsNow(c) : status(c));
    case 'log': return fromScreen(inGame(c) ? history(c) : status(c));
    case 'flags': case 'segments': case 'people': case 'scenarios': return fromScreen(listThing(exact.name, c));
    case 'topics': return fromScreen(reply(NOTES.map((n) => n.title).join(' · '), [ask('How do I solve an incident?'), ask('How do I use it on my own project?')]));
    case 'tour': return fromScreen(DOINGS[0][1]());
    case 'manual': return fromScreen(reply('Opening the Flight Manual.', [], { run: { name: 'manual', arg: Number.isInteger(Number(arg)) && arg ? Math.max(0, Math.min(8, Number(arg))) : 0 } }));
    case 'model': return fromScreen(reply('Opening the model settings.', [], { run: { name: 'models' } }));
    case 'clear': return fromScreen(reply('Conversation cleared.', [], { run: { name: 'clear' } }));
    case 'explain': return arg ? respond(`explain ${arg}`, c, memory) : fromScreen(reply('Explain what? For example /explain segments.', [ask('/topics')]));
    case 'compare': return arg ? respond(`compare ${arg}`, c, memory) : fromScreen(reply('Compare whom? For example /compare Varga Okafor.', []));
    default: return fromScreen(help(c));
  }
}

const HELLO = /^(hi|hello|hey|yo|good (morning|afternoon|evening))\b[!. ]*$/;
const THANKS = /^(thanks|thank you|thx|great|nice|cool|ok thanks)\b[!. ]*$/;
const MORE = /^(more|tell me more|go on|and\??|what else|continue)[?!. ]*$/;
const PRONOUN = /\b(it|its|they|them|their|he|she|him|her|that one|this one)\b/;

/**
 * Answers that need no model. `memory` is a plain object the caller keeps for this conversation: it lets a follow-up
 * refer to the last person, flag, segment or topic. `kind` says where the answer came from.
 */
export function respond(question, c, memory = {}) {
  const text = String(question).trim();
  if (!text) return { ...reply('Ask me anything about Ship Happens, or type /help.'), kind: 'empty', used: [] };
  if (text.startsWith('/')) return command(text, c, memory);
  const q = text.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ');

  // names remembered from another incident would point at the wrong things
  const scene = inGame(c) ? c.title : '';
  if (memory.scene !== scene) { memory.scene = scene; delete memory.person; delete memory.flag; delete memory.segment; delete memory.last; }

  if (SPOILER.test(q)) return refuse();
  if (HELLO.test(q)) return fromScreen(reply('Hello. Ask me how something works, or what to do next.', [TOUR, ask('What can you do?')]));
  if (THANKS.test(q)) return fromScreen(reply('You are welcome.'));
  if (/^(help|what can you do|commands)[?!. ]*$/.test(q)) return fromScreen(help(c));
  if (MORE.test(q) && memory.related && memory.related.length) {
    const [id, ...rest] = memory.related;
    const n = NOTES.find((x) => x.id === id);
    memory.related = rest;
    if (n) return fromNote(n);
  }

  for (const [pattern, run] of DOINGS) if (pattern.test(q)) return fromScreen(run(q, c));

  if (/\b(what (should|do) i do( now| next)?|what now|what next|next step|now what|guide me|i dont know what to do)\b/.test(q)) return fromScreen(nextStep(c));
  if (/^(whats? |what is )?(the )?(current )?status\??$|\bstatus (of this|now)\b|\bhow many (are )?(affected|failing)\b|\bhow much time\b|\bwho(s| is| are)? failing\b|^who(s| is) affected\??$|\b(whats|what is) (happening|wrong)( here| now)?\??$|\btime left\b/.test(q)) return fromScreen(status(c));
  if (inGame(c) && /\b(what (are|do) the errors|error messages?|what errors|symptoms?)\b/.test(q)) return fromScreen(errorsNow(c));
  if (inGame(c) && /\b(what (has )?changed|history|what happened|who approved|recent changes)\b/.test(q)) return fromScreen(history(c));
  const listing = /\b(list|which|show|what are)\b.*\b(flags|segments|people|crew|customers|scenarios|missions)\b/.exec(q) || /^(flags|segments|people|crew|customers|scenarios|missions)\??$/.exec(q);
  if (listing && !/\bfailing\b/.test(q)) {
    const word = listing[listing.length - 1];
    return fromScreen(listThing(/crew|customers|people/.test(word) ? 'people' : /mission|scenario/.test(word) ? 'scenarios' : word, c));
  }

  if (inGame(c)) {
    if (/\bcompare\b|\bdifference between\b|\bvs\b|\bversus\b/.test(q)) {
      const found = (c.people || []).filter((p) => {
        const last = p.label.toLowerCase().replace(/\(.*?\)/g, '').split(/[\s.]+/).filter((x) => x.length > 2).pop();
        return q.includes(p.id.toLowerCase()) || q.includes(p.label.toLowerCase()) || (last && new RegExp(`\\b${last}\\b`).test(q));
      });
      if (found.length >= 2) return fromScreen(compare(found[0], found[1]));
      if (found.length === 1 && memory.person && memory.person !== found[0].id) { const other = c.people.find((p) => p.id === memory.person); if (other) return fromScreen(compare(found[0], other)); }
    }
    let entity = findEntity(text, c);
    // "why is she failing", "what does it do": the thing last talked about
    if (!entity && PRONOUN.test(q) && /\b(why|what|show|explain|traits|do|does|failing|rule)\b/.test(q)) {
      const kind = /\b(he|she|him|her|they|them|their)\b/.test(q) ? 'person' : memory.lastKind;
      const item = kind === 'person' ? (c.people || []).find((p) => p.id === memory.person) : kind === 'flag' ? (c.flags || []).find((f) => f.name === memory.flag) : kind === 'segment' ? (c.segments || []).find((s) => s.name === memory.segment) : null;
      if (item) entity = { type: kind, item };
    }
    if (!entity && /\bwhy\b.*\b(this|selected)\b/.test(q) && c.selected) { const item = (c.people || []).find((p) => p.id === c.selected); if (item) entity = { type: 'person', item }; }
    if (entity && entity.type === 'many') return { ...fromScreen(reply('Which one do you mean?', entity.items.slice(0, 3).map((n) => ask(n.type === 'person' ? `Tell me about ${n.item.label}` : `Explain ${n.item.name}`)))), kind: 'clarify' };
    if (entity) {
      memory.lastKind = entity.type;
      if (entity.type === 'person') { memory.person = entity.item.id; return fromScreen(describePerson(entity.item, c)); }
      if (entity.type === 'flag') { memory.flag = entity.item.name; return fromScreen(describeFlag(entity.item)); }
      memory.segment = entity.item.name; return fromScreen(describeSegment(entity.item));
    }
  }

  const found = search(text);
  if (!found.length) {
    // close but not enough: offer topics sharing a word rather than guess
    const words = mend(tokens(text)).words;
    const near = index.filter((d) => words.filter((w) => w.length > 3 && d.strong.includes(w)).length >= 1 && words.length <= 3).slice(0, 3).map((d) => d.n);
    return unknown(near);
  }
  const [best, second] = found;
  if (second && second.score > best.score * 0.97 && best.coverage < 0.7) return { ...unknown([best.note, second.note]) };
  const related = found.slice(1).filter((r) => r.score > best.score * 0.5).slice(0, 2);
  memory.related = related.map((r) => r.note.id);
  memory.last = best.note.id;
  const fixed = mend(tokens(text)).fixed;
  const result = fromNote(best.note, related.map((r) => ask(r.note.title)), found.map((r) => r.note.id));
  if (fixed.length) result.readAs = fixed.map(([a, b]) => `“${a}” as “${b}”`).join(', ');
  return result;
}

export const answer = (question, context) => respond(question, context, {});

/** Completions for what is being typed: commands, then the screen's names, then topics. */
export function complete(typed, c, limit = 5) {
  const t = String(typed).toLowerCase().trimStart();
  if (!t) return [];
  if (t.startsWith('/')) return COMMANDS.filter((x) => `/${x.name}`.startsWith(t)).slice(0, limit).map((x) => ({ text: `/${x.name}`, hint: x.hint }));
  if (t.length < 3) return [];
  const names = inGame(c) ? [...(c.people || []).map((p) => `Why is ${p.label} ${p.failing ? 'failing' : 'healthy'}?`), ...(c.flags || []).map((f) => `What does ${f.name} do?`), ...(c.segments || []).map((s) => `Explain ${s.name}`)] : [];
  const topics = NOTES.map((n) => n.title);
  const words = t.split(/\s+/);
  return [...names, ...topics].filter((s) => { const low = s.toLowerCase(); return words.every((w) => low.includes(w)) && low !== t; }).slice(0, limit).map((s) => ({ text: s, hint: '' }));
}

export const SUGGESTIONS = {
  home: ['Show me around', 'How do I start?', 'List the scenarios', 'How do I use it on my own project?'],
  game: ['What should I do now?', 'What are the errors?', 'Who is failing?', 'List the flags'],
};
