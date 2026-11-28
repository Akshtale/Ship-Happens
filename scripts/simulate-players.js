#!/usr/bin/env node
'use strict';
// Sends SIMULATED players through the real experiment pipeline: Flagsmith assigns each bot a variant,
// the bridge forwards $flag_exposure + conversion events, Flagsmith computes the results.
// The conversion probabilities below are ASSUMPTIONS we programmed — this demonstrates the pipeline,
// it is not evidence about how real humans behave. Every event is labelled simulated.
//   node scripts/simulate-players.js [count=240] [bridgeUrl]
const N = Number(process.argv[2]) || 240;
const BRIDGE = process.argv[3] || process.env.BRIDGE_URL || 'http://localhost:3000';
const P = { control: { diagnosed: 0.46, resolved: 0.28 }, coach: { diagnosed: 0.71, resolved: 0.5 } };

let seed = 20261128;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (path, body) => {
  await sleep(100); // stay under the bridge's write rate limit (120 writes / 10 s)
  const r = await fetch(BRIDGE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path} -> ${r.status} ${await r.text()}`);
  return r.json();
};

(async () => {
  const counts = { control: 0, coach: 0 };
  const run = Date.now().toString(36);
  for (let i = 0; i < N; i++) {
    const player = `sim-${run}-${i}`;
    const { variant } = await post('/api/experiment/assign', { player, simulated: true });
    counts[variant] += 1;
    const p = P[variant];
    if (rand() < p.diagnosed) {
      await post('/api/experiment/event', { player, event: 'diagnosed' });
      if (rand() < p.resolved / p.diagnosed) await post('/api/experiment/event', { player, event: 'resolved' });
    }
  }
  await post('/api/experiment/refresh', {});
  console.log(`simulated ${N} players; Flagsmith assigned`, counts);
})().catch((e) => { console.error(e.message); process.exit(1); });
