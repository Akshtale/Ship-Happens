// Chaos Director: generates NEW incident missions, gets human approval, provisions them into real
// Flagsmith, and self-verifies that each is solvable (surgical fix => grade S) before offering it.
// Deterministic templates (seeded RNG) — no LLM required, so every run is reproducible.
const fs = require('fs');
const path = require('path');
const { HttpError } = require('./validate');

const TEMPLATES = [
  { key: 'warp', ship: 'SS GALAXY', unit: 'engineer', feature: 'warp_coil_v2', trait: 'coil_rev', op: 'lt', thresholds: [2, 3, 4], range: [1, 6],
    systems: ['WARP DRIVE', 'SHIELDS', 'SENSORS', 'LIFE SUPPORT'], failSystem: 0, segName: 'legacy-coils',
    desc: 'Warp coil controller v2. Needs coil firmware handshake.', effect: 'Coil controller rejects the v2 handshake. Warp field collapses.',
    story: 'A warp-coil upgrade went live. Some engineers lose their warp field. The rest are fine.', names: ['Lt. Reyes', 'Eng. Kowalski', 'Cdr. Idris', 'Tech Haas', 'Ens. Park', 'Dr. Osei', 'Sgt. Moreau', 'Nav. Ito', 'Cpl. Abara', 'Pvt. Lund'], traitLabel: 'coil_rev' },
  { key: 'stream', ship: 'STREAMLY', unit: 'viewer', feature: 'av1_player', trait: 'device_year', op: 'lt', thresholds: [2018, 2019, 2020], range: [2014, 2025],
    systems: ['PLAYBACK', 'SEARCH', 'BILLING', 'RECOMMENDS'], failSystem: 0, segName: 'older-devices',
    desc: 'AV1 software player. Needs a hardware decoder.', effect: 'No AV1 hardware decoder. Playback freezes on the first frame.',
    story: 'Friday night peak. The AV1 player shipped an hour ago. Older TVs show a black screen.', names: ['Alice (TV)', 'Bao (Phone)', 'Cyrus (Stick)', 'Dalia (TV)', 'Emre (Tablet)', 'Farah (TV)', 'Gus (Console)', 'Hana (Phone)', 'Ivo (TV)', 'Jun (Stick)'], traitLabel: 'device_year' },
  { key: 'bank', ship: 'PAYWISE', unit: 'customer', feature: 'instant_transfer_v2', trait: 'app_build', op: 'lt', thresholds: [410, 420, 450], range: [380, 500],
    systems: ['TRANSFERS', 'LOGIN', 'STATEMENTS', 'ALERTS'], failSystem: 0, segName: 'stale-builds',
    desc: 'Instant transfers v2. Requires the new signing library (build >= threshold).', effect: 'Old signing library. Transfer rejected at the final step.',
    story: 'Payday. Instant transfers v2 shipped at noon. Customers on stale app builds cannot send money.', names: ['Ines', 'Jamal', 'Keiko', 'Luca', 'Mira', 'Nico', 'Olga', 'Pablo', 'Quinn', 'Rosa'], traitLabel: 'app_build' },
];

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const pick = (r, a) => a[Math.floor(r() * a.length)];

function generate(seed = Date.now() % 1e9, suffix = '') {
  const r = rng(seed); const t = pick(r, TEMPLATES); const tag = seed.toString(36).slice(-4) + suffix;
  const threshold = pick(r, t.thresholds);
  const [lo, hi] = t.range;
  const n = 10; let pop;
  for (let tries = 0; tries < 50; tries++) { // want 30–60% affected
    pop = Array.from({ length: n }, (_, i) => ({ id: `${t.key}_${String(i + 1).padStart(2, '0')}`, label: t.names[i], traits: { [t.trait]: lo + Math.floor(r() * (hi - lo + 1)), deck: 1 + Math.floor(r() * 7), team: pick(r, ['alpha', 'bravo', 'delta']) } }));
    const hit = pop.filter((p) => p.traits[t.trait] < threshold).length;
    if (hit >= 3 && hit <= 6) break;
  }
  const feature = `${t.feature}_${tag}`; const seg = `${t.segName}-${tag}`;
  const mission = {
    id: `${t.key}-${tag}`, title: `Director's Cut: ${t.ship} ${t.feature.replace(/_/g, ' ')}`, ship: t.ship, difficulty: 2, timeLimitSec: 240, generatedBy: 'chaos-director', seed,
    briefing: [t.story, `Root cause hint: something these ${t.unit}s share. Find it in the segments, then fix it with the smallest blast radius.`],
    systems: t.systems.map((label, i) => ({ id: 's' + i, label })),
    features: [
      { name: feature, enabled: true, value: '{"v":2}', description: t.desc },
      { name: `decoy_banner_${tag}`, enabled: true, value: '', description: 'Seasonal banner. Unrelated.' },
      { name: `decoy_telemetry_${tag}`, enabled: true, value: '', description: 'Extra telemetry. Unrelated.' },
    ],
    segments: [
      { name: seg, description: `${t.traitLabel} below ${threshold}`, conditions: [{ property: t.trait, operator: 'LESS_THAN', value: String(threshold) }] },
      { name: `team-alpha-${tag}`, description: 'Team alpha (decoy)', conditions: [{ property: 'team', operator: 'EQUAL', value: 'alpha' }] },
      { name: `deck-3-${tag}`, description: 'Deck 3 (decoy)', conditions: [{ property: 'deck', operator: 'EQUAL', value: '3' }] },
    ],
    population: pop,
    failures: [{ id: 'root-cause', system: 's' + t.failSystem, feature, whenEnabled: true, identity: { trait: t.trait, op: t.op, value: threshold }, effect: t.effect }],
    benefits: [{ feature, label: 'v2 kept for everyone who can use it' }],
    solution: { segment: seg, feature, enabled: false },
    debrief: { S: 'Surgical. The new feature stays on for everyone who can use it.', B: 'Fixed, but a global rollback threw away a working feature. A segment override was enough.', F: 'Still failing. What do the affected users have in common?' },
  };
  return mission;
}

/** Do two missions share an id, or a flag or segment name? All missions live in one Flagsmith project. */
function collides(a, b) {
  const names = (m) => [...m.features.map((f) => 'f:' + f.name), ...m.segments.map((s) => 's:' + s.name)];
  const taken = new Set(names(b));
  return a.id === b.id || names(a).some((n) => taken.has(n));
}

class Director {
  constructor(engine) { this.engine = engine; this.plans = {}; }

  /** A seed's mission, renamed only when a loaded or pending one already uses its names. */
  unused(seed = Date.now() % 1e9) {
    const others = [...Object.values(this.engine.missions), ...Object.values(this.plans)];
    for (let n = 1; ; n++) {
      const mission = generate(seed, n === 1 ? '' : String(n));
      if (!others.some((o) => collides(mission, o))) return mission;
    }
  }

  propose(seed) {
    const now = Date.now();
    for (const [k, v] of Object.entries(this.plans)) if (now - v.proposedAt > 15 * 60 * 1000) delete this.plans[k]; // plans expire
    if (Object.keys(this.plans).length >= 20) throw new HttpError(429, 'Too many pending plans: approve or wait for them to expire');
    const mission = this.unused(seed);
    const affected = mission.population.filter((p) => p.traits[mission.failures[0].identity.trait] < mission.failures[0].identity.value).length;
    const id = 'plan_' + mission.id;
    mission.proposedAt = now; this.plans[id] = mission;
    return { planId: id, requiresApproval: true, summary: { id: mission.id, title: mission.title, ship: mission.ship, features: mission.features.length, segments: mission.segments.length, population: mission.population.length, expectedAffected: affected, briefing: mission.briefing },
      willDo: ['Create 3 features and 3 segments in the Flagsmith training project', `Create environment "${mission.id}"`, 'Dry-run the surgical fix to prove the mission is solvable, then reset it'] };
  }

  async approve(planId, approver = 'engineer') {
    const m = this.plans[planId]; if (!m) throw new HttpError(404, 'Unknown plan');
    if (Object.hasOwn(this.engine.missions, m.id)) throw new HttpError(409, 'A mission already uses this id');
    delete this.plans[planId]; // claimed before the first await: a second approval finds no plan
    delete m.proposedAt;
    this.engine.missions[m.id] = m;
    try {
      await this.engine.provision(m);
      // self-check: the mission must start broken, and the intended fix must verifiably yield S
      await this.engine.start(m.id, 'director-selfcheck');
      const broken = (await this.engine.snapshot(m.id, true)).affected;
      const fix = await this.engine.apply(m.id, { type: 'segment_override', ...m.solution, approver: 'director-selfcheck' });
      const grade = this.engine.runs[m.id].result && this.engine.runs[m.id].result.grade;
      await this.engine.provision(m); // back to the broken starting state
      const ok = broken > 0 && fix.affectedAfter === 0 && grade === 'S';
      if (!ok) throw new HttpError(500, `Self-check failed (broken=${broken}, after=${fix.affectedAfter}, grade=${grade}); mission discarded`);
      let persisted = true;
      try { fs.writeFileSync(path.join(this.engine.missionsDir, 'director-' + m.id + '.json'), JSON.stringify(m, null, 2)); } catch { persisted = false; }
      return { missionId: m.id, approvedBy: approver, selfCheck: { startedBroken: broken, afterFix: fix.affectedAfter, grade }, verified: true, persisted, note: persisted ? undefined : 'Session-only: the missions folder is not writable, so this incident disappears when the bridge restarts.' };
    } catch (e) {
      await this.engine.forget(m.id).catch(() => {}); // every failure path cleans up what was provisioned
      throw e;
    }
  }
}

module.exports = { Director, generate };
