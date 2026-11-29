const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseReport, parseCsv, suggestRules } = require('../connect/report');
const { evaluateSegment } = require('../connect/segments');
const { configFrom } = require('../connect/client');
const { investigate, writeBlocker, apply, applyRecorded, rollback, inspectRollback, readBasis, diffBasis, investigatedBasis } = require('../connect/core');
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

// A small stateful Flagsmith: one flag, segment 5 (the failing user's) is proposed; `others` are overrides already there.
function fakeFlagsmith({ others = [] } = {}) {
  const db = {
    environment: { id: 3, name: 'staging', project: 1 },
    base: { id: 100, feature: 4, feature_segment: null, identity: null, enabled: true, feature_state_value: 'v2' },
    segments: [5, 8, 9].map((id) => ({ id, name: `s${id}`, rules: [{ id, type: 'ALL', conditions: [c('v', 'EQUAL', String(id))] }] })),
    overrides: others.map(([segmentId, priority]) => ({ id: segmentId * 10, segment: segmentId, priority })),
    states: others.map(([segmentId]) => ({ id: segmentId * 100, feature_segment: segmentId * 10, enabled: true, feature_state_value: 'v2' })),
    writes: [], fail: () => {}, next: 200, served: {},
  };
  const copy = (x) => structuredClone(x);
  const own = () => db.overrides.find((o) => o.segment === 5);
  const ownState = () => db.states.find((s) => own() && s.feature_segment === own().id);
  const client = {
    config: { envKey: 'k' },
    environment: async () => copy(db.environment),
    evaluate: async (id, traits) => {
      db.asked = traits;
      const off = id === 'bad' && ownState() && !ownState().enabled;
      return { flags: { f: db.served[id] || { enabled: !off && db.base.enabled, value: db.base.feature_state_value, reason: 'x' } }, traits };
    },
    all: async (url) => {
      if (url.startsWith('/features/feature-segments/')) return copy(db.overrides);
      if (url.startsWith('/features/featurestates/')) return copy(db.states);
      if (url.startsWith('/environments/k/featurestates/')) return copy([db.base]);
      if (url.endsWith('/segments/')) return copy(db.segments);
      throw new Error(`unexpected ${url}`);
    },
    admin: async (method, url, body) => {
      db.writes.push(`${method} ${url}`);
      db.fail(method, url);
      if (url === '/features/feature-segments/update-priorities/') { for (const p of body) db.overrides.find((o) => o.id === p.id).priority = p.priority; return null; }
      if (method === 'POST' && url === '/features/feature-segments/') {
        const made = { id: ++db.next, segment: body.segment, priority: Math.max(-1, ...db.overrides.map((o) => o.priority)) + 1 };
        db.overrides.push(made);
        return copy(made);
      }
      if (method === 'POST') db.states.push({ id: ++db.next, feature_segment: body.feature_segment, enabled: body.enabled, feature_state_value: body.feature_state_value.string_value });
      else if (method === 'PATCH') db.states.find((s) => url.endsWith(`/${s.id}/`)).enabled = body.enabled;
      else db.overrides = db.overrides.filter((o) => !url.endsWith(`/${o.id}/`));
      return null;
    },
  };
  const user = (id, failing) => ({ id, failing, traits: { v: failing ? 5 : 1, stored: 'yes' }, flags: { f: { enabled: true, value: 'v2', reason: 'DEFAULT' } } });
  const facts = { environment: copy(db.environment), identities: [user('bad', true), user('good', false)], segments: copy(db.segments), floats: new Set(), sent: new Map([['bad', { v: 5 }], ['good', { v: 1 }]]) };
  const proposal = { feature: 'f', featureId: 4, segment: 's5', segmentId: 5 };
  const priorities = () => db.overrides.map((o) => [o.segment, o.priority]).sort((a, b) => a[1] - b[1]);
  return { db, client, facts, proposal, own, ownState, priorities, run: (options) => apply(client, facts.environment, proposal, options) };
}
const tempRecord = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'triage-unit-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'record.json');
};
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

test('connect: anything that moved between the proposal and the approval stops the change, and nothing is written', async (t) => {
  const changes = [
    [/write rules.*change requests/, (db) => { db.environment.minimum_change_request_approvals = 1; }],
    [/environment default of "f".*now on with value "v3"/, (db) => { db.base.feature_state_value = 'v3'; }],
    [/environment default of "f" \(was on.*now off/, (db) => { db.base.enabled = false; }],
    [/rules of segment "s5"/, (db) => { db.segments[0].rules[0].conditions[0].value = '6'; }],
    [/segment "s5" no longer exists/, (db) => { db.segments.shift(); }],
    [/segment overrides of "f".*now: s8 on at priority 0, s9 on at priority 1/, (db) => { db.overrides.push({ id: 90, segment: 9, priority: 1 }); db.states.push({ id: 900, feature_segment: 90, enabled: true }); }],
    [/segment overrides of "f".*now: s8 off/, (db) => { db.states[0].enabled = false; }],
    [/segment overrides of "f".*priority 4/, (db) => { db.overrides[0].priority = 4; }],
    [/serves for "f" to good\./, (db) => { db.served.good = { enabled: false, value: 'v2' }; }],
  ];
  for (const [message, change] of changes) {
    const f = fakeFlagsmith({ others: [[8, 0]] });
    const { basis } = await readBasis(f.client, f.facts, f.proposal);
    assert.deepEqual(f.db.asked, { v: 1 }, 'users are looked up with what the report sent, not with their stored traits');
    assert.deepEqual(diffBasis(investigatedBasis(f.facts, f.proposal), basis, f.proposal, f.facts), []);
    change(f.db);
    const file = tempRecord(t);
    await assert.rejects(applyRecorded(f.client, f.facts.environment, f.proposal, file, { facts: f.facts, expect: basis }), (e) => message.test(e.message) && /nothing was written/.test(e.message));
    assert.deepEqual(f.db.writes, [], String(message));
    assert.equal(fs.existsSync(file), false);
  }
  const f = fakeFlagsmith({ others: [[8, 0]] });
  const { basis } = await readBasis(f.client, f.facts, f.proposal);
  f.db.segments[0].rules[0].id = 77; // the same rules under another id are not a change
  assert.equal((await f.run({ facts: f.facts, expect: basis })).status, 'applied');
});

test('connect: the undo record is on disk before the first write, and says how the write ended', async (t) => {
  let f = fakeFlagsmith({ others: [[8, 0]] });
  let file = tempRecord(t);
  let atFirstWrite;
  f.db.fail = () => { atFirstWrite = atFirstWrite || readJson(file); };
  const { record, saved } = await applyRecorded(f.client, f.facts.environment, f.proposal, file);
  assert.deepEqual(
    [atFirstWrite.status, atFirstWrite.environment.id, atFirstWrite.featureId, atFirstWrite.segmentId, atFirstWrite.created, atFirstWrite.priorPriorities],
    ['pending', 3, 4, 5, true, [{ id: 80, segment: 8, priority: 0 }]],
  );
  assert.equal(saved, true);
  assert.deepEqual(readJson(file), record);
  assert.deepEqual([record.status, record.featureSegmentId, record.featureStateId, record.appliedValue], ['applied', f.own().id, f.ownState().id, 'v2']);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['record.json']);

  // cleaned up after a failed write: "failed". Cleanup impossible: still "pending".
  const priorityCall = (url) => url.includes('update-priorities');
  for (const [broken, status] of [[(method, url) => priorityCall(url), 'failed'], [(method, url) => priorityCall(url) || method === 'DELETE', 'pending']]) {
    f = fakeFlagsmith({ others: [[8, 0]] });
    file = tempRecord(t);
    f.db.fail = (method, url) => { if (broken(method, url)) throw new Error('cannot reach'); };
    await assert.rejects(applyRecorded(f.client, f.facts.environment, f.proposal, file), /cannot reach/);
    assert.equal(readJson(file).status, status);
  }
  f.db.fail = () => {};
  assert.equal((await rollback(f.client, readJson(file))).undone, true, 'a pending record can be rolled back');
  assert.deepEqual(f.priorities(), [[8, 0]]);
  assert.match((await rollback(f.client, readJson(file))).notes[0], /already gone, or was never created/);

  // a refused change to an existing override leaves nothing behind
  f = fakeFlagsmith({ others: [[5, 0]] });
  file = tempRecord(t);
  f.db.fail = () => { throw Object.assign(new Error('answered 403'), { status: 403 }); };
  await assert.rejects(applyRecorded(f.client, f.facts.environment, f.proposal, file), /403/);
  assert.equal(readJson(file).status, 'failed');
  f.db.fail = () => {};
  f.db.writes.length = 0;
  assert.match((await rollback(f.client, readJson(file))).notes[0], /marked failed/);

  // pending, for an override that existed: untouched means nothing to do; off with the same value means undo
  const pending = { ...readJson(file), status: 'pending' };
  assert.match((await rollback(f.client, pending)).notes[0], /never made/);
  assert.deepEqual(f.db.writes, []);
  f.ownState().enabled = false;
  assert.equal((await rollback(f.client, pending)).undone, true);
  assert.equal(f.ownState().enabled, true);

  // pending, but what is there is not what this tool would have made
  f = fakeFlagsmith();
  let plan;
  await f.run({ onPlan: (p) => { plan = p; } });
  assert.equal((await inspectRollback(f.client, plan)).action, 'undo', 'a new override is recognised without its id');
  f.ownState().feature_state_value = 'theirs';
  f.db.writes.length = 0;
  await assert.rejects(rollback(f.client, plan), /not what this tool would have made.*"theirs"/);
  assert.deepEqual(f.db.writes, []);

  // no record on disk means no write; a final record that cannot be saved is printed
  f = fakeFlagsmith();
  await assert.rejects(applyRecorded(f.client, f.facts.environment, f.proposal, path.join(tempRecord(t), 'no', 'such.json')), /cannot save the undo record/);
  assert.deepEqual(f.db.writes, []);
  file = tempRecord(t);
  const printed = [];
  f.db.fail = () => fs.mkdirSync(`${file}.tmp`, { recursive: true }); // from now on a save cannot be written
  const unsaved = await applyRecorded(f.client, f.facts.environment, f.proposal, file, {}, (text) => printed.push(text));
  assert.equal(unsaved.saved, false);
  assert.equal(readJson(file).status, 'pending');
  assert.deepEqual(JSON.parse(printed[0].slice(printed[0].indexOf('{'))), unsaved.record);
});

test('connect: rollback does not undo over a later change unless forced', async () => {
  const later = [
    [/it is on, not off/, (f) => { f.ownState().enabled = true; }],
    [/value is "theirs"/, (f) => { f.ownState().feature_state_value = 'theirs'; }],
    [/it was replaced/, (f) => { const state = f.ownState(); f.own().id = 999; state.feature_segment = 999; }],
  ];
  for (const others of [[], [[5, 0]]]) {
    for (const [message, change] of later) {
      const f = fakeFlagsmith({ others });
      const record = await f.run();
      change(f);
      f.db.writes.length = 0;
      await assert.rejects(rollback(f.client, record), message);
      const shown = await inspectRollback(f.client, record);
      assert.equal(shown.action, 'conflict');
      assert.match(shown.overwrites, others.length ? /turn override \d+.* ON/ : /DELETE override \d+/);
      // forced, but it changed again between being shown and confirmed
      f.ownState().feature_state_value = 'again';
      await assert.rejects(rollback(f.client, record, { force: true, expect: shown }), /while you were confirming/);
      assert.deepEqual(f.db.writes, []);
      assert.equal((await rollback(f.client, record, { force: true })).undone, true);
      if (others.length) assert.equal(f.ownState().enabled, true);
      else assert.equal(f.own(), undefined);
    }
  }
  const f = fakeFlagsmith();
  const record = await f.run();
  f.db.overrides = [];
  f.db.writes.length = 0;
  for (const force of [false, true]) assert.equal((await rollback(f.client, record, { force })).undone, false);
  assert.deepEqual(f.db.writes, []);
});

test('connect: rollback restores the other priorities, but not over a newer arrangement', async () => {
  const applied = async () => {
    const f = fakeFlagsmith({ others: [[8, 0], [9, 1]] });
    const record = await f.run();
    assert.deepEqual(f.priorities(), [[5, 0], [8, 1], [9, 2]]);
    return { f, record };
  };
  let { f, record } = await applied();
  assert.deepEqual(await rollback(f.client, record), { undone: true, notes: [] });
  assert.deepEqual(f.priorities(), [[8, 0], [9, 1]]);

  ({ f, record } = await applied());
  f.db.overrides = f.db.overrides.filter((o) => o.segment !== 8);
  assert.deepEqual((await rollback(f.client, record)).notes, []);
  assert.deepEqual(f.priorities(), [[9, 1]], 'a deleted override is skipped');

  for (const [message, change, expected] of [
    [/added since/, (db) => db.overrides.push({ id: 70, segment: 7, priority: 3 }), [[8, 1], [9, 2], [7, 3]]],
    [/reordered since/, (db) => { db.overrides.find((o) => o.segment === 9).priority = 0.5; }, [[9, 0.5], [8, 1]]],
  ]) {
    ({ f, record } = await applied());
    change(f.db);
    f.db.writes.length = 0;
    const result = await rollback(f.client, record);
    assert.equal(result.undone, true);
    assert.match(result.notes[0], message);
    assert.ok(!f.db.writes.some((w) => w.includes('update-priorities')));
    assert.deepEqual(f.priorities(), expected);
  }
});
