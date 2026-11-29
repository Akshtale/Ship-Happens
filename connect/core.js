'use strict';
// Incident triage against your own Flagsmith: gather what Flagsmith decides for the users in your report, let the
// incident agent (a model or the rules) propose one segment override, check it, and apply or undo it when asked.
const crypto = require('crypto');
const { evaluateSegment, describeRules } = require('./segments');
const { suggestRules } = require('./report');
const { diagnose, words } = require('../server/agent');
const llm = require('../server/llm-agent');
const { gatherSignals, describeSignals } = require('./signals');

const MAX_FLAGS = 20; // what the investigator is shown; a small local model has a small context window
const MAX_SEGMENTS = 20;

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } }));
  return out;
}

/** Older Flagsmith versions ignore "transient" and would store every user in a report. Prove they do not, first. */
async function assertNothingIsStored(client) {
  const probe = `triage-safety-probe-${crypto.randomBytes(6).toString('hex')}`;
  await client.evaluate(probe, { triage_probe: true });
  if (await client.identityExists(probe)) throw new Error(`this Flagsmith stored the test identity "${probe}" although it was sent as transient, so checking your users would write to your project. Delete that identity and upgrade Flagsmith.`);
}

/** Read-only. Everything the investigation needs, as Flagsmith itself answers it. */
async function gather(client, report) {
  const environment = await client.environment();
  await assertNothingIsStored(client);
  const people = [...report.affected.map((p) => ({ ...p, failing: true })), ...report.healthy.map((p) => ({ ...p, failing: false }))];
  const identities = await mapLimit(people, 5, async (p) => {
    const seen = await client.evaluate(p.id, p.traits, report.floats);
    return { id: p.id, failing: p.failing, symptom: p.error, traits: seen.traits, flags: seen.flags };
  });
  const [features, segments] = await Promise.all([client.all(`/projects/${environment.project}/features/`), client.all(`/projects/${environment.project}/segments/`)]);
  const signals = await gatherSignals(client, environment);
  return { environment, identities, features, segments, signals, floats: report.floats };
}

/** Pure: turn the gathered facts into the candidates an investigator may choose from, with warnings. */
function shortlist({ identities, features, segments, floats }) {
  const affected = identities.filter((i) => i.failing);
  const healthy = identities.filter((i) => !i.failing);
  const warnings = [];
  if (affected.length < 2 || healthy.length < 3) warnings.push(`Small sample (${affected.length} failing, ${healthy.length} healthy): a rule can fit this few users by coincidence. Add more users before trusting the result.`);

  const symptom = words(affected.map((i) => i.symptom).join(' '));
  const relevance = (f) => [...words(`${f.name} ${f.description || ''}`).keys()].filter((stem) => symptom.has(stem)).length;
  let flags = features
    .filter((f) => affected.every((i) => i.flags[f.name] && i.flags[f.name].enabled))
    .map((f) => ({ id: f.id, name: f.name, enabled: true, description: String(f.description || '').replace(/\s+/g, ' ').slice(0, 160) }))
    .sort((a, b) => relevance(b) - relevance(a) || a.name.localeCompare(b.name));
  if (!flags.length) warnings.push('No flag is on for every failing user, so switching a flag off cannot explain all of these errors. They may have different causes: try a report with one error type. A flag that only a server-side key can see needs a server-side environment key.');
  const undocumented = flags.filter((f) => !f.description).map((f) => f.name);
  if (undocumented.length) warnings.push(`${undocumented.length} candidate flag(s) have no description in Flagsmith (${undocumented.slice(0, 5).join(', ')}). The description is how an error is matched to a release; write what each release needs.`);
  if (flags.length > MAX_FLAGS) { warnings.push(`${flags.length} flags are on for every failing user; only the ${MAX_FLAGS} whose descriptions best match the errors are investigated.`); flags = flags.slice(0, MAX_FLAGS); }

  const assessed = segments.map((s) => {
    const answers = new Map(identities.map((i) => [i, evaluateSegment(s, i.traits, floats)]));
    const count = (group, value) => group.filter((i) => answers.get(i) === value).length;
    return { raw: s, name: s.name, hit: count(affected, true), extra: count(healthy, true), unknown: count(identities, null), answers };
  });
  // A segment made for one feature can only override that feature.
  const usable = assessed.filter((s) => !s.raw.feature || flags.some((f) => f.id === s.raw.feature));
  const unsure = usable.filter((s) => s.unknown && s.hit + s.unknown >= affected.length);
  if (unsure.length) warnings.push(`Not considered, because membership cannot be decided outside Flagsmith (percentage splits, context rules, or decimal comparisons without a decimal trait): ${unsure.map((s) => s.name).slice(0, 8).join(', ')}.`);
  const decided = usable.filter((s) => !s.unknown && s.hit > 0).sort((a, b) => (b.hit - b.extra) - (a.hit - a.extra));
  const exact = decided.filter((s) => s.hit === affected.length && s.extra === 0);
  if (exact.length > 1) warnings.push(`${exact.length} segments each match exactly the failing users in this sample (${exact.map((s) => s.name).join(', ')}). They may differ for users outside it: check which rule is the real cause.`);

  const asCandidate = (s) => ({ id: s.raw.id, feature: s.raw.feature, name: s.name, conditions: [], text: describeRules(s.raw).slice(0, 200), match: (traits) => evaluateSegment(s.raw, traits, floats) === true });
  return {
    affected, healthy, warnings,
    exact: exact.map((s) => s.name),
    flags,
    segments: [...exact, ...decided.filter((s) => !exact.includes(s))].slice(0, MAX_SEGMENTS).map(asCandidate),
    suggestions: exact.length ? [] : suggestRules(affected, healthy),
  };
}

/**
 * How much should a person trust which FLAG was picked? The checks prove who a change reaches, never that the flag is
 * the cause, and both investigators get that wrong sometimes. So the rules give a second opinion on the model, and a
 * proposal that rests on one source says so.
 */
function secondOpinion(result, input, exclude) {
  if (!result.proposal) return { agreement: null, warning: null };
  if (result.source.kind === 'model') {
    const rules = diagnose({ ...input, exclude }).proposal;
    if (rules && rules.feature === result.proposal.feature) return { agreement: 'agrees', warning: null };
    return {
      agreement: rules ? 'disagrees' : 'cannot-confirm',
      warning: `UNCONFIRMED SUSPECT. The model chose ${result.proposal.feature}, but the word-matching rules ${rules ? `point to ${rules.feature}` : 'find no link between the errors and any release note'}. Check the cause yourself before applying: it may not be a flag at all.`,
    };
  }
  return {
    agreement: 'rules-only',
    warning: `UNCONFIRMED SUSPECT. ${result.proposal.feature} was picked only by matching words in the errors against release notes${result.source.fallback ? ' (the model did not answer)' : ''}. A flag that merely mentions the same thing can win. Check the cause yourself before applying.`,
  };
}

/** Ask the model when one is given, otherwise the rules. Either way the same blast-radius conditions apply. */
async function investigate(facts, { exclude = [], model = null, send } = {}) {
  const short = shortlist(facts);
  const base = { warnings: short.warnings, suggestions: short.suggestions };
  const input = { identities: facts.identities, flags: short.flags, segments: short.segments };
  if (!short.exact.length || !short.flags.length) {
    return { ...base, proposal: null, steps: [], source: { kind: 'checks' }, reason: !short.flags.length ? 'No flag is on for every failing user.' : 'No existing segment matches all failing users and none of the healthy ones, so nothing is proposed.' };
  }
  let result = null, fallback;
  if (model) {
    try { result = await llm.runModel(input, exclude, model, send); } catch (e) { fallback = e.name === 'TimeoutError' ? 'the model took too long' : e.message; }
  }
  if (!result) result = { ...diagnose({ ...input, exclude }), source: { kind: 'rules', fallback } };
  if (result.proposal) {
    const segment = short.segments.find((s) => s.name === result.proposal.segment);
    const flag = short.flags.find((f) => f.name === result.proposal.feature);
    if (segment.feature && segment.feature !== flag.id) return { ...base, ...result, proposal: null, reason: `Segment "${segment.name}" belongs to another feature, so it cannot override ${flag.name}.` };
    result.proposal = { ...result.proposal, featureId: flag.id, segmentId: segment.id };
  }
  const opinion = secondOpinion(result, input, exclude);
  const flagsmith = describeSignals(facts.signals || { changed: new Map(), unhealthy: new Map(), audit: [] }, short.flags, result.proposal, facts.environment && facts.environment.id);
  return { ...base, ...result, agreement: opinion.agreement, timeline: flagsmith.timeline, supports: flagsmith.supports, warnings: [...(opinion.warning ? [opinion.warning] : []), ...flagsmith.warnings, ...base.warnings] };
}

/** Why this tool will not write to this environment, or null. */
function writeBlocker(environment) {
  if (environment.use_v2_feature_versioning) return 'this environment uses Feature Versioning, which needs a different write API than this tool uses';
  if (environment.minimum_change_request_approvals) return 'this environment requires change requests, and this tool will not go around them';
  return null;
}

/** Switch an existing override's state. Flagsmith answers 500 unless the ids travel with the change. */
const setOverride = (client, stateId, ids, enabled) => client.admin('PATCH', `/features/featurestates/${Number(stateId)}/`, { enabled, feature: ids.featureId, environment: ids.environmentId, feature_segment: ids.featureSegmentId });

const typedValue = (v) => (typeof v === 'boolean' ? { type: 'bool', boolean_value: v } : Number.isInteger(v) ? { type: 'int', integer_value: v } : { type: 'unicode', string_value: v === null || v === undefined ? '' : String(v) });

/** A name as one POSIX shell argument, for the commands people copy and run. */
const shellArg = (s) => (/^[A-Za-z0-9_.:-]+$/.test(String(s)) ? String(s) : `'${String(s).replace(/'/g, "'\\''")}'`);

/** Turn one flag off for one segment. Returns the record needed to undo exactly this. */
async function apply(client, environment, proposal) {
  const blocked = writeBlocker(environment);
  if (blocked) throw new Error(`not applied: ${blocked}.`);
  const { featureId, segmentId } = proposal;
  const baseStates = () => client.all(`/environments/${client.config.envKey}/featurestates/?feature=${featureId}`);
  // only this endpoint lists the states behind segment overrides; the environment's list leaves them out
  const states = () => client.all(`/features/featurestates/?environment=${environment.id}&feature=${featureId}`);
  const overrides = await client.all(`/features/feature-segments/?environment=${environment.id}&feature=${featureId}`);
  const record = { version: 1, environment: { id: environment.id, name: environment.name, project: environment.project }, feature: proposal.feature, featureId, segment: proposal.segment, segmentId, appliedAt: new Date().toISOString() };
  const existing = overrides.find((o) => o.segment === segmentId);
  if (existing) {
    const state = (await states()).find((s) => s.feature_segment === existing.id);
    if (!state) throw new Error('Flagsmith lists an override for this segment but no feature state for it. Check it in the dashboard.');
    if (!state.enabled) throw new Error('not applied: this segment override already turns the flag off. If the failing users still get the flag, a higher-priority override or an identity override is winning.');
    await setOverride(client, state.id, { featureId, environmentId: environment.id, featureSegmentId: existing.id }, false);
    return { ...record, created: false, featureSegmentId: existing.id, featureStateId: state.id, previousEnabled: true };
  }
  const base = (await baseStates()).find((s) => !s.feature_segment && !s.identity);
  let created;
  try {
    created = await client.admin('POST', '/features/feature-segments/', { feature: featureId, segment: segmentId, environment: environment.id });
  } catch (e) {
    if (e.status >= 400 && e.status < 500) throw e; // refused, so nothing of ours exists (someone else's might)
    // Flagsmith may have created it and lost the response: there was none for this segment before, so remove it
    try {
      const orphan = (await client.all(`/features/feature-segments/?environment=${environment.id}&feature=${featureId}`)).find((o) => o.segment === segmentId && !overrides.some((x) => x.id === o.id));
      if (orphan) await client.admin('DELETE', `/features/feature-segments/${orphan.id}/`, undefined, { ok404: true });
    } catch {
      throw new Error(`the override may be half created and could not be checked: look in the dashboard for one on "${proposal.feature}" for segment "${proposal.segment}". ${e.message}`);
    }
    throw e;
  }
  try {
    // creating the override may already create its state; either way it ends up off, with the environment's value
    const state = (await states()).find((s) => s.feature_segment === created.id);
    if (state) await setOverride(client, state.id, { featureId, environmentId: environment.id, featureSegmentId: created.id }, false);
    else await client.admin('POST', `/environments/${client.config.envKey}/featurestates/`, { feature: featureId, environment: environment.id, feature_segment: created.id, enabled: false, feature_state_value: typedValue(base && base.feature_state_value) });
    // new overrides go to the top, otherwise an older override for an overlapping segment would win
    if (overrides.length) await client.admin('POST', '/features/feature-segments/update-priorities/', [{ id: created.id, priority: 0 }, ...[...overrides].sort((a, b) => a.priority - b.priority).map((o, i) => ({ id: o.id, priority: i + 1 }))]);
  } catch (e) {
    await client.admin('DELETE', `/features/feature-segments/${created.id}/`, undefined, { ok404: true }).catch(() => {});
    throw new Error(`the override could not be completed and was removed again. ${e.message}`);
  }
  return { ...record, created: true, featureSegmentId: created.id };
}

async function rollback(client, record) {
  const environment = await client.environment();
  if (!record || record.version !== 1 || record.environment.id !== environment.id) throw new Error(`this record belongs to another environment than "${environment.name}".`);
  if (record.created) await client.admin('DELETE', `/features/feature-segments/${Number(record.featureSegmentId)}/`, undefined, { ok404: true });
  else await setOverride(client, record.featureStateId, { featureId: record.featureId, environmentId: environment.id, featureSegmentId: record.featureSegmentId }, !!record.previousEnabled);
}

/**
 * Ask Flagsmith again. This proves what the users are now served. It cannot prove their errors stopped; only the
 * application's own logs can.
 */
async function verify(client, facts, feature) {
  const now = await mapLimit(facts.identities, 5, async (i) => ({ i, flag: (await client.evaluate(i.id, i.traits, facts.floats)).flags[feature] }));
  const stillOn = now.filter(({ i, flag }) => i.failing && flag && flag.enabled).map(({ i }) => i.id);
  const changed = now.filter(({ i, flag }) => !i.failing && JSON.stringify([flag && flag.enabled, flag && flag.value]) !== JSON.stringify([i.flags[feature] && i.flags[feature].enabled, i.flags[feature] && i.flags[feature].value])).map(({ i }) => i.id);
  return { ok: !stillOn.length && !changed.length, stillOn, changed };
}

module.exports = { gather, shortlist, investigate, apply, rollback, verify, writeBlocker, assertNothingIsStored, shellArg };
