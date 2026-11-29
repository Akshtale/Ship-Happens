'use strict';
// Incident triage against your own Flagsmith: gather what Flagsmith decides for the users in your report, let the
// incident agent (a model or the rules) propose one segment override, check it, and apply or undo it when asked.
const crypto = require('crypto');
const fs = require('fs');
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
  // what was sent for each user, so that a later lookup can ask exactly the same question
  const sent = new Map(people.map((p) => [p.id, p.traits]));
  return { environment, identities, features, segments, signals, floats: report.floats, sent };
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

// only this endpoint lists the states behind segment overrides; the environment's list leaves them out
const overrideStates = (client, environment, featureId) => client.all(`/features/featurestates/?environment=${environment.id}&feature=${featureId}`);
const featureSegments = (client, environment, featureId) => client.all(`/features/feature-segments/?environment=${environment.id}&feature=${featureId}`);
const byPriority = (list) => [...list].sort((a, b) => a.priority - b.priority);
const onOff = (enabled) => (enabled ? 'on' : 'off');
const capital = (text) => text[0].toUpperCase() + text.slice(1);

/** A flag value however Flagsmith words it, so two of them can be compared. */
const plainValue = (v) => (v && typeof v === 'object' && v.type ? v[{ bool: 'boolean_value', int: 'integer_value' }[v.type] || 'string_value'] : v);
const sameValue = (a, b) => JSON.stringify(typedValue(plainValue(a))) === JSON.stringify(typedValue(plainValue(b)));

/** One feature's overrides, their states and its default in this environment. */
async function readFeature(client, environment, featureId) {
  const overrides = await featureSegments(client, environment, featureId);
  const states = await overrideStates(client, environment, featureId);
  const base = (await client.all(`/environments/${client.config.envKey}/featurestates/?feature=${featureId}`)).find((s) => !s.feature_segment && !s.identity);
  return { overrides, states, base };
}

/** Segment rules without ids or ordering, which can differ although the meaning does not. */
function ruleShape(segment) {
  const one = (r) => JSON.stringify([r.type, (r.conditions || []).map((c) => JSON.stringify([c.operator, c.property || '', String(c.value ?? '')])).sort(), (r.rules || []).map(one).sort()]);
  return segment ? (segment.rules || []).map(one).sort() : null;
}

const served = (flag) => (flag ? { enabled: flag.enabled, value: flag.value ?? null } : null);

/** The part of a proposal's basis that the investigation itself read. */
function investigatedBasis(facts, proposal) {
  return {
    blocker: writeBlocker(facts.environment),
    segment: ruleShape(facts.segments.find((s) => s.id === proposal.segmentId)),
    served: facts.identities.map((i) => [i.id, served(i.flags[proposal.feature])]),
  };
}

/** Read-only. Everything a proposal rests on, as it is now. */
async function readBasis(client, facts, proposal) {
  const answers = await mapLimit(facts.identities, 5, async (i) => [i.id, served((await client.evaluate(i.id, (facts.sent && facts.sent.get(i.id)) || i.traits, facts.floats)).flags[proposal.feature])]);
  // the quick reads come last: apply() plans its writes from this same copy of the feature
  const environment = await client.environment();
  const segment = (await client.all(`/projects/${environment.project}/segments/`)).find((s) => s.id === proposal.segmentId);
  const feature = await readFeature(client, environment, proposal.featureId);
  const basis = {
    blocker: writeBlocker(environment),
    default: feature.base ? { enabled: feature.base.enabled, value: feature.base.feature_state_value ?? null } : null,
    segment: ruleShape(segment),
    overrides: feature.overrides.map((o) => {
      const state = feature.states.find((x) => x.feature_segment === o.id);
      return { id: o.id, segment: o.segment, priority: o.priority, enabled: state ? state.enabled : null };
    }).sort((a, b) => a.id - b.id),
    served: answers,
  };
  return { basis, feature };
}

/** What differs between two bases, in words. Only the parts present in `before` are compared. */
function diffBasis(before, after, proposal, facts) {
  const differs = (key) => before[key] !== undefined && JSON.stringify(before[key]) !== JSON.stringify(after[key]);
  const feature = `"${proposal.feature}"`;
  const changes = [];
  if (differs('blocker')) changes.push(`the environment's write rules (${after.blocker || 'writes are no longer blocked'})`);
  if (differs('default')) {
    const show = (d) => (d ? `${onOff(d.enabled)} with value ${JSON.stringify(d.value)}` : 'missing');
    changes.push(`the environment default of ${feature} (was ${show(before.default)}, now ${show(after.default)})`);
  }
  if (differs('segment')) changes.push(after.segment ? `the rules of segment "${proposal.segment}"` : `segment "${proposal.segment}" no longer exists`);
  if (differs('overrides')) {
    const name = (id) => (((facts && facts.segments) || []).find((x) => x.id === id) || {}).name || `segment #${id}`;
    const show = (list) => byPriority(list).map((o) => `${name(o.segment)} ${onOff(o.enabled)} at priority ${o.priority}`).join(', ') || 'none';
    changes.push(`the segment overrides of ${feature} (were: ${show(before.overrides)}; now: ${show(after.overrides)})`);
  }
  if (differs('served')) {
    const now = new Map(after.served);
    const ids = before.served.filter(([id, flag]) => JSON.stringify(flag) !== JSON.stringify(now.get(id))).map(([id]) => id);
    changes.push(`what Flagsmith serves for ${feature} to ${ids.slice(0, 8).join(', ')}${ids.length > 8 ? ` and ${ids.length - 8} more` : ''}`);
  }
  return changes;
}

/** Marks the undo record of a write that failed and left nothing behind. */
const failed = (error, record) => Object.assign(error, { record: { ...record, status: 'failed' } });

/**
 * Turn one flag off for one segment. Returns the record needed to undo exactly this. With `expect` (from readBasis),
 * nothing is written if anything differs. `onPlan` receives the pending record before the first write.
 */
async function apply(client, environment, proposal, { facts, expect, onPlan } = {}) {
  const blocked = writeBlocker(environment);
  if (blocked) throw new Error(`not applied: ${blocked}.`);
  const { featureId, segmentId } = proposal;
  let current;
  if (expect) {
    const read = await readBasis(client, facts, proposal);
    const changes = diffBasis(expect, read.basis, proposal, facts);
    if (changes.length) throw new Error(`not applied, and nothing was written. Changed since the proposal: ${changes.join('; ')}. Run again to investigate what is there now.`);
    current = read.feature;
  } else current = await readFeature(client, environment, featureId);
  const { overrides, base } = current;
  const states = () => overrideStates(client, environment, featureId);
  const existing = overrides.find((o) => o.segment === segmentId);
  const state = existing && current.states.find((s) => s.feature_segment === existing.id);
  if (existing && !state) throw new Error('Flagsmith lists an override for this segment but no feature state for it. Check it in the dashboard.');
  if (existing && !state.enabled) throw new Error('not applied: this segment override already turns the flag off. If the failing users still get the flag, a higher-priority override or an identity override is winning.');
  const record = {
    version: 1, status: 'pending', environment: { id: environment.id, name: environment.name, project: environment.project }, feature: proposal.feature, featureId, segment: proposal.segment, segmentId, appliedAt: new Date().toISOString(),
    created: !existing,
    ...(existing ? { featureSegmentId: existing.id, featureStateId: state.id, previousEnabled: true, appliedValue: state.feature_state_value ?? null } : { defaultValue: (base && base.feature_state_value) ?? null }),
    priorPriorities: overrides.map((o) => ({ id: o.id, segment: o.segment, priority: o.priority })),
  };
  if (onPlan) await onPlan(record);

  if (existing) {
    try {
      await setOverride(client, state.id, { featureId, environmentId: environment.id, featureSegmentId: existing.id }, false);
    } catch (e) {
      // refused, or still visibly on; otherwise the record stays pending
      const untouched = (e.status >= 400 && e.status < 500) || (await states().then((list) => list.some((s) => s.id === state.id && s.enabled), () => false));
      if (untouched) throw failed(e, record);
      throw new Error(`the override may have been turned off: check "${proposal.feature}" for segment "${proposal.segment}" in the dashboard. ${e.message}`);
    }
    return { ...record, status: 'applied' };
  }
  let created;
  try {
    created = await client.admin('POST', '/features/feature-segments/', { feature: featureId, segment: segmentId, environment: environment.id });
  } catch (e) {
    if (e.status >= 400 && e.status < 500) throw failed(e, record); // refused, so nothing of ours exists (someone else's might)
    // Flagsmith may have created it and lost the response: there was none for this segment before, so remove it
    try {
      const orphan = (await featureSegments(client, environment, featureId)).find((o) => o.segment === segmentId && !overrides.some((x) => x.id === o.id));
      if (orphan) await client.admin('DELETE', `/features/feature-segments/${orphan.id}/`, undefined, { ok404: true });
    } catch {
      throw new Error(`the override may be half created and could not be checked: look in the dashboard for one on "${proposal.feature}" for segment "${proposal.segment}". ${e.message}`);
    }
    throw failed(e, record);
  }
  try {
    // creating the override may already create its state; either way it ends up off, with the environment's value
    const made = (await states()).find((s) => s.feature_segment === created.id);
    if (made) await setOverride(client, made.id, { featureId, environmentId: environment.id, featureSegmentId: created.id }, false);
    else await client.admin('POST', `/environments/${client.config.envKey}/featurestates/`, { feature: featureId, environment: environment.id, feature_segment: created.id, enabled: false, feature_state_value: typedValue(base && base.feature_state_value) });
    // new overrides go to the top, otherwise an older override for an overlapping segment would win
    if (overrides.length) await client.admin('POST', '/features/feature-segments/update-priorities/', [{ id: created.id, priority: 0 }, ...byPriority(overrides).map((o, i) => ({ id: o.id, priority: i + 1 }))]);
  } catch (e) {
    const removed = await client.admin('DELETE', `/features/feature-segments/${created.id}/`, undefined, { ok404: true }).then(() => true, () => false);
    if (!removed) throw new Error(`the override could not be completed, and removing it failed too: check "${proposal.feature}" for segment "${proposal.segment}" in the dashboard. ${e.message}`);
    throw failed(new Error(`the override could not be completed and was removed again. ${e.message}`), record);
  }
  // what was really stored, for rollback to compare with; if this read fails, the default value stands in
  const stored = await states().then((list) => list.find((s) => s.feature_segment === created.id), () => null);
  return { ...record, status: 'applied', featureSegmentId: created.id, ...(stored && { featureStateId: stored.id, appliedValue: stored.feature_state_value ?? null }) };
}

/** Replace the file in one step, so a crash never leaves half a record. */
function saveRecord(file, record) {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(record, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

/** apply() with its undo record on disk: pending before the first write, then applied or failed. */
async function applyRecorded(client, environment, proposal, file, options = {}, log = console.log) {
  const keep = (record) => {
    try { saveRecord(file, record); return true; } catch (e) {
      log(`Could not save the undo record as "${record.status}" in ${file} (${e.code || e.message}). Keep this copy:\n${JSON.stringify(record, null, 2)}`);
      return false;
    }
  };
  let pending = false;
  let record;
  try {
    record = await apply(client, environment, proposal, {
      ...options,
      onPlan: (plan) => {
        try { saveRecord(file, plan); } catch (e) { throw new Error(`not applied: cannot save the undo record ${file} (${e.code || e.message}). Nothing was changed.`); }
        pending = true;
      },
    });
  } catch (e) {
    if (e.record) keep(e.record);
    else if (pending) e.message += ` The undo record ${file} is still pending: run rollback with it to check what is there.`;
    throw e;
  }
  return { record, saved: keep(record) };
}

/** Read-only. Is what the record describes still there, unchanged? action: 'undo', 'conflict' or 'none'. */
async function inspectRollback(client, record) {
  const environment = await client.environment();
  if (!record || record.version !== 1 || record.environment.id !== environment.id) throw new Error(`this record belongs to another environment than "${environment.name}".`);
  const what = `the override on "${record.feature}" for segment "${record.segment}"`;
  const none = (message) => ({ action: 'none', environment, message });
  if (record.status === 'failed') return none(`This record is marked failed: the change was not made, or was removed again, so there is nothing to undo. If in doubt, check ${what} in the dashboard.`);
  const pending = record.status === 'pending';
  const override = (await featureSegments(client, environment, record.featureId)).find((o) => o.segment === record.segmentId);
  if (!override) return none(`There is no override on "${record.feature}" for segment "${record.segment}": it is already gone${pending ? ', or was never created' : ''}. Nothing was changed.`);
  const state = (await overrideStates(client, environment, record.featureId)).find((s) => s.feature_segment === override.id);
  // records from older versions of this tool carry no value to compare with
  const value = record.appliedValue !== undefined ? record.appliedValue : record.defaultValue;
  const unchanged = (v) => value === undefined || sameValue(v, value);
  const same = !record.featureSegmentId || override.id === record.featureSegmentId;
  if (pending && !record.created && same && state && state.enabled === record.previousEnabled && unchanged(state.feature_state_value)) return none(`${capital(what)} is as it was before: the pending change was never made. Nothing was changed.`);

  const problems = [];
  if (!same) problems.push(`it was replaced (its id is ${override.id}, the record has ${record.featureSegmentId})`);
  if (!state) problems.push('it has no feature state');
  else {
    if (state.enabled) problems.push('it is on, not off');
    if (!unchanged(state.feature_state_value)) problems.push(`its value is ${JSON.stringify(state.feature_state_value)}, not ${JSON.stringify(value)}`);
  }
  const found = { environment, override, state, fingerprint: JSON.stringify([override.id, state && state.id, state && state.enabled, state && state.feature_state_value]) };
  if (!problems.length) return { ...found, action: 'undo' };
  const now = state ? `${onOff(state.enabled)} with value ${JSON.stringify(state.feature_state_value)}` : 'without a state';
  return {
    ...found,
    action: 'conflict',
    message: pending
      ? `This record is pending, and ${what} is not what this tool would have made: ${problems.join('; ')}. In the dashboard, check who made it and whether it should stay.`
      : `${capital(what)} changed after it was applied: ${problems.join('; ')}. Check in the dashboard who changed it and why.`,
    overwrites: record.created ? `DELETE override ${override.id}, which is now ${now}` : `turn override ${override.id}, which is now ${now}, ${onOff(record.previousEnabled).toUpperCase()}`,
  };
}

/** After our override is deleted, put the others back where they were, unless someone has arranged them since. */
async function restorePriorities(client, environment, record) {
  const prior = byPriority((record.priorPriorities || []).filter((p) => p.segment !== record.segmentId));
  if (!record.created || !prior.length) return [];
  const before = `Before the change they were: ${prior.map((p) => `segment #${p.segment} at ${p.priority}`).join(', ')}.`;
  const order = (list) => byPriority(list).map((o) => o.id).join();
  try {
    const now = (await featureSegments(client, environment, record.featureId)).filter((o) => o.segment !== record.segmentId);
    const added = now.some((o) => !prior.some((p) => p.id === o.id));
    const kept = prior.filter((p) => now.some((o) => o.id === p.id)); // deleted ones are skipped
    if (added || order(now) !== order(kept)) return [`The priorities of the other overrides were not restored, because overrides were ${added ? 'added' : 'reordered'} since. ${before} Check the order in the dashboard.`];
    if (kept.every((p) => now.find((o) => o.id === p.id).priority === p.priority)) return [];
    await client.admin('POST', '/features/feature-segments/update-priorities/', kept.map((p) => ({ id: p.id, priority: p.priority })));
    return [];
  } catch (e) {
    return [`The override is undone, but the other priorities could not be restored. ${before} ${e.message}`];
  }
}

/** Undo a record. Refuses if someone changed the override since, unless `force`. `expect` is what the person was shown. */
async function rollback(client, record, { force = false, expect } = {}) {
  const found = await inspectRollback(client, record);
  if (expect && (found.action !== expect.action || found.fingerprint !== expect.fingerprint)) throw new Error('not rolled back, and nothing was changed: the override changed while you were confirming. Run rollback again.');
  if (found.action === 'none') return { undone: false, notes: [found.message] };
  if (found.action === 'conflict' && !force) throw new Error(`not rolled back, and nothing was changed. ${found.message}`);
  const { environment, override, state } = found;
  if (record.created) await client.admin('DELETE', `/features/feature-segments/${Number(override.id)}/`, undefined, { ok404: true });
  else if (!state) throw new Error('not rolled back: this override has no feature state to change. Repair it in the dashboard.');
  else await setOverride(client, state.id, { featureId: record.featureId, environmentId: environment.id, featureSegmentId: override.id }, !!record.previousEnabled);
  return { undone: true, notes: await restorePriorities(client, environment, record) };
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

module.exports = { gather, shortlist, investigate, apply, applyRecorded, rollback, inspectRollback, investigatedBasis, readBasis, diffBasis, verify, writeBlocker, assertNothingIsStored, shellArg };
