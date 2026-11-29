const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const brain = () => import(pathToFileURL(path.join(__dirname, '..', 'public', 'js', 'shippy-brain.js')).href);
const { ask } = require('../server/shippy');

const EXPECT = {
  'What is Ship Happens?': 'what-is', 'how do i start': 'get-started', 'How do I solve an incident?': 'triage', 'what is a segment?': 'segments',
  'how do I undo a change?': 'rollback', 'I made a mistake with the wrong flag': 'rollback', 'what does STATIC mean': 'reasons', 'what is blast radius': 'blast-radius',
  'can the agent change my flags?': 'agent-safety', 'How do I use it on my own project?': 'own-project', 'can I use this with my website database': 'own-project',
  'how do I set up ollama': 'ollama', 'what is feature health': 'feature-health', 'keyboard shortcuts': 'keys', 'the 3d ship is not showing': 'three-d',
  'who made this?': 'about', 'is it safe on production': 'own-safety', 'my fix did not work': 'still-failing', 'tell me about the experiment': 'experiment',
  'which flagsmith features are used': 'flagsmith', 'how to export users to csv': 'report', 'what are the limitations': 'limits', 'how are outcomes graded': 'grades',
};

test('shippy: finds the right note for ordinary questions, without any model', async () => {
  const { answer, NOTES } = await brain();
  assert.ok(NOTES.length >= 40);
  assert.equal(new Set(NOTES.map((n) => n.id)).size, NOTES.length);
  const wrong = Object.entries(EXPECT).map(([q, id]) => [q, id, answer(q).used[0]]).filter(([, id, got]) => id !== got);
  assert.deepEqual(wrong, []);
});

test('shippy: says it does not know, and never gives a scenario answer away', async () => {
  const { answer, NOTES } = await brain();
  for (const q of ['what is the weather in Paris', 'write me a poem about cats', 'asdf qwerty', 'who won the world cup']) assert.equal(answer(q).kind, 'unknown', q);
  for (const q of ['which flag broke it?', 'give me the answer', 'what is the root cause', 'solve it for me', 'which segment should I turn off in this one']) assert.equal(answer(q).kind, 'spoiler', q);
  const everything = NOTES.map((n) => n.text).join(' ');
  for (const secret of ['legacy-suits', 'oxygen_filter_v2', 'checkout_v3', 'old-app', 'eu-consent']) assert.ok(!everything.includes(secret), secret);
});

const person = (id, label, failing, traits, errors = []) => ({ id, label, failing, traits, errors, flags: { new_filter: { enabled: true, reason: 'STATIC' } } });
const GAME = {
  view: 'game', title: 'A test incident', status: 'running', affected: 2, total: 3, remaining: 125, noun: 'crew member', practice: false,
  people: [person('c1', 'Lt. Varga', true, { firmware: 2, deck: 7 }, ['Handshake rejected.']), person('c2', 'Ens. Okafor', false, { firmware: 4, deck: 7 }), person('c3', 'Chef Dubois', true, { firmware: 1, deck: 2 }, ['Handshake rejected.'])],
  flags: [{ name: 'new_filter', enabled: true, description: 'New filter. Needs firmware 3.', overrides: [] }, { name: 'dark_map', enabled: false, description: '', overrides: [{ segment: 'old', enabled: true }] }],
  segments: [{ name: 'old-suits', description: 'Old suits', rules: ['firmware < 3'] }],
  log: ['Mission started.'], scenarios: [{ id: 'training', title: 'First Day', practice: true, timeLimitSec: 300, causes: 1 }, { id: 'o2', title: 'The Oxygen Crisis', practice: false, timeLimitSec: 300, causes: 3 }], seenFailing: false, seenHealthy: false,
};

test('shippy: reads the screen: next step, status, people, flags, segments, errors', async () => {
  const { respond } = await brain();
  const ask = (q, c = GAME, m = {}) => respond(q, c, m);
  assert.match(ask('what should I do now?').text, /failing crew member.*Lt\. Varga/);
  assert.match(ask('what now', { ...GAME, seenFailing: true }).text, /healthy/);
  assert.match(ask('what next', { ...GAME, seenFailing: true, seenHealthy: true }).text, /segment rules/);
  assert.match(ask('who is failing?').text, /2 of 3 affected.*Lt\. Varga.*2 min 5 s/);
  assert.match(ask('why is Varga failing?').text, /Handshake rejected[\s\S]*firmware = 2[\s\S]*STATIC/);
  assert.match(ask('compare Varga and Okafor').text, /Different: firmware: 2 and 4\.[\s\S]*Same: deck/);
  assert.match(ask('what does new_filter do?').text, /on by default[\s\S]*Needs firmware 3/);
  assert.match(ask('explain dark_map').text, /off by default.*Overrides: on for old[\s\S]*none written/);
  assert.match(ask('explain the old-suits segment').text, /firmware < 3[\s\S]*leave matching it to you/);
  assert.match(ask('what are the errors?').text, /2 × Handshake rejected/);
  assert.match(ask('list the flags').text, /new_filter: on\ndark_map: off/);
  assert.match(ask('what should I do now?', { view: 'home' }).text, /walkthrough/);
  assert.match(ask('list the scenarios', { view: 'home', scenarios: GAME.scenarios }).text, /First Day: walkthrough[\s\S]*3 possible causes/);
});

test('shippy: follow-ups use what was just talked about, and forget it in another incident', async () => {
  const { respond } = await brain();
  const memory = {};
  respond('tell me about Chef Dubois', GAME, memory);
  assert.match(respond('why is he failing?', GAME, memory).text, /Chef Dubois is failing/);
  assert.match(respond('compare with Okafor', GAME, memory).text, /Ens\. Okafor.*Chef Dubois|Chef Dubois.*Ens\. Okafor/);
  respond('what does new_filter do', GAME, memory);
  assert.match(respond('what does it do?', GAME, memory).text, /new_filter/);
  assert.doesNotMatch(respond('what does it do?', { ...GAME, title: 'Another' }, memory).text, /new_filter/);
  const m2 = {};
  respond('what is a segment?', GAME, m2);
  const more = respond('tell me more', GAME, m2);
  assert.ok(more.kind === 'note' || more.kind === 'unknown');
});

test('shippy: commands, typos, navigation, and asking when unsure', async () => {
  const { respond, complete, COMMANDS } = await brain();
  const ask = (q, c = GAME) => respond(q, c, {});
  assert.match(ask('/help').text, /without any AI model/);
  assert.match(ask('/flags').text, /new_filter/);
  assert.match(ask('/s').text, /Which command\? \/status \/segments \/scenarios/);
  assert.match(ask('/nonsense').text, /no such command/);
  assert.equal(ask('what is a segmnet?').used[0], 'segments');
  assert.ok(ask('what is a segmnet?').readAs.includes('segment'));
  assert.deepEqual(ask('dark mode').run, { name: 'theme', arg: 'dark' });
  assert.deepEqual(ask('connect ollama').run, { name: 'models' });
  assert.deepEqual(ask('show me around').run, { name: 'tour' });
  assert.deepEqual(ask('open the manual').run, { name: 'manual', arg: 0 });
  assert.deepEqual(ask('start the oxygen scenario', { view: 'home', scenarios: GAME.scenarios }).run, { name: 'scenario', arg: 'o2' });
  assert.equal(ask('how do I set up ollama').used[0], 'ollama');
  assert.equal(complete('/ex', GAME)[0].text, '/explain');
  assert.ok(complete('varga', GAME).some((x) => /Why is Lt\. Varga failing/.test(x.text)));
  assert.ok(COMMANDS.length >= 14);
});

test('shippy: questions about the app are not mistaken for the screen or for asking the answer', async () => {
  const { respond } = await brain();
  for (const q of ['What do the system status colours mean?', 'who is affected by my change', 'What is a flag, how does this work', 'which flagsmith features are used', 'what is the incident agent']) assert.equal(respond(q, GAME, {}).kind, 'note', q);
});

test('shippy: nothing it offers to do can change a flag', async () => {
  const { respond, NOTES } = await brain();
  const allowed = new Set(['manual', 'agent', 'hint', 'start', 'ask', 'link', 'select', 'panel', 'details', 'models', 'tour', 'theme', 'scenario', 'home', 'about', 'clear', 'dashboard']);
  const seen = new Set(NOTES.flatMap((n) => n.actions.map((a) => a.run)));
  for (const q of ['/help', '/next', 'why is Varga failing', 'what does new_filter do', 'dark mode', 'show me around', 'give me the answer', 'asdf']) { const r = respond(q, GAME, {}); r.actions.forEach((a) => seen.add(a.run)); if (r.run) seen.add(r.run.name); }
  assert.deepEqual([...seen].filter((x) => !allowed.has(x)), []);
});

test('shippy: the model only rewords matching notes, and every failure falls back to the note', async () => {
  const cfg = { model: 'fake', timeoutMs: 1000 };
  let seen;
  const good = await ask('what is a segment?', { cfg, send: async (_c, body) => { seen = body; return { choices: [{ message: { content: '<think>hm</think>**A segment** is a rule.' } }] }; } });
  assert.deepEqual([good.source, good.answer], ['model', 'A segment is a rule.']);
  assert.match(seen.messages[1].content, /^NOTES:\n- Segments:/);
  assert.equal(seen.tools, undefined, 'the model gets no tools');
  const never = async () => { throw new Error('must not be called'); };
  assert.equal((await ask('write me a poem about cats', { cfg, send: never })).kind, 'unknown');
  assert.equal((await ask('give me the answer', { cfg, send: never })).kind, 'spoiler');
  assert.equal((await ask('what is a segment?', { cfg: null, send: never })).source, 'builtin');
  const failed = await ask('what is a segment?', { cfg, send: async () => { throw new Error('down'); } });
  assert.deepEqual([failed.source, failed.reason], ['builtin', 'the model could not be reached']);
  assert.equal((await ask('what is a segment?', { cfg, send: async () => ({}) })).reason, 'the model gave no answer');
});
