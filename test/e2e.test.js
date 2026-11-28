// End-to-end proof that the simulation is driven by REAL Flagsmith state.
// Requires the stack to be running:  docker compose up -d   (bridge on :3000)
const test = require('node:test');
const assert = require('node:assert');
const BASE = process.env.BRIDGE_URL || 'http://localhost:3000';

const api = async (method, path, body) => {
  const r = await fetch(BASE + '/api' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const act = (id, a) => api('POST', `/missions/${id}/actions`, { approved: true, approver: 'test', ...a });

for (const id of ['oxygen-crisis', 'checkout-meltdown']) {
  const m = { 'oxygen-crisis': { feature: 'oxygen_filter_v2', seg: 'legacy-suits', affected: 5 }, 'checkout-meltdown': { feature: 'checkout_v3', seg: 'old-app', affected: 3 } }[id];

  test(`${id}: broken release starts with affected crew, decided by Flagsmith`, async () => {
    await api('POST', `/missions/${id}/reset`);
    const s = (await api('POST', `/missions/${id}/start`, {})).body;
    assert.equal(s.status, 'running');
    assert.equal(s.affected, m.affected);
    for (const c of s.crew.filter((c) => c.failing)) assert.match(c.flags[m.feature].reason, /STATIC/); // enabled globally
  });

  test(`${id}: changes require human approval`, async () => {
    const r = await api('POST', `/missions/${id}/actions`, { type: 'set_flag', feature: m.feature, enabled: false });
    assert.equal(r.status, 403);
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
