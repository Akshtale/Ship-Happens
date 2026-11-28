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
