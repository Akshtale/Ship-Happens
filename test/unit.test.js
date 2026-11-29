// Pure unit tests: no stack required.
const test = require('node:test');
const assert = require('node:assert');
const { serializeIdentity } = require('../server/flagsmith');
const { Proposals } = require('../server/proposals');
const { hostName } = require('../server/validate');

test('whole-number traits compared with fractional thresholds are sent as floats (Flagsmith coerces conditions to the trait type)', () => {
  const body = serializeIdentity('u1', { app_version: 4, region: 'eu', deck: 7 }, new Set(['app_version']));
  assert.match(body, /"trait_key":"app_version","trait_value":4\.0\b/);
  assert.match(body, /"trait_key":"deck","trait_value":7\b(?!\.)/, 'other numbers stay integers');
  assert.match(body, /"trait_value":"eu"/);
  assert.equal(JSON.parse(body).traits[0].trait_value, 4, 'still valid JSON');
});

test('non-integer and negative values pass through unchanged', () => {
  const body = serializeIdentity('u1', { v: 3.9, w: -2 }, new Set(['v', 'w']));
  assert.match(body, /"trait_value":3\.9\b/);
  assert.match(body, /"trait_value":-2\.0\b/);
});

test('a trait value that merely looks like the marker is not rewritten', () => {
  const body = serializeIdentity('u1', { note: '__flagsmith_float__5' }, new Set());
  assert.match(body, /"trait_value":"__flagsmith_float__5"/);
});

test('proposals: unguessable, single-use, bound to mission and run', () => {
  const p = new Proposals();
  const a = p.create('m1', 'run-A', { type: 'set_flag', feature: 'f', enabled: false });
  assert.match(a.proposalId, /^[0-9a-f]{32}$/);
  assert.throws(() => p.redeem('0'.repeat(32), 'm1', 'run-A'), /No valid approval/);
  assert.throws(() => p.redeem(a.proposalId, 'm2', 'run-A'), /different mission run/);
  assert.throws(() => p.redeem(a.proposalId, 'm1', 'run-A'), /No valid approval/, 'consumed even by a failed attempt');
  const b = p.create('m1', 'run-A', { type: 'set_flag', feature: 'f', enabled: true });
  assert.deepEqual({ ...p.redeem(b.proposalId, 'm1', 'run-A') }, { type: 'set_flag', feature: 'f', enabled: true });
  assert.throws(() => p.redeem(b.proposalId, 'm1', 'run-A'), /No valid approval/, 'replay');
  assert.throws(() => p.redeem(123, 'm1', 'run-A'), /No valid approval/, 'type confusion');
});

test('proposals expire', () => {
  const p = new Proposals();
  const a = p.create('m1', 'r', { type: 'set_flag', feature: 'f', enabled: false });
  const realNow = Date.now; Date.now = () => realNow() + 121000;
  try { assert.throws(() => p.redeem(a.proposalId, 'm1', 'r'), /No valid approval/); } finally { Date.now = realNow; }
});

test('hostName normalises Host headers and configured names (ports, brackets, trailing dot, case)', () => {
  assert.equal(hostName('localhost:3000'), 'localhost');
  assert.equal(hostName('LOCALHOST'), 'localhost');
  assert.equal(hostName('[::1]:3000'), '::1');
  assert.equal(hostName('my-laptop.local:3000'), 'my-laptop.local', 'an operator may paste host:port into ALLOWED_HOSTS');
  assert.equal(hostName('example.com.'), 'example.com');
  assert.equal(hostName(undefined), '');
  assert.equal(hostName('evil.example:3000'), 'evil.example');
});

const { Experiment, MISSION } = require('../server/experiment');
const { validateMission } = require('../server/engine');

function fakeExperiment(failures) {
  let attempts = 0;
  const engine = { projects: { [MISSION]: { envKey: 'k' } }, fs: {
    evaluateIdentity: async () => ({ briefing_style: { value: 'control' } }),
    sendEvents: async () => { attempts += 1; if (attempts <= failures) throw new Error('upstream down'); },
  } };
  const x = new Experiment(engine); x.ready = true;
  return { x, attempts: () => attempts };
}

test('experiment: a failed exposure send is retried, not silently lost', async () => {
  const { x, attempts } = fakeExperiment(1);
  await assert.rejects(x.assign('p1'));
  assert.equal((await x.assign('p1')).experiment, true);
  assert.equal(attempts(), 2, 'second assign re-sent the undelivered exposure');
  await x.assign('p1');
  assert.equal(attempts(), 2, 'once delivered, it is not sent again');
  assert.equal(x.tally.real.control, 1, 'tallied once, after delivery');
});

test('experiment: a failed conversion send can be retried; concurrent sends deliver once', async () => {
  const f = fakeExperiment(0);
  await f.x.assign('p2');
  let n = 0; f.x.fs.sendEvents = async () => { n += 1; await new Promise((r) => setTimeout(r, 20)); if (n === 1) throw new Error('boom'); };
  await assert.rejects(f.x.record('p2', 'diagnosed'));
  const [a, b] = await Promise.all([f.x.record('p2', 'diagnosed'), f.x.record('p2', 'diagnosed')]);
  assert.deepEqual([a.accepted, b.accepted].sort(), [false, true]);
  assert.equal(n, 2, 'one failed attempt plus exactly one successful delivery');
});

test('mission preflight rejects malformed contributed JSON with actionable messages', () => {
  const good = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '../missions/oxygen-crisis.json'), 'utf8'));
  assert.doesNotThrow(() => validateMission(good, 'good.json'));
  const mut = (fn) => { const m = JSON.parse(JSON.stringify(good)); fn(m); return m; };
  assert.throws(() => validateMission(mut((m) => { m.failures[0].feature = 'nope'; }), 'x.json'), /unknown feature "nope"/);
  assert.throws(() => validateMission(mut((m) => { m.failures[0].identity.op = 'approx'; }), 'x.json'), /unsupported comparison/);
  assert.throws(() => validateMission(mut((m) => { m.population = []; }), 'x.json'), /non-empty array/);
  assert.throws(() => validateMission(mut((m) => { m.features.push({ ...m.features[0] }); }), 'x.json'), /duplicate feature/);
  assert.throws(() => validateMission(mut((m) => { m.segments[0].conditions[0].operator = 'WAT'; }), 'x.json'), /unsupported operator/);
});

const { Engine } = require('../server/engine');
function fakeEngine(admin) {
  const e = new Engine(); const id = 'oxygen-crisis';
  e.projects[id] = { projectId: 1, envId: 2, envKey: 'k', featureIds: { oxygen_filter_v2: 10, reactor_autotune: 11, comms_mesh_v2: 12, nav_holo_overlay: 13 }, segmentIds: { 'legacy-suits': 5 } };
  e.runs[id] = { status: 'running', startedAt: Date.now(), log: [], health: {}, lastTick: Date.now(), actions: 0, hintsUsed: 0, token: 't' };
  const snap = { affected: 5, crew: [] };
  e.snapshot = async () => snap; e.tick = async () => snap;
  e.fs = { admin };
  return { e, id };
}

test('a write whose response is lost is reconciled against real Flagsmith state (applied)', async () => {
  const { e, id } = fakeEngine(async (method, path) => {
    if (method === 'GET' && path.includes('/featurestates/')) return { results: [{ id: 1, feature: 10, enabled: false }] };
    if (method === 'PATCH') throw new Error('socket hang up');
    throw new Error('unexpected ' + method + path);
  });
  const r = await e.apply(id, { type: 'set_flag', feature: 'oxygen_filter_v2', enabled: false });
  assert.match(r.description, /confirmed by reading Flagsmith/);
});

test('a failed segment override leaves no half-made override behind and reports not-applied', async () => {
  const calls = [];
  const { e, id } = fakeEngine(async (method, path) => {
    calls.push(method + ' ' + path);
    if (method === 'GET' && path.includes('feature-segments')) return { results: calls.some((c) => c.startsWith('POST /features/feature-segments')) ? [{ id: 77, segment: 5 }] : [] };
    if (method === 'GET') return { results: [] };
    if (method === 'POST' && path === '/features/feature-segments/') return { id: 77 };
    if (method === 'POST') throw new Error('500');
    return {};
  });
  await assert.rejects(e.apply(id, { type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits', enabled: false }), /Nothing was applied/);
  assert.ok(calls.includes('DELETE /features/feature-segments/77/'), 'the orphan feature-segment was removed');
});

test('root-cause choice: reproducible by default, "random" never repeats the last cause, "same" replays it', () => {
  const { pickVariant } = require('../server/engine');
  const m = { variants: [{ id: 'b' }, { id: 'c' }] };
  assert.equal(pickVariant(m, undefined, 'c'), 'base');
  assert.equal(pickVariant(m, 'same', 'c'), 'c');
  assert.equal(pickVariant(m, 'same', undefined), 'base');
  for (const previous of ['base', 'b', 'c']) for (const r of [0, 0.5, 0.999]) assert.notEqual(pickVariant(m, 'random', previous, () => r), previous);
  assert.equal(pickVariant({}, 'random', 'base'), 'base');
  assert.throws(() => pickVariant(m, 'nope'), /Unknown variant/);
});

test('incident agent: proposes only when one segment isolates the affected users and an error matches a live flag', () => {
  const { diagnose } = require('../server/agent');
  const on = { checkout: { enabled: true }, banner: { enabled: true } };
  const identities = [
    { id: 'a', traits: { app: 4 }, flags: on, failing: true, symptom: 'Payment declined at checkout.' },
    { id: 'b', traits: { app: 5 }, flags: on, failing: false, symptom: '' },
  ];
  const flags = [{ name: 'checkout', description: 'New payment checkout.' }, { name: 'banner', description: 'Seasonal banner.' }];
  const segments = [{ name: 'old', conditions: [{ property: 'app', operator: 'LESS_THAN', value: '5' }] }];
  assert.deepEqual(diagnose({ identities, flags, segments }).proposal, { type: 'segment_override', feature: 'checkout', segment: 'old', enabled: false });
  assert.equal(diagnose({ identities, flags, segments: [{ name: 'all', conditions: [{ property: 'app', operator: 'GREATER_THAN', value: '0' }] }] }).proposal, null, 'a segment that also hits healthy users is refused');
  assert.equal(diagnose({ identities: identities.map((i) => ({ ...i, symptom: i.failing ? 'Zzz.' : '' })), flags, segments }).proposal, null, 'an unexplained error is not guessed at');
  assert.equal(diagnose({ identities, flags, segments, exclude: ['checkout'] }).proposal, null, 'a suspect that failed is not proposed again');
  assert.equal(diagnose({ identities: identities.map((i) => ({ ...i, failing: false })), flags, segments }).proposal, null);
});

test('model agent: code rejects an unsafe proposal, the model can correct it, and it never gets a write tool', async () => {
  const { runModel, config } = require('../server/llm-agent');
  assert.equal(config({}), null, 'off unless configured');
  const facts = {
    identities: [
      { id: 'a', traits: { app: 3 }, failing: true, symptom: 'Pay failed.', flags: { checkout: { enabled: true }, banner: { enabled: false } } },
      { id: 'b', traits: { app: 5 }, failing: false, symptom: '', flags: { checkout: { enabled: true }, banner: { enabled: true } } },
    ],
    flags: [{ name: 'checkout', enabled: true, description: 'pay' }, { name: 'banner', enabled: true, description: 'ad' }],
    segments: [{ name: 'old', conditions: [{ property: 'app', operator: 'LESS_THAN', value: '4' }] }, { name: 'all', conditions: [{ property: 'app', operator: 'GREATER_THAN', value: '0' }] }],
  };
  const call = (name, args = {}) => ({ choices: [{ message: { content: '', tool_calls: [{ id: name, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }], usage: { total_tokens: 10 } });
  const script = (...replies) => { const seen = []; let n = 0; return { seen, send: async (_cfg, body) => { seen.push(body); return replies[Math.min(n++, replies.length - 1)]; } }; };
  const cfg = { model: 'fake', timeoutMs: 1000 };

  const s = script(
    call('propose_override', { segment: 'old', feature: 'checkout' }), // before reading anything
    call('list_segments'), call('list_flags'),
    call('propose_override', { segment: 'all', feature: 'checkout' }), // would also hit a healthy user
    call('propose_override', { segment: 'old', feature: 'banner' }), // not on for the affected user
    call('propose_override', { segment: 'old', feature: 'checkout', reason: 'old app' }),
  );
  const out = await runModel(facts, [], cfg, s.send);
  assert.deepEqual(out.proposal, { type: 'segment_override', feature: 'checkout', segment: 'old', enabled: false });
  assert.equal(out.steps.filter((x) => x.finding.startsWith('Rejected')).length, 3);
  assert.equal(out.source.tokens, 60);
  assert.deepEqual(s.seen[0].tools.map((t) => t.function.name).sort(), ['evaluate_identity', 'list_flags', 'list_segments', 'no_safe_change', 'propose_override']);

  const excluded = script(call('list_segments'), call('list_flags'), call('propose_override', { segment: 'old', feature: 'checkout' }), call('no_safe_change', { reason: 'nothing left' }));
  assert.equal((await runModel(facts, ['checkout'], cfg, excluded.send)).proposal, null, 'a suspect that failed cannot be proposed again');
  await assert.rejects(runModel(facts, [], cfg, script(call('toString')).send), /did not finish/, 'unknown tools are refused and the loop is bounded');
  await assert.rejects(runModel(facts, [], cfg, async () => ({})), /no message/);
});

test('model agent: after enough reading, only the deciding tools are offered', async () => {
  const { runModel } = require('../server/llm-agent');
  const facts = { identities: [{ id: 'a', traits: { n: 1 }, failing: true, symptom: 'x', flags: { f: { enabled: true } } }, { id: 'b', traits: { n: 2 }, failing: false, symptom: '', flags: { f: { enabled: true } } }], flags: [{ name: 'f', enabled: true, description: 'x' }], segments: [{ name: 's', conditions: [{ property: 'n', operator: 'EQUAL', value: '1' }] }] };
  const call = (name, args = {}) => ({ choices: [{ message: { tool_calls: [{ id: name, function: { name, arguments: JSON.stringify(args) } }] } }] });
  const offered = [];
  const script = [call('list_segments'), call('list_flags'), ...Array(6).fill(call('evaluate_identity', { identity: 'a' }))];
  await assert.rejects(runModel(facts, [], { model: 'fake', timeoutMs: 1000 }, async (_c, body) => { offered.push(body.tools.map((t) => t.function.name)); return script.shift(); }), /did not finish/);
  assert.equal(offered[5].length, 5);
  assert.deepEqual(offered[6].sort(), ['no_safe_change', 'propose_override']);
});
