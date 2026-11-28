#!/usr/bin/env node
'use strict';
// Runs the SAME incident twice against the live bridge and prints what each legitimate fix scores:
// a global rollback (everyone survives, healthy users lose the upgrade) vs a surgical segment override.
//   node scripts/compare-paths.js [mission=oxygen-crisis] [bridgeUrl]
const MISSION = process.argv[2] || 'oxygen-crisis';
const BRIDGE = process.argv[3] || process.env.BRIDGE_URL || 'http://localhost:3000';
const PATHS = {
  'oxygen-crisis': { feature: 'oxygen_filter_v2', segment: 'legacy-suits' },
  'checkout-meltdown': { feature: 'checkout_v3', segment: 'old-app' },
};
const { feature, segment } = PATHS[MISSION] || {};
if (!feature) { console.error('unknown mission'); process.exit(1); }
const call = async (method, p, body) => {
  const r = await fetch(`${BRIDGE}/api/missions/${MISSION}${p}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${p} -> ${r.status} ${await r.text()}`);
  return r.json();
};
async function run(label, action) {
  await call('POST', '/reset'); await call('POST', '/start', {});
  const proposal = await call('POST', '/proposals', action);
  const res = await call('POST', '/actions', { proposalId: proposal.proposalId });
  const r = res.state.result;
  return { label, estimateRescues: proposal.preview.rescues, estimateCollateral: proposal.preview.collateral, grade: r.grade, score: r.score, collateral: r.collateral, verified: r.verifiedByFlagsmith };
}
(async () => {
  const rows = [
    await run('GLOBAL ROLLBACK', { type: 'set_flag', feature, enabled: false }),
    await run('TARGETED OVERRIDE', { type: 'segment_override', feature, segment, enabled: false }),
  ];
  await call('POST', '/reset');
  console.log(`\nMission: ${MISSION} (every outcome verified by re-evaluating each identity in live Flagsmith)\n`);
  console.log('path               grade  score  healthy users who lost the feature  preview(rescued/collateral)');
  for (const r of rows) console.log(`${r.label.padEnd(18)} ${r.grade.padEnd(6)} ${String(r.score).padEnd(6)} ${String(r.collateral).padEnd(35)} ${r.estimateRescues}/${r.estimateCollateral}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
