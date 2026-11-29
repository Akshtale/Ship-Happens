// End-to-end proof that the simulation is driven by REAL Flagsmith state.
// Requires the stack to be running:  docker compose up -d   (bridge on :3000)
const test = require('node:test');
const assert = require('node:assert');
const FLAGSMITH = process.env.FLAGSMITH_PUBLIC_URL || 'http://localhost:8000';
const BASE = process.env.BRIDGE_URL || 'http://localhost:3000';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (method, path, body) => {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(BASE + '/api' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 429 && attempt < 12) { await sleep(1500); continue; } // polite client: back off on the rate limiter
    return { status: r.status, body: await r.json() };
  }
};
// the only way to change Flagsmith: the server issues a proposal, then that proposal is approved
const act = async (id, a) => {
  const p = await api('POST', `/missions/${id}/proposals`, a);
  if (p.status !== 200) return p;
  return api('POST', `/missions/${id}/actions`, { proposalId: p.body.proposalId, approver: 'test' });
};

for (const id of ['oxygen-crisis', 'checkout-meltdown']) {
  const m = { 'oxygen-crisis': { feature: 'oxygen_filter_v2', seg: 'legacy-suits', affected: 5 }, 'checkout-meltdown': { feature: 'checkout_v3', seg: 'old-app', affected: 3 } }[id];

  test(`${id}: broken release starts with affected crew, decided by Flagsmith`, async () => {
    await api('POST', `/missions/${id}/reset`);
    const s = (await api('POST', `/missions/${id}/start`, {})).body;
    assert.equal(s.status, 'running');
    assert.equal(s.affected, m.affected);
    for (const c of s.crew.filter((c) => c.failing)) assert.match(c.flags[m.feature].reason, /STATIC/); // enabled globally
  });

  test(`${id}: changes require a server-issued approval`, async () => {
    const r = await api('POST', `/missions/${id}/actions`, { type: 'set_flag', feature: m.feature, enabled: false, approved: true });
    assert.equal(r.status, 403, 'a client-asserted "approved" is worthless');
    assert.equal((await api('POST', `/missions/${id}/actions`, { proposalId: 'f'.repeat(32) })).status, 403, 'forged proposal id');
    assert.equal((await api('GET', `/missions/${id}/state`)).body.affected, m.affected, 'nothing changed');
  });

  test(`${id}: surgical segment override => S grade, verified through Flagsmith`, async () => {
    const r = await act(id, { type: 'segment_override', feature: m.feature, segment: m.seg, enabled: false });
    assert.equal(r.status, 200);
    assert.equal(r.body.affectedAfter, 0);
    const s = r.body.state;
    assert.equal(s.status, 'resolved');
    assert.equal(s.result.grade, 'S');
    const saved = s.crew.filter((c) => c.flags[m.feature].reason.startsWith('TARGETING_MATCH'));
    assert.equal(saved.length, m.affected, 'rescued crew were evaluated via the segment override');
    assert.ok(s.crew.some((c) => !c.failing && c.flags[m.feature].enabled), 'upgrade preserved for others');
  });

  test(`${id}: global rollback also saves crew but only earns a B`, async () => {
    await api('POST', `/missions/${id}/start`, {});
    const r = await act(id, { type: 'set_flag', feature: m.feature, enabled: false });
    assert.equal(r.body.state.status, 'resolved');
    assert.equal(r.body.state.result.grade, 'B');
  });

  test(`${id}: reset restores the broken release`, async () => {
    const s = (await api('POST', `/missions/${id}/reset`)).body;
    await api('POST', `/missions/${id}/start`, {});
    assert.equal((await api('GET', `/missions/${id}/state`)).body.affected, m.affected);
  });
}

test('chaos director: proposes, needs approval, self-verifies solvability', async () => {
  const p = (await api('POST', '/director/propose', { seed: 4242 })).body;
  assert.ok(p.requiresApproval && p.planId);
  const before = (await api('GET', '/missions')).body.length;
  assert.equal((await api('GET', '/missions')).body.length, before, 'proposal alone creates nothing');
  const a = (await api('POST', '/director/approve', { planId: p.planId })).body;
  assert.equal(a.verified, true);
  assert.ok(a.selfCheck.startedBroken > 0);
  assert.equal(a.selfCheck.afterFix, 0);
  assert.equal(a.selfCheck.grade, 'S');
  // the generated mission is playable and still broken after the self-check reset
  const s = (await api('POST', `/missions/${a.missionId}/start`, {})).body;
  assert.equal(s.affected, a.selfCheck.startedBroken);
});

test('postmortem is generated from the real audit log', async () => {
  await api('POST', '/missions/oxygen-crisis/reset');
  await api('POST', '/missions/oxygen-crisis/start', {});
  await act('oxygen-crisis', { type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits', enabled: false });
  const md = await (await fetch(BASE + '/api/missions/oxygen-crisis/postmortem')).text();
  assert.match(md, /approved by test: override oxygen_filter_v2 = OFF for segment "legacy-suits" \(affected 5 → 0\)/);
  assert.match(md, /verified via Flagsmith evaluation: 0 affected/);
});

/* ---------------- hardening, hints, preview, experiment ---------------- */
const raw = (method, path, opts = {}) => fetch(BASE + path, { method, ...opts });

test('security headers and strict CSP are served', async () => {
  const r = await raw('GET', '/');
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
});

test('cross-origin writes, non-JSON bodies and path traversal are refused', async () => {
  const json = { 'Content-Type': 'application/json' };
  assert.equal((await raw('POST', '/api/missions/oxygen-crisis/reset', { headers: { ...json, Origin: 'http://evil.example' }, body: '{}' })).status, 403);
  assert.equal((await raw('POST', '/api/missions/oxygen-crisis/reset', { body: '{}' })).status, 415);
  assert.equal((await raw('POST', '/api/missions/oxygen-crisis/reset', { headers: json, body: 'x'.repeat(20000) })).status, 413);
  assert.equal((await raw('GET', '/api/missions/..%2f..%2fetc/state')).status, 404);
  assert.equal((await raw('GET', '/%2e%2e/server/index.js')).status, 404);
});

test('actions are validated against the mission (no arbitrary feature/segment reaches Flagsmith)', async () => {
  await api('POST', '/missions/oxygen-crisis/reset');
  await api('POST', '/missions/oxygen-crisis/start', {});
  assert.equal((await act('oxygen-crisis', { type: 'set_flag', feature: 'x; DROP TABLE', enabled: false })).status, 400);
  assert.equal((await act('oxygen-crisis', { type: 'set_flag', feature: 'oxygen_filter_v2', enabled: 'yes' })).status, 400);
  assert.equal((await act('oxygen-crisis', { type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'nope', enabled: false })).status, 400);
  assert.equal((await act('oxygen-crisis', { type: 'launch_missiles', feature: 'oxygen_filter_v2' })).status, 400);
  assert.equal((await api('GET', '/missions/oxygen-crisis/state')).body.affected, 5, 'nothing was changed');
});

test('crew only see the mission\'s own flags (shared project does not leak other missions or the experiment flag)', async () => {
  const s = (await api('GET', '/missions/oxygen-crisis/state')).body;
  const names = Object.keys(s.crew[0].flags).sort();
  assert.deepEqual(names, ['comms_mesh_v2', 'nav_holo_overlay', 'oxygen_filter_v2', 'reactor_autotune']);
  assert.equal(s.crew.filter((c) => c.protected).length, 0, 'nobody is protected before the fix');
});

test('a proposal carries a blast-radius estimate and changes nothing', async () => {
  const seg = (await api('POST', '/missions/oxygen-crisis/proposals', { type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits', enabled: false })).body.preview;
  assert.equal(seg.estimate, true);
  assert.equal(seg.rescues, 5);
  assert.equal(seg.collateral, 0);
  const all = (await api('POST', '/missions/oxygen-crisis/proposals', { type: 'set_flag', feature: 'oxygen_filter_v2', enabled: false })).body.preview;
  assert.equal(all.count, 12);
  assert.equal(all.collateral, 7);
  assert.equal((await api('GET', '/missions/oxygen-crisis/state')).body.affected, 5);
});

test('preview is computed from the proposed change, not just segment membership', async () => {
  const pv = async (b) => (await api('POST', '/missions/oxygen-crisis/proposals', b)).body.preview;
  const unrelated = await pv({ type: 'segment_override', feature: 'reactor_autotune', segment: 'legacy-suits', enabled: false });
  assert.equal(unrelated.rescues, 0, 'an unrelated flag rescues nobody');
  const harmful = await pv({ type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits', enabled: true });
  assert.equal(harmful.rescues, 0, 'enabling the harmful flag rescues nobody');
  const rollback = await pv({ type: 'set_flag', feature: 'oxygen_filter_v2', enabled: false });
  assert.equal(rollback.rescues, 5);
  assert.equal(rollback.collateral, 7);
});

test('a malformed request URL returns 400 and the server stays up', async () => {
  const net = require('node:net');
  const u = new URL(BASE);
  const raw = await new Promise((resolve) => {
    const s = net.connect(Number(u.port), u.hostname, () => s.write(`GET //[ HTTP/1.1\r\nHost: ${u.host}\r\nConnection: close\r\n\r\n`));
    let d = ''; s.on('data', (x) => { d += x; }); s.on('close', () => resolve(d)); s.on('error', () => resolve(d));
  });
  assert.ok(/^HTTP\/1\.1 400/.test(raw) || raw === '', 'rejected, not crashed');
  assert.equal((await api('GET', '/health')).status, 200);
});

test('hints cost points and are capped', async () => {
  await api('POST', '/missions/oxygen-crisis/reset');
  await api('POST', '/missions/oxygen-crisis/start', {});
  const h1 = (await api('POST', '/missions/oxygen-crisis/hint', {})).body;
  assert.equal(h1.used, 1);
  assert.ok(h1.hint);
  for (let i = 0; i < 5; i++) await api('POST', '/missions/oxygen-crisis/hint', {});
  assert.equal((await api('GET', '/missions/oxygen-crisis/state')).body.hints.used, 3, 'capped at the number of hints');
  const r = await act('oxygen-crisis', { type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits', enabled: false });
  assert.equal(r.body.state.result.hints, 3);
  assert.ok(r.body.state.result.score <= 1000 - 3 * 40);
});

test('experiment: Flagsmith assigns a stable variant and records exposure + conversion', async () => {
  const player = 'test-' + Date.now().toString(36);
  const a = (await api('POST', '/experiment/assign', { player, simulated: true })).body;
  assert.equal(a.experiment, true);
  assert.ok(['control', 'coach'].includes(a.variant));
  assert.equal((await api('POST', '/experiment/assign', { player, simulated: true })).body.variant, a.variant, 'sticky assignment');
  assert.equal((await api('POST', '/experiment/event', { player, event: 'diagnosed' })).body.accepted, true);
  assert.equal((await api('POST', '/experiment/event', { player, event: 'diagnosed' })).body.accepted, false, 'deduplicated');
  const ne = (await api('POST', '/experiment/event', { player: 'never-exposed', event: 'diagnosed' })).body;
  assert.equal(ne.accepted, false, 'no conversion without exposure');
  assert.equal(ne.reason, 'not-exposed', 'the caller is told why, so it can re-assign (e.g. after a bridge restart)');
  assert.equal((await api('POST', '/experiment/event', { player, event: 'DROP' })).body.accepted, false, 'unknown events refused');
  const rep = (await api('GET', '/experiment')).body;
  assert.equal(rep.ready, true);
  assert.equal(rep.experiment.status, 'running');
  assert.equal(rep.experiment.feature.name, 'briefing_style');
});

test('experiment variant has a stable key (otherwise Flagsmith\'s UI cannot match exposures to it)', async () => {
  const rep = (await api('GET', '/experiment')).body;
  const opts = rep.experiment.feature.multivariate_options;
  assert.equal(opts.length, 1);
  assert.equal(opts[0].key, 'coach');
  // results only exist once enough traffic has been recorded (run scripts/simulate-players.js)
  const payload = rep.results && rep.results.results && rep.results.results.payload;
  if (payload) {
    const variants = payload.metrics[0].variants;
    assert.ok(variants.coach && variants.control, 'Flagsmith computed results for both variants by key');
  }
});


/* ---------------- release-blocker regression tests (security review findings) ---------------- */
const http = require('node:http');
const rawReq = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const u = new URL(BASE);
  const req = http.request({ host: u.hostname, port: u.port, path, method, headers }, (res) => {
    let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => resolve({ status: res.statusCode, body: d }));
  });
  req.on('error', reject); if (body) req.write(body); req.end();
});
const J = { 'Content-Type': 'application/json' };

test('DNS rebinding: requests whose Host is not loopback are refused (API and static)', async () => {
  for (const host of ['evil.example', 'evil.example:3000', 'localhost.evil.example', '10.0.0.5:3000']) {
    for (const path of ['/api/health', '/api/missions', '/api/missions/oxygen-crisis/state', '/']) {
      assert.equal((await rawReq(path, { headers: { Host: host } })).status, 403, `${host} ${path}`);
    }
    assert.equal((await rawReq('/api/missions/oxygen-crisis/reset', { method: 'POST', headers: { ...J, Host: host, Origin: 'http://' + host }, body: '{}' })).status, 403, `${host} write with matching Origin`);
  }
  assert.equal((await rawReq('/api/health', { headers: { Host: 'localhost:3000' } })).status, 200);
  assert.equal((await rawReq('/api/health', { headers: { Host: '127.0.0.1:3000' } })).status, 200);
});

test('cross-site browser writes are refused via fetch metadata', async () => {
  for (const site of ['cross-site', 'same-site']) {
    assert.equal((await rawReq('/api/missions/oxygen-crisis/reset', { method: 'POST', headers: { ...J, 'Sec-Fetch-Site': site }, body: '{}' })).status, 403, site);
  }
});

test('no HTTP endpoint hands out a Flagsmith master key, and the old route is gone', async () => {
  assert.equal((await rawReq('/api/missions/oxygen-crisis/cli-env')).status, 404);
  const everything = [];
  for (const p of ['/api/missions', '/api/missions/oxygen-crisis/state', '/api/missions/oxygen-crisis/console', '/api/missions/oxygen-crisis/environment', '/api/experiment', '/api/health']) {
    everything.push((await rawReq(p)).body);
  }
  const blob = everything.join('\n');
  assert.doesNotMatch(blob, /pbkdf2_sha256|master.?api|FLAGSMITH_API_KEY|"key"\s*:\s*"[A-Za-z0-9]{8}\.[A-Za-z0-9]{32}"/i);
  const env = JSON.parse((await rawReq('/api/missions/oxygen-crisis/environment')).body);
  assert.deepEqual(Object.keys(env).sort(), ['clientKey', 'name', 'project']);
});

test('approvals are single-use: a replayed proposal is rejected', async () => {
  await api('POST', '/missions/oxygen-crisis/reset'); await api('POST', '/missions/oxygen-crisis/start', {});
  const p = (await api('POST', '/missions/oxygen-crisis/proposals', { type: 'set_flag', feature: 'reactor_autotune', enabled: false })).body;
  assert.equal((await api('POST', '/missions/oxygen-crisis/actions', { proposalId: p.proposalId })).status, 200);
  assert.equal((await api('POST', '/missions/oxygen-crisis/actions', { proposalId: p.proposalId })).status, 403, 'replay');
});

test('the applied action is the one the server stored, not one re-sent at approval time', async () => {
  await api('POST', '/missions/oxygen-crisis/reset'); await api('POST', '/missions/oxygen-crisis/start', {});
  const p = (await api('POST', '/missions/oxygen-crisis/proposals', { type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits', enabled: false })).body;
  // an attacker/buggy client tries to swap in a much more destructive action
  const r = await api('POST', '/missions/oxygen-crisis/actions', { proposalId: p.proposalId, type: 'set_flag', feature: 'oxygen_filter_v2', enabled: false, approved: true });
  assert.equal(r.status, 200);
  assert.match(r.body.description, /override oxygen_filter_v2 = OFF for segment "legacy-suits"/, 'proposal action applied');
  assert.equal(r.body.state.result.grade, 'S', 'a global rollback would have scored B');
});

test('an approval cannot be reused after the mission is reset or in another mission', async () => {
  await api('POST', '/missions/oxygen-crisis/reset'); await api('POST', '/missions/oxygen-crisis/start', {});
  const p = (await api('POST', '/missions/oxygen-crisis/proposals', { type: 'set_flag', feature: 'oxygen_filter_v2', enabled: false })).body;
  await api('POST', '/missions/checkout-meltdown/reset'); await api('POST', '/missions/checkout-meltdown/start', {});
  assert.equal((await api('POST', '/missions/checkout-meltdown/actions', { proposalId: p.proposalId })).status, 403, 'other mission');
  const q = (await api('POST', '/missions/oxygen-crisis/proposals', { type: 'set_flag', feature: 'oxygen_filter_v2', enabled: false })).body;
  await api('POST', '/missions/oxygen-crisis/reset'); await api('POST', '/missions/oxygen-crisis/start', {});
  assert.equal((await api('POST', '/missions/oxygen-crisis/actions', { proposalId: q.proposalId })).status, 403, 'stale run');
  assert.equal((await api('GET', '/missions/oxygen-crisis/state')).body.affected, 5, 'nothing was applied');
});

test('proposals are refused when the mission is not running', async () => {
  await api('POST', '/missions/oxygen-crisis/reset');
  assert.equal((await api('POST', '/missions/oxygen-crisis/proposals', { type: 'set_flag', feature: 'oxygen_filter_v2', enabled: false })).status, 409);
});

test('removing an override that does not exist is refused and is not logged or scored as a change', async () => {
  await api('POST', '/missions/oxygen-crisis/reset'); await api('POST', '/missions/oxygen-crisis/start', {});
  const r = await act('oxygen-crisis', { type: 'remove_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits' });
  assert.equal(r.status, 409);
  const s = (await api('GET', '/missions/oxygen-crisis/state')).body;
  assert.equal(s.log.filter((l) => l.kind === 'change').length, 0, 'no phantom change in the audit log');
  assert.equal(s.affected, 5);
});

test('grading penalises damage to unrelated flags, not just the mission benefit', async () => {
  await api('POST', '/missions/oxygen-crisis/reset'); await api('POST', '/missions/oxygen-crisis/start', {});
  const act = async (b) => { const p = (await api('POST', '/missions/oxygen-crisis/proposals', b)).body; return api('POST', '/missions/oxygen-crisis/actions', { proposalId: p.proposalId }); };
  assert.equal((await act({ type: 'set_flag', feature: 'reactor_autotune', enabled: false })).status, 200); // unrelated, needlessly destructive
  const r = await act({ type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits', enabled: false });
  assert.equal(r.body.state.status, 'resolved');
  assert.equal(r.body.state.result.collateral, 0, 'the oxygen upgrade itself is preserved');
  assert.ok(r.body.state.result.unrelated > 0);
  assert.equal(r.body.state.result.grade, 'B', 'S requires leaving unrelated flags alone');
  await api('POST', '/missions/oxygen-crisis/reset');
});

test('the checkout mission declares a commerce scene; reset restores the surgical-fix path afterwards', async () => {
  await api('POST', '/missions/checkout-meltdown/reset');
  const s = (await api('POST', '/missions/checkout-meltdown/start', {})).body;
  assert.equal(s.mission.scene, 'commerce');
  assert.equal((await api('POST', '/missions/oxygen-crisis/start', {})).body.mission.scene, 'space');
});

test('flight recorder: initial and final evaluations, the audited change and the verified result', async () => {
  await api('POST', '/missions/oxygen-crisis/reset'); await api('POST', '/missions/oxygen-crisis/start', {});
  const p = (await api('POST', '/missions/oxygen-crisis/proposals', { type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits', enabled: false })).body;
  await api('POST', '/missions/oxygen-crisis/actions', { proposalId: p.proposalId });
  const rec = (await api('GET', '/missions/oxygen-crisis/recorder')).body;
  assert.equal(rec.schema, 'ship-happens/flight-recorder@1');
  assert.equal(rec.initialEvaluations.filter((c) => c.failing).length, 5);
  assert.equal(rec.finalEvaluations.filter((c) => c.failing).length, 0);
  assert.equal(rec.changes.length, 1);
  assert.equal(rec.result.grade, 'S');
  assert.doesNotMatch(JSON.stringify(rec), /api_key|envKey|token/i, 'no credentials in the record');
  await api('POST', '/missions/oxygen-crisis/reset');
});

// Every alternative root cause must be real: it starts broken in live Flagsmith, and only its own targeted fix is graded S.
for (const missionId of ['oxygen-crisis', 'checkout-meltdown']) {
  test(`${missionId}: every root cause starts broken and its targeted segment override earns S`, async () => {
    const file = require(`../missions/${missionId}.json`);
    for (const variant of [{ id: 'base', solution: file.solution }, ...file.variants]) {
      const started = (await api('POST', `/missions/${missionId}/start`, { variant: variant.id })).body;
      assert.ok(started.affected > 0, `${variant.id} starts broken`);
      const p = (await api('POST', `/missions/${missionId}/proposals`, { type: 'segment_override', ...variant.solution })).body;
      assert.equal(p.preview.collateral, 0, `${variant.id}: the targeted fix has no estimated collateral`);
      const done = (await api('POST', `/missions/${missionId}/actions`, { proposalId: p.proposalId })).body.state;
      assert.equal(done.status, 'resolved', `${variant.id} resolves`);
      assert.equal(done.result.grade, 'S', `${variant.id} is graded S`);
      const change = done.log.find((l) => l.kind === 'change');
      assert.ok(change.calls.some((c) => c.startsWith('POST /api/v1/features/feature-segments/')), 'the recorded Flagsmith calls are the real ones');
    }
    await api('POST', `/missions/${missionId}/reset`, {});
  });
}

test('replaying with "random" changes the root cause and the running state never names it', async () => {
  const seen = [];
  for (let i = 0; i < 3; i++) {
    const s = (await api('POST', '/missions/checkout-meltdown/start', { variant: 'random' })).body;
    assert.equal(s.takeaway, null);
    assert.equal(s.result, null);
    assert.ok(!('variant' in s) && !('variant' in s.mission) && !JSON.stringify(s).includes('"solution"'), 'neither the variant id nor the solution is sent while running');
    seen.push(s.crew.filter((c) => c.failing).map((c) => c.id).join());
  }
  assert.ok(seen[0] !== seen[1] && seen[1] !== seen[2], `affected groups changed between runs: ${seen.join(' | ')}`);
  assert.equal((await api('POST', '/missions/checkout-meltdown/start', { variant: 'made-up' })).status, 400);
  await api('POST', '/missions/checkout-meltdown/reset', {});
});

// The agent sees only observable facts. On every root cause it must find the targeted fix, change nothing by itself,
// and have its proposal verified by live Flagsmith once a human approves it.
for (const missionId of ['oxygen-crisis', 'checkout-meltdown']) {
  test(`${missionId}: the incident agent diagnoses every root cause and its approved proposal earns S`, async () => {
    const file = require(`../missions/${missionId}.json`);
    for (const variant of [{ id: 'base', solution: file.solution }, ...file.variants]) {
      const before = (await api('POST', `/missions/${missionId}/start`, { variant: variant.id })).body;
      const plan = (await api('POST', `/missions/${missionId}/agent`, { mode: 'rules' })).body; // deterministic; the model is measured by scripts/eval-agent.js
      assert.deepEqual(plan.proposal, { type: 'segment_override', ...variant.solution }, `${variant.id}: ${plan.reason}`);
      const untouched = (await api('GET', `/missions/${missionId}/state`)).body;
      assert.equal(untouched.affected, before.affected, 'investigating changes nothing');
      assert.ok(!untouched.log.some((l) => l.kind === 'change'));
      const done = (await act(missionId, plan.proposal)).body.state;
      assert.equal(done.result.grade, 'S', variant.id);
    }
    assert.equal((await api('POST', `/missions/${missionId}/agent`, {})).status, 409, 'no investigation once the incident is over');
    await api('POST', `/missions/${missionId}/reset`, {});
  });
}

test('the console lists applied segment overrides, and an existing override can be changed', async () => {
  const id = 'oxygen-crisis';
  await api('POST', `/missions/${id}/start`, {});
  const change = async (enabled) => {
    const ticket = (await api('POST', `/missions/${id}/proposals`, { type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'deck-7', enabled })).body;
    return api('POST', `/missions/${id}/actions`, { proposalId: ticket.proposalId });
  };
  const listed = async () => (await api('GET', `/missions/${id}/console`)).body.features.find((f) => f.name === 'oxygen_filter_v2').overrides.map((o) => [o.segment, o.enabled]);
  assert.equal((await change(false)).status, 200);
  assert.deepEqual(await listed(), [['deck-7', false]]);
  const back = await change(true);
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.deepEqual(await listed(), [['deck-7', true]]);
  await api('POST', `/missions/${id}/reset`, {});
  assert.deepEqual(await listed(), []);
});

test('a resolved incident is recorded on the flag in Flagsmith Feature Health, and a new run clears it', async () => {
  const id = 'oxygen-crisis';
  await api('POST', `/missions/${id}/start`, {});
  const fix = { type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits', enabled: false };
  const ticket = (await api('POST', `/missions/${id}/proposals`, fix)).body;
  const done = (await api('POST', `/missions/${id}/actions`, { proposalId: ticket.proposalId })).body;
  assert.equal(done.state.status, 'resolved');
  assert.deepEqual(done.state.result.markedUnhealthy, ['oxygen_filter_v2']);
  assert.ok(done.state.log.some((l) => /Feature Health: oxygen_filter_v2 marked unhealthy/.test(l.text)));
  const health = async () => {
    const login = await (await fetch(`${FLAGSMITH}/api/v1/auth/login/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: process.env.ADMIN_EMAIL || 'captain@ship.happens', password: process.env.ADMIN_PASSWORD || 'Str0ng-Passw0rd!' }) })).json();
    const get = async (url) => { const data = await (await fetch(`${FLAGSMITH}/api/v1${url}`, { headers: { Authorization: `Token ${login.key}` } })).json(); return data.results || data; };
    const org = (await get('/organisations/'))[0];
    const project = (await get(`/projects/?organisation=${org.id}`)).find((p) => p.name === 'Ship Happens Training');
    const environment = (await get(`/environments/?project=${project.id}`)).find((e) => e.name === id);
    const flag = (await get(`/projects/${project.id}/features/?page_size=200`)).find((f) => f.name === 'oxygen_filter_v2');
    return require('../server/feature-health').currentHealth(await get(`/projects/${project.id}/feature-health/events/`), environment.id).has(flag.id);
  };
  assert.equal(await health(), true, 'Flagsmith itself reports the flag unhealthy');
  await api('POST', `/missions/${id}/start`, {});
  assert.equal(await health(), false);
});
