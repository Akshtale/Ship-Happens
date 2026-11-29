// The tool for YOUR Flagsmith, tested as an outside user would meet it: a separate organisation and project with its
// own flags and segments, reached only through Flagsmith's public APIs. Needs the stack running. The organisation is
// created for the test and deleted afterwards.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { Client, configFrom } = require('../connect/client');
const core = require('../connect/core');
const { evaluateSegment } = require('../connect/segments');
const { parseReport } = require('../connect/report');

const FLAGSMITH = process.env.FLAGSMITH_PUBLIC_URL || 'http://localhost:8000';
const c = (property, operator, value) => ({ property, operator, value });
const all = (...conditions) => ({ type: 'ALL', conditions });
const segmentRules = (...inner) => [{ type: 'ALL', rules: inner, conditions: [] }];

let token, org, project, environment, client, env;
const admin = async (method, url, body) => {
  let res;
  for (let attempt = 0; ; attempt++) { // reads and deletes are repeated if Flagsmith resets the connection
    try { res = await fetch(`${FLAGSMITH}/api/v1${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Token ${token}` }) }, body: body && JSON.stringify(body) }); break; } catch (e) { if (method === 'POST' || attempt >= 3) throw e; }
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
};
const feature = (name, description, extra = {}) => admin('POST', `/projects/${project.id}/features/`, { name, description, default_enabled: true, ...extra });
const segment = (name, ...rules) => admin('POST', `/projects/${project.id}/segments/`, { name, project: project.id, rules: segmentRules(...rules) });

test.before(async () => {
  token = (await admin('POST', '/auth/login/', { email: process.env.ADMIN_EMAIL || 'captain@ship.happens', password: process.env.ADMIN_PASSWORD || 'Str0ng-Passw0rd!' })).key;
  org = await admin('POST', '/organisations/', { name: `Acme Test ${Date.now()}` });
  project = await admin('POST', '/projects/', { name: 'Acme Web', organisation: org.id });
  environment = await admin('POST', '/environments/', { name: 'staging', project: project.id });
  env = { FLAGSMITH_API_URL: FLAGSMITH, FLAGSMITH_ENVIRONMENT_KEY: environment.api_key, FLAGSMITH_API_TOKEN: token };
  client = new Client(configFrom(env));
});
test.after(async () => { if (org) await admin('DELETE', `/organisations/${org.id}/`); });

// One segment per behaviour. Each gets its own probe flag, off by default and on for that segment, so the flag's state
// for an identity IS Flagsmith's answer to "is this identity in the segment?".
const PARITY = {
  eq_text: [all(c('plan', 'EQUAL', 'pro'))],
  neq_text: [all(c('plan', 'NOT_EQUAL', 'pro'))],
  lt_decimal: [all(c('app', 'LESS_THAN', '4.2'))],
  lte_int: [all(c('seats', 'LESS_THAN_INCLUSIVE', '10'))],
  gt_int: [all(c('seats', 'GREATER_THAN', '10'))],
  gte_decimal: [all(c('app', 'GREATER_THAN_INCLUSIVE', '4.2'))],
  semver_lt: [all(c('version', 'LESS_THAN', '2.10.0:semver'))],
  contains: [all(c('email', 'CONTAINS', '@acme.'))],
  not_contains: [all(c('email', 'NOT_CONTAINS', '@acme.'))],
  regex: [all(c('email', 'REGEX', 'qa\\+.*'))],
  in_text: [all(c('country', 'IN', 'de,fr,es'))],
  in_int: [all(c('seats', 'IN', '1,5,25'))],
  modulo: [all(c('seats', 'MODULO', '5|0'))],
  is_set: [all(c('beta', 'IS_SET', ''))],
  is_not_set: [all(c('beta', 'IS_NOT_SET', ''))],
  boolean: [all(c('beta', 'EQUAL', 'true'))],
  any_rule: [{ type: 'ANY', conditions: [c('country', 'EQUAL', 'de'), c('plan', 'EQUAL', 'free')] }],
  none_rule: [{ type: 'NONE', conditions: [c('country', 'EQUAL', 'de'), c('plan', 'EQUAL', 'free')] }],
  nested_and: [{ type: 'ANY', conditions: [c('country', 'EQUAL', 'de'), c('country', 'EQUAL', 'fr')] }, all(c('plan', 'EQUAL', 'pro'))],
};
const PEOPLE = [
  { id: 'p1', traits: { plan: 'pro', app: 4.1, seats: 5, version: '2.9.3', email: 'qa+1@acme.io', country: 'de', beta: true } },
  { id: 'p2', traits: { plan: 'free', app: 4.25, seats: 10, version: '2.10.0', email: 'ann@other.com', country: 'us' } },
  { id: 'p3', traits: { plan: 'pro', app: 3.9, seats: 25, version: '3.0.0', email: 'bo@acme.de', country: 'fr', beta: false } },
  { id: 'p4', traits: { plan: 'team', app: 5.5, seats: 11, version: '1.0.0', email: 'cy@mail.com', country: 'es' } },
  { id: 'p5', traits: {} },
];

test('the segment matcher agrees with Flagsmith on every operator it claims to decide', async () => {
  const probes = {};
  for (const [name, rules] of Object.entries(PARITY)) {
    const created = await segment(name, ...rules);
    const probe = await feature(`probe_${name}`, 'parity probe', { default_enabled: false });
    const override = await admin('POST', '/features/feature-segments/', { feature: probe.id, segment: created.id, environment: environment.id });
    await admin('POST', `/environments/${environment.api_key}/featurestates/`, { feature: probe.id, environment: environment.id, feature_segment: override.id, enabled: true, feature_state_value: { type: 'unicode', string_value: '' } });
    probes[name] = probe.name;
  }
  const stored = await client.all(`/projects/${project.id}/segments/`);
  const floats = new Set(['app']);
  const wrong = [];
  let decided = 0, unsure = 0;
  for (const person of PEOPLE) {
    const seen = await client.evaluate(person.id, person.traits, floats);
    for (const [name, flagName] of Object.entries(probes)) {
      const mine = evaluateSegment(stored.find((s) => s.name === name), person.traits, floats);
      if (mine === null) { unsure++; continue; }
      decided++;
      if (mine !== seen.flags[flagName].enabled) wrong.push(`${name} for ${person.id}: matcher ${mine}, Flagsmith ${seen.flags[flagName].enabled}`);
    }
  }
  assert.deepEqual(wrong, []);
  assert.equal(unsure, 0, 'with decimal traits declared, every one of these is decidable');
  assert.equal(decided, PEOPLE.length * Object.keys(PARITY).length);
  for (const name of Object.keys(probes)) await admin('DELETE', `/projects/${project.id}/features/${(await client.all(`/projects/${project.id}/features/`)).find((f) => f.name === probes[name]).id}/`);
  for (const s of stored) await admin('DELETE', `/projects/${project.id}/segments/${s.id}/`);
});

const REPORT = `id,status,error,app_version,country
u-100,failing,"Payment failed: PaymentSheet is not available in this app build",3.9,de
u-101,failing,"Payment failed: PaymentSheet is not available in this app build",4.0,us
u-102,failing,"PaymentSheet is not available",4.1,fr
u-200,healthy,,4.2,de
u-201,healthy,,4.8,us
u-202,healthy,,5.1,fr
`;

test('an outside project: propose is read-only, apply targets one segment, verify passes, rollback restores', async () => {
  const flag = await feature('new_checkout', 'New payment screen. Needs the PaymentSheet component from app build 4.2.', { initial_value: 'v2' });
  await feature('search_suggestions', 'Type-ahead suggestions in the search box.');
  await segment('old-app-builds', all(c('app_version', 'LESS_THAN', '4.2')));
  await segment('germany', all(c('country', 'EQUAL', 'de')));

  const report = parseReport(REPORT, 'csv');
  const overrides = () => client.all(`/features/feature-segments/?environment=${environment.id}&feature=${flag.id}`);
  const facts = await core.gather(client, report);
  const result = await core.investigate(facts, {});
  assert.deepEqual([result.proposal.feature, result.proposal.segment], ['new_checkout', 'old-app-builds']);
  assert.equal((await overrides()).length, 0, 'investigating writes nothing');
  for (const person of [...report.affected, ...report.healthy]) assert.equal(await client.identityExists(person.id), false, `${person.id} must not be stored`);

  const record = await core.apply(client, facts.environment, result.proposal);
  assert.equal(record.created, true);
  assert.deepEqual(await core.verify(client, facts, 'new_checkout'), { ok: true, stillOn: [], changed: [] });
  await assert.rejects(core.apply(client, facts.environment, result.proposal), /already turns the flag off/);
  await core.rollback(client, record);
  assert.equal((await overrides()).length, 0);
  const after = await core.verify(client, facts, 'new_checkout');
  assert.equal(after.stillOn.length, 3, 'after rollback the failing users get the flag again');
  await assert.rejects(core.rollback(client, { ...record, environment: { id: -1 } }), /another environment/);
});

test('existing overrides: ours takes priority over another matching segment, and rollback restores the old state', async () => {
  const flag = (await client.all(`/projects/${project.id}/features/`)).find((f) => f.name === 'new_checkout');
  const ids = Object.fromEntries((await client.all(`/projects/${project.id}/segments/`)).map((s) => [s.name, s.id]));
  const report = parseReport(REPORT, 'csv');
  const override = async (segmentName, enabled) => {
    const made = await admin('POST', '/features/feature-segments/', { feature: flag.id, segment: ids[segmentName], environment: environment.id });
    await admin('POST', `/environments/${environment.api_key}/featurestates/`, { feature: flag.id, environment: environment.id, feature_segment: made.id, enabled, feature_state_value: { type: 'unicode', string_value: 'v2' } });
    return made.id;
  };
  // another team's override keeps the flag ON in Germany, and u-100 is a German user on an old build
  const germany = await override('germany', true);
  let facts = await core.gather(client, report);
  let result = await core.investigate(facts, {});
  let record = await core.apply(client, facts.environment, result.proposal);
  assert.deepEqual(await core.verify(client, facts, 'new_checkout'), { ok: true, stillOn: [], changed: [] }, 'the new override must outrank the German one');
  await core.rollback(client, record);
  await admin('DELETE', `/features/feature-segments/${germany}/`);

  // an override for the proposed segment already exists and is on: change it, then put it back as it was
  const own = await override('old-app-builds', true);
  facts = await core.gather(client, report);
  result = await core.investigate(facts, {});
  record = await core.apply(client, facts.environment, result.proposal);
  assert.equal(record.created, false);
  assert.equal((await core.verify(client, facts, 'new_checkout')).ok, true);
  await core.rollback(client, record);
  assert.equal((await core.verify(client, facts, 'new_checkout')).stillOn.length, 3);
  await admin('DELETE', `/features/feature-segments/${own}/`);
});

test('what Flagsmith knows: change times, and Feature Health read as evidence and written after a fix', async () => {
  const features = await client.all(`/projects/${project.id}/features/`);
  const flag = features.find((f) => f.name === 'new_checkout');
  const provider = await admin('POST', `/projects/${project.id}/feature-health/providers/`, { name: 'Webhook' });
  const hook = require('../server/feature-health').hookTarget(provider.webhook_url, FLAGSMITH);
  const report = parseReport(REPORT, 'csv');
  const investigate = async () => core.investigate(await core.gather(client, report), {});

  let result = await investigate();
  assert.ok(result.timeline.find((t) => t.feature === 'new_checkout').changedAt, 'the last change time comes from Flagsmith');
  assert.deepEqual(result.supports, []);

  // monitoring marks the proposed flag unhealthy: that supports the proposal
  const { sendHealth } = require('../server/feature-health');
  await sendHealth(hook, { environment: 'staging', feature: 'new_checkout', healthy: false, title: 'Error rate', text: 'payment failures up' });
  result = await investigate();
  assert.match(result.supports[0], /already marks new_checkout unhealthy \(Error rate: payment failures up\)/);
  await sendHealth(hook, { environment: 'staging', feature: 'new_checkout', healthy: true, title: 'ok', text: '' });
  // ... and a different unhealthy flag casts doubt on it
  await sendHealth(hook, { environment: 'staging', feature: 'search_suggestions', healthy: false, title: 'Latency', text: 'slow' });
  result = await investigate();
  assert.ok(result.warnings.some((w) => /marks search_suggestions .* unhealthy, which is not the proposed flag/.test(w)), result.warnings.join(' | '));
  await sendHealth(hook, { environment: 'staging', feature: 'search_suggestions', healthy: true, title: 'ok', text: '' });

  // the command line marks the flag after a verified change, and never prints the webhook
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'triage-health-'));
  const file = path.join(dir, 'incident.csv');
  fs.writeFileSync(file, REPORT);
  try {
    const extra = { TRIAGE_ALLOW_PIPED_APPROVAL: '1', FLAGSMITH_HEALTH_WEBHOOK_URL: provider.webhook_url };
    const applied = await cli(['run', file, '--apply', '--records', dir], { input: 'staging\n', extra });
    assert.equal(applied.code, 0, applied.out);
    assert.match(applied.out, /Marked new_checkout unhealthy in Flagsmith/);
    assert.ok(!applied.out.includes(new URL(provider.webhook_url).pathname), 'the webhook URL is a secret');
    const events = await client.admin('GET', `/projects/${project.id}/feature-health/events/`);
    assert.ok(require('../server/feature-health').currentHealth(events.results || events, environment.id).has(flag.id));
    const cleared = await cli(['health', 'new_checkout', 'healthy'], { input: 'staging\n', extra });
    assert.equal(cleared.code, 0, cleared.out);
    const saved = path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.json')));
    await cli(['rollback', saved], { input: 'staging\n', extra });

    const elsewhere = await cli(['run', file, '--apply'], { input: 'staging\n', extra: { ...extra, FLAGSMITH_HEALTH_WEBHOOK_URL: 'https://attacker.example/collect' } });
    assert.equal(elsewhere.code, 1);
    assert.match(elsewhere.out, /should point to \/api\/v1\/feature-health/);
    assert.equal((await client.all(`/features/feature-segments/?environment=${environment.id}&feature=${flag.id}`)).length, 0, 'a bad webhook setting stops before any change');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('no matching segment: nothing is proposed and a rule is suggested instead', async () => {
  const report = parseReport(REPORT.replace(/,4\.1,fr/, ',4.1,jp').replace(/,3\.9,de/, ',3.9,jp').replace(/,4\.0,us/, ',4.0,jp'), 'csv');
  await admin('DELETE', `/projects/${project.id}/segments/${(await client.all(`/projects/${project.id}/segments/`)).find((s) => s.name === 'old-app-builds').id}/`);
  const result = await core.investigate(await core.gather(client, report), {});
  assert.equal(result.proposal, null);
  assert.ok(result.suggestions.includes('app_version LESS_THAN 4.2'), result.suggestions.join('; '));
  assert.ok(result.suggestions.includes('country EQUAL jp'));
});

const cli = (args, { input = '', extra = {} } = {}) => new Promise((resolve) => {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'connect', 'triage.js'), ...args], { env: { ...process.env, AGENT_BASE_URL: '', AGENT_MODEL: '', ...env, ...extra }, cwd: os.tmpdir() });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('close', (code) => resolve({ code, out }));
  child.stdin.end(input);
});

test('command line: check, JSON output, and no write without a confirmed approval', async () => {
  await segment('old-app-builds', all(c('app_version', 'LESS_THAN', '4.2')));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'triage-'));
  const file = path.join(dir, 'incident.csv');
  fs.writeFileSync(file, REPORT);
  const flag = (await client.all(`/projects/${project.id}/features/`)).find((f) => f.name === 'new_checkout');
  const overrides = () => client.all(`/features/feature-segments/?environment=${environment.id}&feature=${flag.id}`);
  try {
    const checked = await cli(['check']);
    assert.equal(checked.code, 0, checked.out);
    assert.match(checked.out, /Connected to environment "staging"/);
    const json = await cli(['run', file, '--json']);
    assert.equal(json.code, 0, json.out);
    assert.equal(JSON.parse(json.out).proposal.segment, 'old-app-builds');
    assert.ok(!json.out.includes(token), 'the token is never printed');

    const piped = await cli(['run', file, '--apply'], { input: 'staging\n' });
    assert.match(piped.out, /needs an interactive terminal/);
    const wrong = await cli(['run', file, '--apply'], { input: 'yes\n', extra: { TRIAGE_ALLOW_PIPED_APPROVAL: '1' } });
    assert.match(wrong.out, /Not confirmed/);
    assert.equal((await overrides()).length, 0, 'nothing is written without the environment name');

    const applied = await cli(['run', file, '--apply', '--records', dir], { input: 'staging\n', extra: { TRIAGE_ALLOW_PIPED_APPROVAL: '1' } });
    assert.equal(applied.code, 0, applied.out);
    assert.equal((await overrides()).length, 1);
    const saved = path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.json')));
    assert.ok(!fs.readFileSync(saved, 'utf8').includes(token), 'the undo record holds no credential');
    const undone = await cli(['rollback', saved], { input: 'staging\n', extra: { TRIAGE_ALLOW_PIPED_APPROVAL: '1' } });
    assert.equal(undone.code, 0, undone.out);
    assert.equal((await overrides()).length, 0);

    const bad = await cli(['check'], { extra: { FLAGSMITH_API_TOKEN: 'nope' } });
    assert.equal(bad.code, 1);
    assert.match(bad.out, /Check the key/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
