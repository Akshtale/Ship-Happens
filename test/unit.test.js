// Pure unit tests: no stack required.
const test = require('node:test');
const assert = require('node:assert');
const { serializeIdentity } = require('../server/flagsmith');
const { Proposals } = require('../server/proposals');
const { hostName, sameOrigin } = require('../server/validate');

test('writes: only our own pages, also behind a proxy that rewrites Host to localhost', () => {
  const named = new Set(['box-3000.app.github.dev']);
  const ok = (headers, names = named) => sameOrigin({ headers }, names);
  assert.ok(ok({ host: 'localhost:3000' }), 'curl sends no Origin');
  assert.ok(ok({ host: 'localhost:3000', origin: 'http://localhost:3000' }));
  assert.ok(ok({ host: 'localhost:3000', origin: 'https://box-3000.app.github.dev', 'sec-fetch-site': 'same-origin' }));
  assert.ok(!ok({ host: 'localhost:3000', origin: 'https://box-3000.app.github.dev', 'sec-fetch-site': 'cross-site' }));
  assert.ok(!ok({ host: 'localhost:3000', origin: 'https://other-3000.app.github.dev' }), 'another codespace is not us');
  assert.ok(!ok({ host: 'localhost:3000', origin: 'http://localhost:5500' }), 'another local app is not named');
  assert.ok(!ok({ host: 'localhost:3000', origin: 'https://box-3000.app.github.dev' }, new Set()), 'unnamed means refused');
  assert.ok(!ok({ host: 'localhost:3000', origin: 'not a url' }));
});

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

test('private model hosts are whole names or real private IPv4 literals, never look-alikes', () => {
  const { isPrivateUrl } = require('../server/net');
  const { config } = require('../server/llm-agent');
  for (const host of ['localhost', 'LOCALHOST', 'host.docker.internal', '[::1]', '127.0.0.1', '10.1.2.3', '192.168.0.9', '172.16.0.1', '172.31.255.255']) assert.equal(isPrivateUrl(`http://${host}:11434/v1`), true, host);
  for (const host of ['localhost.evil.com', 'host.docker.internal.evil.com', '10.example.com', '127.evil.com', '127.0.0.1.nip.io', '192.168.1.1.evil.com', '172.16.evil.com', '172.32.0.1', '11.0.0.1', '8.8.8.8', 'localhostx']) {
    assert.equal(isPrivateUrl(`http://${host}/v1`), false, host);
    assert.equal(config({ AGENT_BASE_URL: `http://${host}/v1`, AGENT_MODEL: 'm' }).effort, '', host);
  }
  assert.equal(isPrivateUrl('http://localhost@evil.com/v1'), false);
  assert.equal(isPrivateUrl('not a url'), false);
});

test('an invalid AGENT_BASE_URL is reported, not thrown, and no model is used', async () => {
  const { Models } = require('../server/models');
  for (const url of ['not a url', 'localhost:11434/v1', 'http://']) {
    const models = new Models({ AGENT_BASE_URL: url, AGENT_MODEL: 'm' }, async () => { throw new Error('must not be called'); });
    assert.equal(await models.current(), null);
    const seen = await models.describe(true);
    assert.equal(seen.current, null);
    assert.match(seen.servers[0].error, /not a valid/);
  }
  const lookalike = new Models({ AGENT_BASE_URL: 'http://10.example.com/v1' }, async () => { throw new Error('down'); });
  assert.equal((await lookalike.describe(true)).servers[0].remote, true);
});

test('mission preflight requires what the engine uses; every shipped and generated mission passes', () => {
  const nodeFs = require('node:fs'); const nodePath = require('node:path'); const dir = nodePath.join(__dirname, '../missions');
  const read = (f) => JSON.parse(nodeFs.readFileSync(nodePath.join(dir, f), 'utf8'));
  for (const f of nodeFs.readdirSync(dir).filter((f) => f.endsWith('.json'))) assert.doesNotThrow(() => validateMission(read(f), f));
  const { generate } = require('../server/director');
  for (let seed = 1; seed <= 200; seed++) assert.doesNotThrow(() => validateMission(generate(seed), 'generated'));
  const mut = (fn) => { const m = read('oxygen-crisis.json'); fn(m); return () => validateMission(m, 'x.json'); };
  assert.throws(mut((m) => { delete m.solution; }), /solution/);
  assert.throws(mut((m) => { m.solution.feature = 'nope'; }), /unknown feature/);
  assert.throws(mut((m) => { delete m.solution.segment; }), /unknown segment/);
  assert.throws(mut((m) => { delete m.debrief; }), /debrief/);
  assert.throws(mut((m) => { delete m.debrief.F; }), /debrief/);
  assert.throws(mut((m) => { delete m.features[0].enabled; }), /boolean "enabled"/);
});

test('float traits survive a mission that was saved as JSON', () => {
  const m = { segments: [{ conditions: [{ property: 'v', value: '4.2' }] }] };
  assert.ok(new Engine().floatProps(m).has('v'));
  assert.deepEqual(Object.keys(m), ['segments'], 'nothing is added to what the Director saves');
  assert.ok(new Engine().floatProps({ ...m, _floatProps: {} }).has('v'), 'older saved files hold an empty object');
});

const { Director, generate } = require('../server/director');
function fakeDirectorEngine() {
  const calls = { provision: 0, forgot: [] };
  const engine = { missions: {}, runs: {}, missionsDir: require('node:path').join(__dirname, 'no-such-dir'),
    provision: async () => { calls.provision += 1; await new Promise((r) => setTimeout(r, 5)); },
    start: async (id) => { engine.runs[id] = { result: { grade: 'S' } }; },
    snapshot: async () => ({ affected: 3 }), apply: async () => ({ affectedAfter: 0 }),
    forget: async (id) => { calls.forgot.push(id); delete engine.missions[id]; } };
  return { engine, calls };
}

test('director: approving one plan twice at once provisions it once and keeps the winner', async () => {
  const { engine, calls } = fakeDirectorEngine();
  const d = new Director(engine);
  const { planId, summary } = d.propose(4242);
  const results = await Promise.allSettled([d.approve(planId), d.approve(planId)]);
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected']);
  assert.equal(results[1].reason.status, 404);
  assert.equal(calls.provision, 2, 'build and reset, for one approval only');
  assert.deepEqual(calls.forgot, []);
  assert.ok(engine.missions[summary.id]);
});

test('director: a new plan never reuses the id, flag or segment names of a loaded or pending mission', () => {
  const { engine } = fakeDirectorEngine();
  const loaded = generate(4242);
  engine.missions[loaded.id] = loaded;
  const d = new Director(engine);
  const ids = [d.propose(4242), d.propose(4242), d.propose(4242 + 36 ** 4)].map((p) => p.summary.id);
  const all = [loaded, ...Object.values(d.plans)];
  assert.equal(new Set([loaded.id, ...ids]).size, 4);
  const names = all.flatMap((m) => [...m.features, ...m.segments].map((x) => x.name));
  assert.equal(new Set(names).size, names.length);
  for (const id of ids) assert.match('plan_' + id, /^plan_[a-z0-9-]{1,40}$/);
});

test('engine: writes to one mission run one at a time, and a change for a replaced run is refused', async () => {
  const e = new Engine(); const order = [];
  const job = (name, ms) => async () => { order.push('start ' + name); await new Promise((r) => setTimeout(r, ms)); order.push('end ' + name); };
  const failing = e.locked('a', async () => { throw new Error('boom'); });
  await Promise.all([assert.rejects(failing, /boom/), e.locked('a', job('1', 15)), e.locked('a', job('2', 1))]);
  assert.deepEqual(order, ['start 1', 'end 1', 'start 2', 'end 2']);

  const { e: engine, id } = fakeEngine(async () => { throw new Error('must not be called'); });
  const reset = engine.locked(id, async () => { engine.runs[id] = { ...engine.runs[id], token: 'new' }; });
  await assert.rejects(engine.apply(id, { type: 'set_flag', feature: 'oxygen_filter_v2', enabled: false }), (err) => err.status === 409);
  await reset;
});

test('engine: lists are read page by page, by number', async () => {
  const e = new Engine(); const asked = [];
  e.fs = { admin: async (_method, path) => { asked.push(path); return { results: [asked.length], next: asked.length < 3 ? 'http://evil.example/steal' : null }; } };
  assert.deepEqual(await e.listAll('/x/?a=1'), [1, 2, 3]);
  assert.deepEqual(asked, [1, 2, 3].map((n) => `/x/?a=1&page=${n}&page_size=100`));
});

test('an override whose creation never answered is found and removed, not left behind', async () => {
  const calls = [];
  const { e, id } = fakeEngine(async (method, path) => {
    calls.push(method + ' ' + path);
    if (method === 'GET' && path.includes('feature-segments')) return { results: calls.some((c) => c.startsWith('POST /features/feature-segments')) ? [{ id: 91, segment: 5 }] : [] };
    if (method === 'GET') return { results: [] };
    if (method === 'POST') throw new Error('socket hang up');
    return {};
  });
  await assert.rejects(e.apply(id, { type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits', enabled: false }), /Nothing was applied/);
  assert.ok(calls.includes('DELETE /features/feature-segments/91/'), calls.join(' | '));
});
