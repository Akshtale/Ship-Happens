const test = require('node:test');
const assert = require('node:assert/strict');
const { parseReport, parseCsv, suggestRules } = require('../connect/report');
const { evaluateSegment } = require('../connect/segments');
const { configFrom } = require('../connect/client');
const { investigate, writeBlocker } = require('../connect/core');
const { createCollector } = require('../connect/integrations/collector');

const rules = (...conditions) => ({ rules: [{ type: 'ALL', conditions }] });
const c = (property, operator, value) => ({ property, operator, value });

test('connect: segment membership says "cannot tell" instead of guessing', () => {
  assert.equal(evaluateSegment(rules(c('a', 'PERCENTAGE_SPLIT', '50')), { a: 1 }), null);
  assert.equal(evaluateSegment(rules(c('$.identity.key', 'EQUAL', 'x')), {}), null);
  assert.equal(evaluateSegment(rules(c('v', 'LESS_THAN', '4.2')), { v: 4 }), null, 'a whole number could be the integer 4 or the decimal 4.0');
  assert.equal(evaluateSegment(rules(c('v', 'LESS_THAN', '4.2')), { v: 4 }, new Set(['v'])), true);
  assert.equal(evaluateSegment(rules(c('a', 'SOMETHING_NEW', '1')), { a: 1 }), null);
  assert.equal(evaluateSegment(rules(c('a', 'EQUAL', '2'), c('b', 'PERCENTAGE_SPLIT', '5')), { a: 1 }), false, 'a known "no" settles an AND');
  assert.equal(evaluateSegment({ rules: [] }, {}), false);
});

test('connect: reports from CSV and JSON are typed and validated', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, ""y""",2\r\n'), [['a', 'b'], ['x, "y"', '2']]);
  const r = parseReport('id,status,error,app,zip,beta\nu1,failing,boom,4.0,007,true\nu2,healthy,,5,010,false\n', 'csv');
  assert.deepEqual(r.affected[0].traits, { app: 4, zip: '007', beta: true });
  assert.ok(r.floats.has('app'), '"4.0" is remembered as a decimal');
  const json = (affected, healthy) => JSON.stringify({ affected, healthy });
  assert.throws(() => parseReport(json([{ id: 'a', error: 'x' }], []), 'json'), /no healthy users/);
  assert.throws(() => parseReport(json([{ id: 'a' }], [{ id: 'b' }]), 'json'), /error/);
  assert.throws(() => parseReport(json([{ id: 'a', error: 'x' }], [{ id: 'a' }]), 'json'), /twice/);
  assert.throws(() => parseReport(json([{ id: 'a', error: 'x', traits: { n: { deep: 1 } } }], [{ id: 'b' }]), 'json'), /traits/);
  assert.throws(() => parseReport('name\nx', 'csv'), /"id" column/);
  assert.deepEqual(suggestRules([{ traits: { v: 1, r: 'eu' } }, { traits: { v: 2, r: 'us' } }], [{ traits: { v: 3, r: 'eu' } }]), ['v LESS_THAN 3']);
});

test('connect: the collector keeps a bounded, scrubbed sample that the tool accepts', () => {
  let time = 0;
  const log = createCollector({ maxHealthy: 2, windowMs: 1000, now: () => time });
  log.ok('old', {});
  time = 5000;
  log.ok('a', { n: 1 }); log.ok('b'); log.ok('c');
  log.fail('c', { n: 2 }, 'Bearer abc.def.ghi rejected for jo@example.com card 4111111111111111');
  log.ok('c');
  const report = log.report();
  assert.deepEqual(report.healthy.map((x) => x.id), ['b'], 'old entries fall out of the window, the cap holds, and a failing user is never healthy');
  assert.ok(!/abc\.def|jo@example|4111111111111111/.test(report.affected[0].error), report.affected[0].error);
  assert.equal(parseReport(JSON.stringify(report), 'json').affected.length, 1);
});

test('connect: a key is never sent unencrypted by default, and protected environments are not written to', () => {
  const base = { FLAGSMITH_ENVIRONMENT_KEY: 'e', FLAGSMITH_API_KEY: 'k' };
  assert.equal(configFrom(base).sdk, 'https://edge.api.flagsmith.com');
  assert.equal(configFrom({ ...base, FLAGSMITH_API_URL: 'https://flags.example.com/api/v1/' }).sdk, 'https://flags.example.com');
  assert.throws(() => configFrom({ ...base, FLAGSMITH_API_URL: 'http://flags.example.com' }), /unencrypted/);
  assert.doesNotThrow(() => configFrom({ ...base, FLAGSMITH_API_URL: 'http://localhost:8000' }));
  assert.throws(() => configFrom({}), /FLAGSMITH_ENVIRONMENT_KEY/);
  assert.match(writeBlocker({ use_v2_feature_versioning: true }), /Versioning/);
  assert.match(writeBlocker({ minimum_change_request_approvals: 1 }), /change requests/);
  assert.equal(writeBlocker({ minimum_change_request_approvals: null }), null);
});

test('connect: a model suspect the rules cannot confirm is flagged, and a large sample stays small in the prompt', async () => {
  const person = (id, failing) => ({ id, failing, symptom: failing ? 'Disk full.' : '', traits: { host: failing ? 'a' : 'b' }, flags: { emoji: { enabled: true } } });
  const facts = {
    identities: [...Array.from({ length: 30 }, (_, i) => person('f' + i, true)), ...Array.from({ length: 30 }, (_, i) => person('h' + i, false))],
    features: [{ id: 1, name: 'emoji', description: 'Emoji reactions.' }],
    segments: [{ id: 2, name: 'host-a', rules: [{ type: 'ALL', conditions: [c('host', 'EQUAL', 'a')] }] }],
    floats: new Set(),
  };
  const call = (name, args = {}) => ({ choices: [{ message: { tool_calls: [{ id: name, function: { name, arguments: JSON.stringify(args) } }] } }] });
  const replies = [call('list_segments'), call('list_flags'), call('propose_override', { segment: 'host-a', feature: 'emoji', reason: 'guess' })];
  let prompt;
  const result = await investigate(facts, { model: { model: 'fake', timeoutMs: 1000 }, send: async (_cfg, body) => { prompt = prompt || body.messages[1].content; return replies.shift(); } });
  assert.equal(result.agreement, 'cannot-confirm');
  assert.match(result.warnings[0], /UNCONFIRMED SUSPECT/);
  assert.match(prompt, /and 22 more/);
  assert.ok(prompt.length < 2000, String(prompt.length));
});

test('connect: Flagsmith signals support or question a proposal, and a webhook only goes to the trusted address', () => {
  const { describeSignals } = require('../connect/signals');
  const { hookTarget, currentHealth } = require('../server/feature-health');
  const now = Date.parse('2026-01-30T12:00:00Z');
  const signals = { changed: new Map([[1, '2026-01-01T00:00:00Z'], [2, '2026-01-30T11:00:00Z']]), unhealthy: new Map(), audit: [{ at: '2026-01-30T11:00:00Z', text: 'Flag state updated for feature: new_ranker', environment: 7 }, { at: '2026-01-30T11:00:00Z', text: 'other env new_ranker', environment: 8 }] };
  const candidates = [{ id: 1, name: 'old_flag' }, { id: 2, name: 'new_ranker' }];
  const out = describeSignals(signals, candidates, { feature: 'old_flag' }, 7, now);
  assert.deepEqual(out.timeline.map((t) => [t.feature, t.changed]), [['new_ranker', '1 h ago'], ['old_flag', '30 days ago']]);
  assert.equal(out.timeline[0].audit.length, 1, 'only this environment');
  assert.match(out.warnings[0], /old_flag was last changed .* but new_ranker \(1 h ago\) changed within a day/);
  assert.deepEqual(describeSignals(signals, candidates, { feature: 'new_ranker' }, 7, now).warnings, []);

  const events = [{ feature: 1, environment: 7, type: 'UNHEALTHY', created_at: '1' }, { feature: 1, environment: 7, type: 'HEALTHY', created_at: '2' }, { feature: 2, environment: null, type: 'UNHEALTHY', created_at: '1' }, { feature: 3, environment: 8, type: 'UNHEALTHY', created_at: '1' }];
  assert.deepEqual([...currentHealth(events, 7).keys()], [2]);
  assert.equal(hookTarget('http://flagsmith:8000/api/v1/feature-health/abc', 'https://flags.example.com'), 'https://flags.example.com/api/v1/feature-health/abc');
  assert.throws(() => hookTarget('https://evil.example/steal', 'https://flags.example.com'), /feature-health/);
});

test('connect: a dropped connection is retried for reads and user lookups, never for a write', async (t) => {
  const { Client } = require('../connect/client');
  const calls = [];
  let failures = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(options.method);
    if (failures-- > 0) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_SOCKET' } });
    return new Response(JSON.stringify({ flags: [], traits: [] }), { status: 200 });
  });
  const client = new Client({ api: 'http://localhost:1', sdk: 'http://localhost:1', envKey: 'e', auth: 'Token x' });
  failures = 2;
  await client.evaluate('u', { a: 1 });
  assert.deepEqual(calls.splice(0), ['POST', 'POST', 'POST']);
  failures = 1;
  await client.admin('GET', '/x/');
  assert.deepEqual(calls.splice(0), ['GET', 'GET']);
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    failures = 1;
    await assert.rejects(client.admin(method, '/x/', {}), /cannot reach/);
    assert.deepEqual(calls.splice(0), [method], 'a write is sent once');
  }
});

test('connect: CSV text only becomes a number when nothing is lost', () => {
  const r = parseReport('id,status,error,a,b,c,d,e\nu1,failing,boom,4.10,4.0,4.25,1.00,12\nu2,healthy,,5,5.0,5.5,-3.0,0\n', 'csv');
  assert.deepEqual(r.affected[0].traits, { a: '4.10', b: 4, c: 4.25, d: '1.00', e: 12 });
  assert.deepEqual(r.healthy[0].traits, { a: 5, b: 5, c: 5.5, d: -3, e: 0 });
  assert.deepEqual([...r.floats].sort(), ['b', 'c', 'd']);
});

test('connect: printed commands quote any name that is not plainly safe', () => {
  const { shellArg } = require('../connect/core');
  assert.equal(shellArg('old-app-builds'), 'old-app-builds');
  assert.equal(shellArg('v1.2:beta_x'), 'v1.2:beta_x');
  assert.equal(shellArg('a b'), "'a b'");
  assert.equal(shellArg('x"; rm -rf ~ #'), `'x"; rm -rf ~ #'`);
  assert.equal(shellArg('$(id)'), "'$(id)'");
  assert.equal(shellArg("it's"), `'it'\\''s'`);
  assert.equal(shellArg(''), "''");
});

test('connect: an override whose creation response is lost is removed again; others are left alone', async () => {
  const { apply } = require('../connect/core');
  const run = async (failure) => {
    const deleted = []; let posted = false;
    const client = {
      config: { envKey: 'k' },
      all: async (path) => (path.startsWith('/features/feature-segments/') ? [{ id: 1, segment: 9, priority: 0 }, ...(posted ? [{ id: 2, segment: 5, priority: 1 }] : [])] : []),
      admin: async (method, path) => { if (method === 'POST') { posted = true; throw failure; } if (method === 'DELETE') deleted.push(path); return null; },
    };
    await assert.rejects(apply(client, { id: 3, name: 'staging', project: 1 }, { feature: 'f', featureId: 4, segment: 's', segmentId: 5 }), failure);
    return deleted;
  };
  assert.deepEqual(await run(new Error('cannot reach flags.example.com (ECONNRESET)')), ['/features/feature-segments/2/']);
  assert.deepEqual(await run(Object.assign(new Error('answered 502'), { status: 502 })), ['/features/feature-segments/2/']);
  assert.deepEqual(await run(Object.assign(new Error('answered 400'), { status: 400 })), [], 'a refusal means someone else made it');
});
