#!/usr/bin/env node
'use strict';
// The Flagsmith incident agent from a terminal: investigate, propose, STOP for your approval, apply, verify.
//   node scripts/incident-agent.js [scenario] [--start] [--rules]
//   --start   start a fresh run of the scenario first (with a random root cause)
//   --rules   use the built-in rules even when a model is configured
// Nothing is changed unless you type "y". Needs the stack running (docker compose up -d).
const readline = require('node:readline');
const { shellArg } = require('../connect/core');
const BRIDGE = process.env.BRIDGE_URL || 'http://localhost:3000';
const args = process.argv.slice(2);
const mission = args.find((a) => !a.startsWith('--')) || 'oxygen-crisis';

async function api(method, path, body) {
  const r = await fetch(`${BRIDGE}/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data;
}
const cli = (a) => `flagsmith flag ${a.type === 'remove_override' ? 'delete' : 'update'} ${shellArg(a.feature)}${a.type === 'remove_override' ? '' : a.enabled ? ' --enable' : ' --disable'} --segment ${shellArg(a.segment)} --yes`;

(async () => {
  if (args.includes('--start')) await api('POST', `/missions/${mission}/start`, { variant: 'random' });
  const input = readline.createInterface({ input: process.stdin });
  const lines = input[Symbol.asyncIterator]();
  // anything other than an explicit "y", including a closed input, means no
  const approved = async (question) => { process.stdout.write(question); const { value } = await lines.next(); return String(value || '').trim().toLowerCase() === 'y'; };
  const tried = [];
  try {
    for (;;) {
      const plan = await api('POST', `/missions/${mission}/agent`, { exclude: tried, mode: args.includes('--rules') ? 'rules' : 'auto' });
      const s = plan.source;
      console.log(`\nInvestigation by ${s.kind === 'model' ? `${s.model} (${s.turns} model calls, ${s.tokens} tokens, ${(s.ms / 1000).toFixed(1)} s)` : `the rule-based agent${s.fallback ? ` (model not used: ${s.fallback})` : ''}`}`);
      plan.steps.forEach((s, i) => console.log(`  ${i + 1}. ${s.capability}: ${s.finding}\n     ${s.call}`));
      if (!plan.proposal) { console.log(`\nNo proposal. ${plan.reason}`); return; }
      console.log(`\nProposal (${s.kind === 'model' ? "blast radius checked by code; the reason is the model's own" : `${plan.confidence} confidence`})\n  ${plan.reason}\n  ${cli(plan.proposal)}\n  rollback: ${cli({ ...plan.proposal, type: 'remove_override' })}`);
      if (!(await approved('\nApply this change? [y/N] '))) { console.log('\nNot approved. Nothing was changed.'); return; }
      // the approval is single-use and bound to exactly this action
      const ticket = await api('POST', `/missions/${mission}/proposals`, plan.proposal);
      const done = await api('POST', `/missions/${mission}/actions`, { proposalId: ticket.proposalId, approver: 'cli-user' });
      console.log(`Applied. Affected: ${done.affectedBefore} -> ${done.affectedAfter}`);
      if (done.affectedAfter === 0) { console.log('Verified by re-evaluating every identity against Flagsmith: nobody is affected.'); return; }
      if (!(await approved('Still failing. Roll this change back and try the next suspect? [y/N] '))) return;
      const back = await api('POST', `/missions/${mission}/proposals`, { type: 'remove_override', feature: plan.proposal.feature, segment: plan.proposal.segment });
      await api('POST', `/missions/${mission}/actions`, { proposalId: back.proposalId, approver: 'cli-user' });
      tried.push(plan.proposal.feature);
    }
  } finally { input.close(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
