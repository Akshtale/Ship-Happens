'use strict';
// The Flagsmith incident agent: investigates a live incident and proposes the smallest mitigation. It never applies
// anything: its proposal goes through the same single-use human approval as a manual change.
//
// Two investigators share the same facts: a language model (llm-agent.js) when one is configured, and the rules
// below otherwise, or when the model fails. diagnose() is a pure function of what a responder can actually observe: which
// identities report errors and what the errors say, plus the flags, release notes, segment rules and evaluations
// read from Flagsmith. It is never given the mission's failure rules or solution.
const { HttpError } = require('./validate');
const { matches } = require('./segment-match');
const llm = require('./llm-agent');

const STOP = new Set('the and for with that this from are was not has have its all new now today week released release needs need only can cannot into than then them they their our per each too off out use used using feature flag version'.split(' '));
/** Crude stems (first five letters) so "ranking"/"ranker" and "navigation"/"navigate" meet. */
/** stem -> the word as written */
const words = (text) => new Map(String(text).toLowerCase().replace(/_/g, ' ').split(/[^a-z]+/).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => [w.slice(0, 5), w]));

function diagnose({ identities, flags, segments, exclude = [] }) {
  const affected = identities.filter((i) => i.failing);
  const healthy = identities.filter((i) => !i.failing);
  const steps = [{
    capability: 'Identity evaluation', call: `POST /api/v1/identities/ (${identities.length} identities)`,
    finding: `${affected.length} of ${identities.length} identities report errors; ${healthy.length} do not.`,
  }];
  if (!affected.length) return { steps, proposal: null, reason: 'Nothing is failing, so there is nothing to change.' };

  // 1. which segment rule describes exactly the affected cohort?
  const cohorts = segments.map((s) => ({
    name: s.name,
    hit: affected.filter((i) => matches(s, i.traits)).length,
    extra: healthy.filter((i) => matches(s, i.traits)).length,
  }));
  const exact = cohorts.filter((c) => c.hit === affected.length && c.extra === 0);
  steps.push({
    capability: 'Segments', call: 'GET /api/v1/projects/{id}/segments/',
    finding: exact.length
      ? `"${exact[0].name}" matches all ${affected.length} affected identities and none of the healthy ones.`
      : 'No segment matches exactly the affected identities.',
    detail: cohorts.map((c) => `${c.name}: ${c.hit}/${affected.length} affected, ${c.extra} healthy`),
  });
  if (!exact.length) return { steps, proposal: null, reason: 'No existing segment isolates the affected users, so I will not propose a change. Create a segment that does, or decide on a full rollback yourself.' };

  // 2. which flags can be involved? it has to be ON for every affected identity
  const live = flags.filter((f) => affected.every((i) => i.flags[f.name] && i.flags[f.name].enabled));
  steps.push({
    capability: 'Flag state', call: 'GET /api/v1/environments/{key}/featurestates/',
    finding: `${live.length} of ${flags.length} flags are on for every affected identity: ${live.map((f) => f.name).join(', ') || 'none'}.`,
  });

  // 3. which of those does the error describe? compare the error text with each flag's name and release note
  const symptom = words(affected.map((i) => i.symptom).join(' '));
  const ranked = live.filter((f) => !exclude.includes(f.name)).map((f) => {
    const shared = [...words(`${f.name} ${f.description}`).keys()].filter((stem) => symptom.has(stem)).map((stem) => symptom.get(stem));
    return { flag: f.name, score: shared.length, shared };
  }).sort((a, b) => b.score - a.score || a.flag.localeCompare(b.flag));
  const best = ranked[0];
  if (!best || best.score === 0) return { steps, proposal: null, reason: 'I cannot connect the error to any live flag’s release note, so I will not guess.' };
  const lead = best.score - (ranked[1] ? ranked[1].score : 0);
  const confidence = lead >= 2 ? 'high' : lead === 1 ? 'medium' : 'low';
  steps.push({
    capability: 'Release notes', call: 'flag descriptions',
    finding: `The error reports share ${best.score} term${best.score === 1 ? '' : 's'} with ${best.flag} (${best.shared.join(', ')}).`,
    detail: ranked.map((r) => `${r.flag}: ${r.score}`),
  });

  return {
    steps, confidence,
    suspect: best.flag,
    proposal: { type: 'segment_override', feature: best.flag, segment: exact[0].name, enabled: false },
    reason: `Turn ${best.flag} off for "${exact[0].name}" only. Everyone else keeps it. If errors continue after this, remove the override and I will try the next suspect.`,
  };
}

/** The observable facts: the live mission plus what Flagsmith returns. No failure rules, no solution. */
async function gather(engine, missionId) {
  const [state, consoleData] = await Promise.all([engine.state(missionId), engine.console(missionId)]);
  const { projectId, segmentIds } = engine.use(missionId);
  const listed = (await engine.listAll(`/projects/${projectId}/segments/`));
  const mine = new Set(Object.values(segmentIds));
  const segments = listed.filter((s) => mine.has(s.id)).map((s) => ({ name: s.name, conditions: (s.rules[0] && s.rules[0].rules[0] && s.rules[0].rules[0].conditions) || [] }));
  const identities = state.crew.map((c) => ({ id: c.id, traits: c.traits, flags: c.flags, failing: c.failing, symptom: c.failures.map((f) => f.effect).join(' ') }));
  return { identities, flags: consoleData.features, segments };
}

const pending = new Map(); // one investigation per scenario at a time: a local model serves them one by one anyway

/** Asking again while the same question is still being investigated (a closed and reopened dialog) joins that run. */
async function investigate(engine, missionId, exclude = [], mode = 'auto', model = null) {
  const run = engine.runs[missionId];
  if (run.status !== 'running') throw new HttpError(409, 'The agent works on a running incident. Start it first.');
  const cfg = mode === 'rules' ? null : model;
  const question = JSON.stringify([run.token, cfg && [cfg.provider, cfg.model], exclude]);
  const current = pending.get(missionId);
  if (current) {
    if (current.question === question) return current.answer;
    throw new HttpError(409, 'The agent is still working on an earlier question. Try again in a moment.');
  }
  const answer = solve(engine, missionId, run, exclude, cfg);
  pending.set(missionId, { question, answer });
  try { return await answer; } finally { pending.delete(missionId); }
}

async function solve(engine, missionId, run, exclude, cfg) {
  const facts = await gather(engine, missionId);
  let result = null;
  let fallback;
  if (cfg) {
    try { result = await llm.runModel(facts, exclude, cfg); } catch (e) {
      console.error(`Incident agent model failed: ${e.message}`);
      fallback = e.name === 'TimeoutError' ? 'the model took too long' : /^(model server|the model)/.test(e.message) ? e.message : 'the model server could not be reached';
    }
  }
  if (!result) result = { ...diagnose({ ...facts, exclude }), source: { kind: 'rules', fallback } };
  if (engine.runs[missionId] !== run || run.status !== 'running') throw new HttpError(409, 'The incident changed while the agent was investigating. Ask again.');
  const who = result.source.kind === 'model' ? `Incident agent (${result.source.model})` : 'Incident agent (rules)';
  run.log.push({ t: Date.now(), kind: 'agent', text: result.proposal ? `${who} proposes: ${result.proposal.feature} off for segment "${result.proposal.segment}". Awaiting human approval.` : `${who}: ${result.reason}` });
  return result;
}

module.exports = { diagnose, investigate, words };
