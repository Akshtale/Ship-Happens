'use strict';
// The Flagsmith incident agent: investigates a live incident and proposes the smallest mitigation. It never applies
// anything: its proposal goes through the same single-use human approval as a manual change.
//
// It is deterministic (no LLM). diagnose() is a pure function of what a responder can actually observe: which
// identities report errors and what the errors say, plus the flags, release notes, segment rules and evaluations
// read from Flagsmith. It is never given the mission's failure rules or solution.
const { HttpError } = require('./validate');

const MATCH = {
  EQUAL: (a, b) => String(a) === String(b), NOT_EQUAL: (a, b) => String(a) !== String(b),
  LESS_THAN: (a, b) => Number(a) < Number(b), LESS_THAN_INCLUSIVE: (a, b) => Number(a) <= Number(b),
  GREATER_THAN: (a, b) => Number(a) > Number(b), GREATER_THAN_INCLUSIVE: (a, b) => Number(a) >= Number(b),
};
const matches = (segment, traits) => segment.conditions.length > 0
  && segment.conditions.every((c) => MATCH[c.operator] && traits[c.property] !== undefined && MATCH[c.operator](traits[c.property], c.value));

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

/** Gather the observable facts from the live mission and Flagsmith, then diagnose. */
async function investigate(engine, missionId, exclude = []) {
  if (engine.runs[missionId].status !== 'running') throw new HttpError(409, 'The agent works on a running incident. Start it first.');
  const [state, consoleData] = await Promise.all([engine.state(missionId), engine.console(missionId)]);
  const { projectId, segmentIds } = engine.use(missionId);
  const listed = (await engine.fs.admin('GET', `/projects/${projectId}/segments/?page_size=200`)).results;
  const mine = new Set(Object.values(segmentIds));
  const segments = listed.filter((s) => mine.has(s.id)).map((s) => ({ name: s.name, conditions: (s.rules[0] && s.rules[0].rules[0] && s.rules[0].rules[0].conditions) || [] }));
  const identities = state.crew.map((c) => ({ id: c.id, traits: c.traits, flags: c.flags, failing: c.failing, symptom: c.failures.map((f) => f.effect).join(' ') }));
  const result = diagnose({ identities, flags: consoleData.features, segments, exclude });
  engine.runs[missionId].log.push({ t: Date.now(), kind: 'agent', text: result.proposal ? `Incident agent proposes: ${result.proposal.feature} off for segment "${result.proposal.segment}" (${result.confidence} confidence). Awaiting human approval.` : `Incident agent: ${result.reason}` });
  return result;
}

module.exports = { diagnose, investigate };
