#!/usr/bin/env node
'use strict';
// Measures the incident agent on every root cause. Each proposal is applied to Flagsmith and scored by what
// Flagsmith then evaluates. This approves its own changes, so run it only against your local training stack.
//   node scripts/eval-agent.js [--rules] [--repeat N]
const BRIDGE = process.env.BRIDGE_URL || 'http://localhost:3000';
const CAUSES = { 'oxygen-crisis': ['base', 'deck', 'department'], 'checkout-meltdown': ['base', 'eu-consent', 'apac-search'] };
const args = process.argv.slice(2);
const mode = args.includes('--rules') ? 'rules' : 'auto';
const repeat = args.includes('--repeat') ? Number(args[args.indexOf('--repeat') + 1]) || 1 : 1;

async function api(method, path, body) {
  const r = await fetch(`${BRIDGE}/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json();
  if (!r.ok) throw new Error(`${path}: ${data.error || r.statusText}`);
  return data;
}
const change = async (mission, action) => {
  const ticket = await api('POST', `/missions/${mission}/proposals`, action);
  return api('POST', `/missions/${mission}/actions`, { proposalId: ticket.proposalId, approver: 'eval' });
};

async function runCause(mission, variant) {
  await api('POST', `/missions/${mission}/start`, { variant });
  const tried = [];
  const row = { cause: `${mission}/${variant}`, result: 'unsolved', proposals: 0, turns: 0, tokens: 0, seconds: 0, rejected: 0, by: '' };
  for (let attempt = 0; attempt < 3; attempt++) {
    const started = Date.now();
    const plan = await api('POST', `/missions/${mission}/agent`, { exclude: tried, mode });
    row.seconds += (Date.now() - started) / 1000;
    row.turns += plan.source.turns || 0;
    row.tokens += plan.source.tokens || 0;
    row.rejected += plan.steps.filter((s) => s.finding.startsWith('Rejected')).length;
    row.by = plan.source.kind === 'model' ? plan.source.model : plan.source.fallback ? `rules (${plan.source.fallback})` : 'rules';
    if (!plan.proposal) { row.result = `no proposal: ${plan.reason}`; break; }
    row.proposals += 1;
    const done = await change(mission, plan.proposal);
    if (done.affectedAfter === 0) { const g = done.state.result; row.result = `solved, grade ${g.grade}${g.grade === 'S' ? '' : ` (collateral ${g.collateral}, unrelated ${g.unrelated})`}`; break; }
    await change(mission, { type: 'remove_override', feature: plan.proposal.feature, segment: plan.proposal.segment });
    tried.push(plan.proposal.feature);
  }
  row.seconds = Math.round(row.seconds * 10) / 10;
  return row;
}

(async () => {
  const rows = [];
  for (let n = 0; n < repeat; n++) {
    for (const [mission, variants] of Object.entries(CAUSES)) {
      for (const variant of variants) { rows.push(await runCause(mission, variant)); console.log(JSON.stringify(rows.at(-1))); }
    }
  }
  const solved = rows.filter((r) => r.result.startsWith('solved'));
  const mean = (key) => Math.round((rows.reduce((a, r) => a + r[key], 0) / rows.length) * 10) / 10;
  console.log(`\nSolved ${solved.length}/${rows.length}; first proposal right ${solved.filter((r) => r.proposals === 1).length}/${rows.length}; mean ${mean('turns')} model calls, ${Math.round(mean('tokens'))} tokens, ${mean('seconds')} s per incident`);
})().catch((e) => { console.error(e.message); process.exit(1); });
