// Scenario engine: provisions a mission into a real Flagsmith project and evaluates
// the simulated world by asking Flagsmith what every identity's flags are RIGHT NOW.
const fs = require('fs');
const path = require('path');
const { Flagsmith } = require('./flagsmith');
const { BASE: FLAGSMITH_BASE } = require('./flagsmith');
const { hookTarget, sendHealth, currentHealth } = require('./feature-health');
const { HttpError } = require('./validate');

// Self-hosted free plan allows ONE project, so every mission is an environment of one project.
const PROJECT_NAME = 'Ship Happens Training';
const MISSIONS_DIR = process.env.MISSIONS_DIR || path.join(__dirname, '..', 'missions');
const SEG_OPS = {
  EQUAL: (a, b) => String(a) === String(b), NOT_EQUAL: (a, b) => String(a) !== String(b),
  LESS_THAN: (a, b) => Number(a) < Number(b), LESS_THAN_INCLUSIVE: (a, b) => Number(a) <= Number(b),
  GREATER_THAN: (a, b) => Number(a) > Number(b), GREATER_THAN_INCLUSIVE: (a, b) => Number(a) >= Number(b),
};
const HINT_COST = 40;
const OP_TEXT = { lt: '<', lte: '<=', gt: '>', gte: '>=', eq: '=', neq: '!=' };
const floatCache = new WeakMap(); // not kept on the mission: the Director saves missions as JSON, where a Set becomes {}
const OPS = { lt: (a, b) => a < b, lte: (a, b) => a <= b, gt: (a, b) => a > b, gte: (a, b) => a >= b, eq: (a, b) => a === b, neq: (a, b) => a !== b };

/**
 * Health lost per second by a failing system, paced to the mission clock: leave the release exactly as broken as it was
 * and the system reaches zero when the timer does. Breaking it for more people drains faster, fewer drains slower.
 * Practice missions never drop below a visible floor, so they cannot be lost.
 */
function drainPerSecond(m, run, systemId, hit, population) {
  if (m.practice) return run.health[systemId] > 25 ? 0.5 : 0;
  const atStart = (run.initialHits && run.initialHits[systemId]) || Math.max(1, Math.ceil(population * 0.4));
  return (100 / m.timeLimitSec) * (hit / atStart);
}

/** A mission with one of its alternative root causes applied. The base definition is the variant called "base". */
function scenarioFor(m, variant) {
  if (!variant) return m;
  return {
    ...m,
    failures: variant.failures, benefits: variant.benefits, solution: variant.solution, debrief: variant.debrief,
    hints: variant.hints, takeaway: variant.takeaway || m.takeaway,
    features: m.features.map((f) => (variant.describe && variant.describe[f.name] ? { ...f, description: variant.describe[f.name] } : f)),
  };
}

/**
 * Which root cause does this run use? Nothing requested: the base cause (tests, the CLI skill and deep links stay
 * reproducible). "same": replay the last one (Reset). "random": any cause except the last one. Or an explicit id.
 */
function pickVariant(m, requested, previous, random = Math.random) {
  const ids = ['base', ...(m.variants || []).map((v) => v.id)];
  if (!requested) return 'base';
  if (requested === 'same') return ids.includes(previous) ? previous : 'base';
  if (requested === 'random') {
    const pool = ids.length > 1 ? ids.filter((id) => id !== previous) : ids;
    return pool[Math.floor(random() * pool.length)];
  }
  if (!ids.includes(requested)) throw new HttpError(400, 'Unknown variant');
  return requested;
}

/** Preflight for contributed mission JSON: friendly errors before anything touches Flagsmith. */
function validateMission(m, file) {
  const bad = (msg) => { throw new Error(`Invalid mission ${file}: ${msg}`); };
  const names = (arr, what) => { const seen = new Set(); for (const x of arr) { if (!x || typeof x.name !== 'string') bad(`${what} needs a string "name"`); if (seen.has(x.name)) bad(`duplicate ${what} "${x.name}"`); seen.add(x.name); } return seen; };
  for (const k of ['id', 'title', 'ship']) if (typeof m[k] !== 'string' || !m[k]) bad(`missing string "${k}"`);
  if (!/^[a-z0-9-]{1,40}$/.test(m.id)) bad('"id" must be lowercase letters, digits and dashes');
  for (const k of ['systems', 'features', 'segments', 'population', 'failures', 'benefits']) if (!Array.isArray(m[k]) || !m[k].length) bad(`"${k}" must be a non-empty array`);
  if (!(m.timeLimitSec > 0)) bad('"timeLimitSec" must be a positive number');
  const features = names(m.features, 'feature'); const segments = names(m.segments, 'segment');
  const systems = new Set(m.systems.map((s) => s.id)); const ids = new Set();
  for (const p of m.population) { if (typeof p.id !== 'string' || !p.traits || typeof p.traits !== 'object') bad('every population entry needs "id" and "traits"'); if (ids.has(p.id)) bad(`duplicate identity "${p.id}"`); ids.add(p.id); }
  for (const sg of m.segments) for (const c of sg.conditions || bad(`segment "${sg.name}" needs "conditions"`)) if (!SEG_OPS[c.operator]) bad(`segment "${sg.name}" uses unsupported operator "${c.operator}"`);
  for (const f of m.features) if (typeof f.enabled !== 'boolean') bad(`feature "${f.name}" needs boolean "enabled"`);
  for (const f of m.failures) {
    if (!features.has(f.feature)) bad(`failure "${f.id}" references unknown feature "${f.feature}"`);
    if (!systems.has(f.system)) bad(`failure "${f.id}" references unknown system "${f.system}"`);
    if (!f.identity || !OPS[f.identity.op]) bad(`failure "${f.id}" uses unsupported comparison "${f.identity && f.identity.op}"`);
    if (typeof f.whenEnabled !== 'boolean') bad(`failure "${f.id}" needs boolean "whenEnabled"`);
  }
  for (const b of m.benefits) if (!features.has(b.feature)) bad(`benefit references unknown feature "${b.feature}"`);
  const fix = m.solution; // the hints, the verdict and the Director's self-check all use it
  if (!fix || typeof fix !== 'object') bad('missing "solution" ({ segment, feature, enabled })');
  if (!segments.has(fix.segment)) bad(`solution references unknown segment "${fix.segment}"`);
  if (!features.has(fix.feature)) bad(`solution references unknown feature "${fix.feature}"`);
  if (typeof fix.enabled !== 'boolean') bad('"solution" needs boolean "enabled"');
  if (!m.debrief || ['S', 'B', 'F'].some((k) => typeof m.debrief[k] !== 'string' || !m.debrief[k])) bad('"debrief" needs text for "S", "B" and "F"');
  for (const k of ['briefing', 'hints']) if (m[k] !== undefined && !Array.isArray(m[k])) bad(`"${k}" must be an array`);
  const variantIds = new Set(['base']);
  for (const v of m.variants || []) {
    if (!v || !/^[a-z0-9-]{1,30}$/.test(v.id) || variantIds.has(v.id)) bad('every variant needs a unique lowercase "id" (not "base")');
    variantIds.add(v.id);
    for (const k of ['failures', 'benefits', 'hints']) if (!Array.isArray(v[k]) || !v[k].length) bad(`variant "${v.id}" needs a non-empty "${k}"`);
    if (!v.solution || !v.debrief) bad(`variant "${v.id}" needs "solution" and "debrief"`);
    validateMission({ ...scenarioFor(m, v), variants: undefined }, `${file} (variant ${v.id})`);
  }
}

function loadMissions() {
  const out = {};
  for (const f of fs.readdirSync(MISSIONS_DIR).filter((f) => f.endsWith('.json'))) {
    const m = JSON.parse(fs.readFileSync(path.join(MISSIONS_DIR, f), 'utf8'));
    validateMission(m, f);
    out[m.id] = m;
  }
  return out;
}

class Engine {
  constructor() {
    this.fs = new Flagsmith();
    this.missions = loadMissions();
    this.missionsDir = MISSIONS_DIR;
    this.projects = {};   // missionId -> { projectId, envId, envKey, featureIds, segmentIds }
    this.runs = {};       // missionId -> run state
    this.cache = {};      // missionId -> { at, snapshot }
    this.lastVariant = {}; // missionId -> root cause used by the latest run
    this.locks = new Map(); // missionId -> the last queued write
  }

  /**
   * Start, reset and apply for one mission run one at a time, in the order asked. Only those three public methods take
   * the lock, and nothing running under it calls any of them, so it cannot deadlock.
   */
  locked(mId, work) {
    const turn = (this.locks.get(mId) || Promise.resolve()).then(work);
    this.locks.set(mId, turn.catch(() => {})); // a failure does not block the next in line
    return turn;
  }

  provision(m) { return this.locked(m.id, () => this.provisionNow(m)); }

  start(mId, player, requested) { return this.locked(mId, () => this.startNow(mId, player, requested)); }

  async apply(mId, a) {
    const run = this.runs[mId]; const token = run.token;
    return this.locked(mId, () => {
      // a change approved for one run must not land on the run that an earlier-queued reset or start put in its place
      if (this.runs[mId] !== run || run.token !== token) throw new HttpError(409, 'The mission was reset or restarted first. Nothing was applied.');
      return this.applyNow(mId, a);
    });
  }

  /** Every item of a paginated list. Pages are requested by number, never by following a URL from the response. */
  async listAll(path) {
    const out = [];
    for (let page = 1; page <= 100; page++) {
      const data = await this.fs.admin('GET', `${path}${path.includes('?') ? '&' : '?'}page=${page}&page_size=100`);
      if (Array.isArray(data)) return data;
      out.push(...data.results);
      if (!data.next) return out;
    }
    throw new Error(`more than 10,000 results from ${path.split('?')[0]}`);
  }

  /** The mission as the current run sees it: the base definition, or one of its alternative root causes. */
  active(mId) { return (this.runs[mId] && this.runs[mId].scenario) || this.missions[mId]; }

  async init() {
    await this.fs.waitUntilReady();
    await this.fs.login();
    const orgs = await this.fs.admin('GET', '/organisations/');
    this.orgId = orgs.results.length ? orgs.results[0].id : (await this.fs.admin('POST', '/organisations/', { name: 'Ship Command' })).id;
    for (const m of Object.values(this.missions)) await this.provision(m);
  }

  // ---------- provisioning (idempotent; also used as RESET) ----------
  async provisionNow(m) {
    const A = (...a) => this.fs.admin(...a);
    const listed = await A('GET', `/projects/?organisation=${this.orgId}`);
    let proj = (Array.isArray(listed) ? listed : listed.results || []).find((p) => p.name === PROJECT_NAME);
    if (!proj) proj = await A('POST', '/projects/', { name: PROJECT_NAME, organisation: this.orgId });

    const envs = await this.listAll(`/environments/?project=${proj.id}`);
    let env = envs.find((e) => e.name === m.id);
    if (!env) env = await A('POST', '/environments/', { name: m.id, project: proj.id });

    const ctx = { projectId: proj.id, envId: env.id, envKey: env.api_key, featureIds: {}, segmentIds: {} };

    // features
    const have = await this.listAll(`/projects/${proj.id}/features/`);
    for (const f of m.features) {
      let feat = have.find((x) => x.name === f.name);
      if (!feat) feat = await A('POST', `/projects/${proj.id}/features/`, { name: f.name, description: f.description, initial_value: f.value || null, default_enabled: f.enabled, type: 'STANDARD' });
      ctx.featureIds[f.name] = feat.id;
    }
    // segments
    const segs = await this.listAll(`/projects/${proj.id}/segments/`);
    for (const s of m.segments) {
      let seg = segs.find((x) => x.name === s.name);
      if (!seg) {
        seg = await A('POST', `/projects/${proj.id}/segments/`, {
          name: s.name, description: s.description, project: proj.id,
          rules: [{ type: 'ALL', conditions: [], rules: [{ type: 'ANY', rules: [], conditions: s.conditions }] }],
        });
      }
      else {
        // an existing segment whose rule was edited by hand no longer matches the mission: put the rule back
        const have = JSON.stringify(((seg.rules[0] && seg.rules[0].rules[0] && seg.rules[0].rules[0].conditions) || []).map((x) => [x.property, x.operator, String(x.value)]).sort());
        const want = JSON.stringify(s.conditions.map((x) => [x.property, x.operator, String(x.value)]).sort());
        if (have !== want) await A('PUT', `/projects/${proj.id}/segments/${seg.id}/`, { name: s.name, description: s.description, project: proj.id, rules: [{ type: 'ALL', conditions: [], rules: [{ type: 'ANY', rules: [], conditions: s.conditions }] }] });
      }
      ctx.segmentIds[s.name] = seg.id;
    }
    this.projects[m.id] = ctx;

    // reset to the "broken release" starting state
    await this.resetState(m);
    await this.clearMarks(m, ctx);
    this.runs[m.id] = { status: 'ready', startedAt: null, resolvedAt: null, log: [], health: Object.fromEntries(m.systems.map((s) => [s.id, 100])), lastTick: Date.now(), result: null, actions: 0, hintsUsed: 0, player: null, token: 'ready' };
    delete this.cache[m.id];
    return ctx;
  }

  environmentInfo(mId) { const c = this.projects[mId]; return { name: mId, clientKey: c.envKey, project: PROJECT_NAME }; }

  use(mId) { return this.projects[mId]; }

  /** Drop a mission that failed verification: in-memory state plus (best effort) what was provisioned in Flagsmith. */
  async forget(mId) {
    const m = this.missions[mId]; const c = this.projects[mId];
    delete this.missions[mId]; delete this.projects[mId]; delete this.runs[mId]; delete this.cache[mId];
    if (!m || !c) return;
    const A = (...a) => this.fs.admin(...a).catch(() => {});
    await A('DELETE', `/environments/${c.envKey}/`);
    for (const id of Object.values(c.featureIds)) await A('DELETE', `/projects/${c.projectId}/features/${id}/`);
    for (const id of Object.values(c.segmentIds)) await A('DELETE', `/projects/${c.projectId}/segments/${id}/`);
  }

  async resetState(m) {
    const c = this.use(m.id);
    // remove any segment overrides left over from a previous run
    for (const f of m.features) {
      const fsegs = (await this.fs.admin('GET', `/features/feature-segments/?environment=${c.envId}&feature=${c.featureIds[f.name]}`)).results;
      for (const fsg of fsegs) await this.fs.admin('DELETE', `/features/feature-segments/${fsg.id}/`);
    }
    // identity overrides are removed above; env-level enabled state and value go back to the initial values
    const states = await this.listAll(`/environments/${c.envKey}/featurestates/`);
    // identity overrides are NOT in the environment-wide list: ask each identity for its own feature states. Only the
    // mission's own population can affect the incident, so other identities (every experiment player gets one) are
    // skipped: otherwise each new player would make every start slower.
    const own = new Set(Object.values(c.featureIds));
    const population = new Set(m.population.map((p) => p.id));
    for (let url = `/environments/${c.envKey}/identities/?page_size=100`; url;) {
      const page = await this.fs.admin('GET', url);
      await Promise.all(page.results.filter((i) => population.has(i.identifier)).map(async (ident) => {
        const ov = (await this.fs.admin('GET', `/environments/${c.envKey}/identities/${ident.id}/featurestates/`)).results || [];
        for (const st of ov.filter((x) => own.has(x.feature))) await this.fs.admin('DELETE', `/environments/${c.envKey}/identities/${ident.id}/featurestates/${st.id}/`, undefined, { ok404: true });
      }));
      url = page.next ? page.next.slice(page.next.indexOf('/api/v1') + '/api/v1'.length) : null;
    }
    for (const f of m.features) {
      const st = states.find((s) => s.feature === c.featureIds[f.name] && !s.feature_segment && !s.identity);
      const initVal = f.value === undefined ? null : f.value;
      if (st && (st.enabled !== f.enabled || (f.value !== undefined && st.feature_state_value !== initVal))) {
        await this.fs.admin('PATCH', `/environments/${c.envKey}/featurestates/${st.id}/`, f.value !== undefined ? { enabled: f.enabled, feature_state_value: initVal } : { enabled: f.enabled });
      }
    }
  }

  // Traits that scenarios compare against a fractional threshold must reach Flagsmith as floats (see flagsmith.js).
  floatProps(m) {
    if (!floatCache.has(m)) {
      floatCache.set(m, new Set(m.segments.flatMap((sg) => sg.conditions).filter((c) => /^-?\d+\.\d+$/.test(String(c.value))).map((c) => c.property)));
    }
    return floatCache.get(m);
  }

  // ---------- evaluation: the simulated world reads REAL Flagsmith state ----------
  async snapshot(mId, force = false) {
    const cached = this.cache[mId];
    if (!force && cached && Date.now() - cached.at < 1500) return cached.snapshot;
    const m = this.active(mId); const c = this.use(mId);
    const crew = await Promise.all(m.population.map(async (p) => {
      const all = await this.fs.evaluateIdentity(c.envKey, p.id, p.traits, this.floatProps(m));
      // the Flagsmith project is shared by every mission (and the experiment): only show this mission's flags
      const flags = Object.fromEntries(m.features.filter((f) => all[f.name]).map((f) => [f.name, all[f.name]]));
      const failures = m.failures.filter((f) => {
        const fl = flags[f.feature];
        const flagOn = fl ? fl.enabled : false;
        if (f.whenEnabled !== flagOn) return false;
        const t = p.traits[f.identity.trait];
        return OPS[f.identity.op](t, f.identity.value);
      });
      const wouldFail = m.failures.some((f) => OPS[f.identity.op](p.traits[f.identity.trait], f.identity.value));
      return { id: p.id, label: p.label, traits: p.traits, flags, failing: failures.length > 0, protected: wouldFail && failures.length === 0, failures: failures.map((f) => ({ id: f.id, system: f.system, effect: f.effect })), wouldFail };
    }));
    const snapshot = { at: Date.now(), crew, affected: crew.filter((x) => x.failing).length };
    this.cache[mId] = { at: Date.now(), snapshot };
    return snapshot;
  }

  // Everything a player (or an agent) may look at, mirroring what the Flagsmith UI shows.
  async console(mId) {
    const m = this.active(mId); const c = this.use(mId);
    const states = await this.listAll(`/environments/${c.envKey}/featurestates/`);
    const fsegs = [];
    const overrideStates = [];
    for (const f of m.features) { // the override list does not say which flag it belongs to, so ask flag by flag
      const id = c.featureIds[f.name];
      const found = (await this.fs.admin('GET', `/features/feature-segments/?environment=${c.envId}&feature=${id}`)).results;
      fsegs.push(...found);
      if (found.length) overrideStates.push(...(await this.segmentStates(c, id)));
    }
    const segs = await this.listAll(`/projects/${c.projectId}/segments/`);
    const features = m.features.map((f) => {
      const id = c.featureIds[f.name];
      const base = states.find((s) => s.feature === id && !s.feature_segment && !s.identity);
      const ov = overrideStates.filter((s) => s.feature === id).map((s) => {
        const fsg = fsegs.find((x) => x.id === s.feature_segment);
        return { segment: fsg ? fsg.segment_name : '?', enabled: s.enabled, priority: fsg ? fsg.priority : 0, featureSegmentId: s.feature_segment };
      });
      return { name: f.name, description: f.description, enabled: base ? base.enabled : f.enabled, value: base ? base.feature_state_value : f.value, overrides: ov };
    });
    const segments = m.segments.map((s) => {
      const real = segs.find((x) => x.name === s.name);
      const cond = real ? real.rules[0].rules[0].conditions.map((x) => `${x.property} ${x.operator.replace('LESS_THAN_INCLUSIVE', '<=').replace('GREATER_THAN_INCLUSIVE', '>=').replace('NOT_EQUAL', '!=').replace('LESS_THAN', '<').replace('GREATER_THAN', '>').replace('EQUAL', '=')} ${x.value}`) : [];
      return { name: s.name, description: s.description, rules: cond };
    });
    return { environment: mId, features, segments };
  }

  // ---------- actions (every state change goes through Flagsmith's Admin API) ----------
  /**
   * The feature states behind segment overrides. Only this endpoint lists them: the environment's own
   * /featurestates/ list leaves segment overrides out.
   */
  async segmentStates(c, featureId) {
    const found = await this.listAll(`/features/featurestates/?environment=${c.envId}&feature=${featureId}`);
    return found.filter((s) => s.feature_segment);
  }

  /** The project's Feature Health webhook, created the first time it is needed. */
  async healthHook(c) {
    const path = `/projects/${c.projectId}/feature-health/providers/`;
    const listed = await this.fs.admin('GET', path);
    const provider = (listed.results || listed).find((p) => p.name === 'Webhook') || (await this.fs.admin('POST', path, { name: 'Webhook' }));
    return hookTarget(provider.webhook_url, FLAGSMITH_BASE);
  }

  /**
   * The release is still broken for one group after the incident is closed, so say so on the flag itself: Flagsmith
   * tags it unhealthy with the reason. Best effort: it never changes the outcome of the incident.
   */
  async markCause(m, c, run) {
    const marked = [];
    try {
      const hook = await this.healthHook(c);
      for (const failure of m.failures) {
        await sendHealth(hook, { environment: m.id, feature: failure.feature, healthy: false, title: 'Incident mitigated, release still broken', text: failure.effect });
        marked.push(failure.feature);
        run.log.push({ t: Date.now(), kind: 'sys', text: `Flagsmith Feature Health: ${failure.feature} marked unhealthy, with the reason.` });
      }
    } catch (e) { console.warn(`Feature Health not updated: ${e.message}`); }
    return marked;
  }

  /** A new run starts clean. Flagsmith is asked what is unhealthy, so marks left before a restart are cleared too. */
  async clearMarks(m, c) {
    try {
      const events = await this.fs.admin('GET', `/projects/${c.projectId}/feature-health/events/`);
      const sick = currentHealth(events.results || events, c.envId);
      const names = m.features.map((f) => f.name).filter((name) => sick.has(c.featureIds[name]));
      if (!names.length) return;
      const hook = await this.healthHook(c);
      for (const feature of names) await sendHealth(hook, { environment: m.id, feature, healthy: true, title: 'Scenario reset', text: 'The training incident was reset.' });
    } catch (e) { console.warn(`Feature Health not cleared: ${e.message}`); }
  }

  async applyNow(mId, a) {
    const m = this.active(mId); const c = this.use(mId); const run = this.runs[mId];
    if (!m.features.find((f) => f.name === a.feature)) throw new HttpError(400, 'Unknown feature');
    const fid = c.featureIds[a.feature];
    const before = await this.snapshot(mId, true);
    let desc; let createdFsg = null; let creatingFor = null; // the segment whose new override is being created
    const calls = []; // the real Admin API requests behind this change, shown to the player
    const admin = (method, path, body, opts) => { calls.push(`${method} /api/v1${path.split('?')[0]}`); return this.fs.admin(method, path, body, opts); };
    try {
    if (a.type === 'set_flag') {
      const states = (await admin('GET', `/environments/${c.envKey}/featurestates/?feature=${fid}`)).results;
      const st = states.find((s) => !s.feature_segment && !s.identity);
      if (!st) throw new HttpError(409, 'Feature state not found in this environment');
      await admin('PATCH', `/environments/${c.envKey}/featurestates/${st.id}/`, { enabled: !!a.enabled });
      desc = `set ${a.feature} = ${a.enabled ? 'ON' : 'OFF'} for EVERYONE`;
    } else if (a.type === 'segment_override') {
      const sid = c.segmentIds[a.segment];
      if (!sid) throw new HttpError(400, 'Unknown segment');
      const existing = (await admin('GET', `/features/feature-segments/?environment=${c.envId}&feature=${fid}`)).results.find((x) => x.segment === sid);
      let fsgId = existing && existing.id;
      if (!fsgId) {
        creatingFor = sid;
        const created = await admin('POST', '/features/feature-segments/', { feature: fid, segment: sid, environment: c.envId, priority: 0 });
        fsgId = created.id; createdFsg = created.id;
      }
      calls.push('GET /api/v1/features/featurestates/');
      const st = (await this.segmentStates(c, fid)).find((s) => s.feature_segment === fsgId);
      // this endpoint answers 500 unless the ids travel with the change
      if (st) await admin('PATCH', `/features/featurestates/${st.id}/`, { enabled: !!a.enabled, feature: fid, environment: c.envId, feature_segment: fsgId });
      else {
        const f = m.features.find((x) => x.name === a.feature);
        await admin('POST', `/environments/${c.envKey}/featurestates/`, { feature: fid, environment: c.envId, feature_segment: fsgId, enabled: !!a.enabled, feature_state_value: { type: 'unicode', string_value: f.value || '' } });
      }
      desc = `override ${a.feature} = ${a.enabled ? 'ON' : 'OFF'} for segment "${a.segment}"`;
    } else if (a.type === 'remove_override') {
      const sid = c.segmentIds[a.segment];
      const existing = (await admin('GET', `/features/feature-segments/?environment=${c.envId}&feature=${fid}`)).results.find((x) => x.segment === sid);
      if (!existing) throw new HttpError(409, 'There is no such override to remove'); // a no-op must not be logged or scored as a change
      await admin('DELETE', `/features/feature-segments/${existing.id}/`);
      desc = `removed override on ${a.feature} for segment "${a.segment}"`;
    } else throw new HttpError(400, 'Unknown action type');
    } catch (e) {
      if (e instanceof HttpError) throw e;
      // the override may exist even though its creation never answered (not after a refusal: that one is not ours)
      if (creatingFor && !createdFsg && !/-> 4dd/.test(String(e.message))) {
        const found = await this.fs.admin('GET', `/features/feature-segments/?environment=${c.envId}&feature=${fid}`).then((r) => r.results.find((x) => x.segment === creatingFor)).catch(() => null);
        if (found) createdFsg = found.id;
      }
      // a write may have succeeded even though its response was lost: read the real state before reporting anything
      const outcome = await this.reconcile(m, c, a, fid).catch(() => 'uncertain');
      if (createdFsg && outcome !== 'applied') await this.fs.admin('DELETE', `/features/feature-segments/${createdFsg}/`, undefined, { ok404: true }).catch(() => {}); // no half-made override
      run.log.push({ t: Date.now(), kind: 'sys', text: `Change ${outcome.toUpperCase()}: ${a.type} on ${a.feature} (Flagsmith write failed: ${String(e.message).slice(0, 120)})` });
      if (outcome === 'applied') { desc = `${a.type === 'set_flag' ? 'set' : 'override'} ${a.feature} = ${a.enabled ? 'ON' : 'OFF'}${a.segment ? ` for segment "${a.segment}"` : ' for EVERYONE'} (confirmed by reading Flagsmith after a failed response)`; }
      else throw new HttpError(502, outcome === 'uncertain' ? 'Flagsmith write failed and its state could not be confirmed. Check the console before retrying.' : 'Flagsmith write failed. Nothing was applied.');
    }

    const after = await this.snapshot(mId, true);
    run.actions += 1;
    calls.push(`POST /api/v1/identities/ (${m.population.length} identities re-evaluated)`);
    const action = { type: a.type, feature: a.feature, segment: a.segment, enabled: a.enabled };
    run.log.push({ t: Date.now(), kind: 'change', text: desc, approvedBy: a.approver || 'engineer', affectedBefore: before.affected, affectedAfter: after.affected, action, calls });
    await this.tick(mId);
    return { description: desc, affectedBefore: before.affected, affectedAfter: after.affected };
  }

  /** After a failed write, read what Flagsmith actually holds: 'applied' | 'not-applied' | 'uncertain' (never guess). */
  async reconcile(m, c, a, fid) {
    const states = (await this.fs.admin('GET', `/environments/${c.envKey}/featurestates/?feature=${fid}`)).results;
    if (a.type === 'set_flag') {
      const st = states.find((s) => !s.feature_segment && !s.identity);
      return st && st.enabled === !!a.enabled ? 'applied' : 'not-applied';
    }
    const fsegs = (await this.fs.admin('GET', `/features/feature-segments/?environment=${c.envId}&feature=${fid}`)).results;
    const fsg = fsegs.find((x) => x.segment === c.segmentIds[a.segment]);
    if (a.type === 'remove_override') return fsg ? 'not-applied' : 'applied';
    const st = fsg && (await this.segmentStates(c, fid)).find((s) => s.feature_segment === fsg.id);
    return st && st.enabled === !!a.enabled ? 'applied' : 'not-applied';
  }

  // ---------- simulation clock, health, verdict ----------
  async startNow(mId, player, requested) {
    const run = this.runs[mId];
    const variant = pickVariant(this.missions[mId], requested, this.lastVariant[mId]);
    await this.resetState(this.missions[mId]);
    await this.clearMarks(this.missions[mId], this.projects[mId]);
    this.lastVariant[mId] = variant;
    run.scenario = scenarioFor(this.missions[mId], (this.missions[mId].variants || []).find((v) => v.id === variant));
    Object.assign(run, { status: 'running', startedAt: Date.now(), resolvedAt: null, log: [{ t: Date.now(), kind: 'sys', text: 'Mission started. All changes are audited.' }], health: Object.fromEntries(this.missions[mId].systems.map((s) => [s.id, 100])), lastTick: Date.now(), result: null, actions: 0, hintsUsed: 0, player: player || null, token: Date.now() + ':' + Math.random() });
    delete this.cache[mId];
    const first = await this.snapshot(mId, true);
    run.initial = first.crew.map((x) => ({ id: x.id, traits: x.traits, flags: x.flags, failing: x.failing }));
    run.initialHits = Object.fromEntries(this.missions[mId].systems.map((s) => [s.id, first.crew.filter((x) => x.failures.some((f) => f.system === s.id)).length]));
    return this.state(mId);
  }

  async tick(mId) {
    const m = this.active(mId); const run = this.runs[mId];
    const snap = await this.snapshot(mId);
    const now = Date.now(); const dt = Math.min(5, (now - run.lastTick) / 1000); run.lastTick = now;
    if (run.status === 'running' || run.status === 'resolved') {
      for (const s of m.systems) {
        const hit = snap.crew.filter((x) => x.failures.some((f) => f.system === s.id)).length;
        if (hit > 0) run.health[s.id] = Math.max(0, run.health[s.id] - drainPerSecond(m, run, s.id, hit, snap.crew.length) * dt);
        else run.health[s.id] = Math.min(100, run.health[s.id] + 6 * dt);
      }
    }
    if (run.status === 'running') {
      const elapsed = (now - run.startedAt) / 1000;
      if (snap.affected === 0) await this.resolve(mId, snap, elapsed);
      else if (!m.practice && (elapsed >= m.timeLimitSec || Object.values(run.health).some((h) => h <= 0))) {
        run.status = 'failed'; run.resolvedAt = now;
        run.result = { grade: 'F', score: 0, text: m.debrief.F, affected: snap.affected };
      }
    }
    return snap;
  }

  async resolve(mId, snap, elapsed) {
    const m = this.active(mId); const run = this.runs[mId];
    if (run.resolving === run.token) return; // a poll and the change that fixed it can both get here
    const token = (run.resolving = run.token);
    // collateral: healthy crew who lost ANY mission benefit; unrelated: flags the mission never needed touched, per identity
    const lost = (x) => m.benefits.some((b) => !(x.flags[b.feature] && x.flags[b.feature].enabled));
    const collateral = snap.crew.filter((x) => !x.wouldFail && lost(x)).length;
    const touched = new Set([...m.failures.map((f) => f.feature), ...m.benefits.map((b) => b.feature)]);
    const unrelated = m.features.filter((f) => !touched.has(f.name)).reduce((n, f) => n + snap.crew.filter((x) => !!(x.flags[f.name] && x.flags[f.name].enabled) !== f.enabled).length, 0);
    const grade = collateral === 0 && unrelated === 0 ? 'S' : 'B';
    const score = Math.max(0, Math.round(1000 - collateral * 60 - unrelated * 20 - elapsed * 1.5 - Math.max(0, run.actions - 2) * 25 - run.hintsUsed * HINT_COST));
    // record it on the flag BEFORE the incident reads as resolved, so the report never appears without it
    const resolvedAt = Date.now();
    const marked = await this.markCause(m, this.use(mId), run);
    if (this.runs[mId] !== run || run.token !== token) return; // reset while Flagsmith was being written
    run.status = 'resolved'; run.resolvedAt = resolvedAt;
    run.result = { markedUnhealthy: marked, grade, score, collateral, unrelated, elapsedSec: Math.round(elapsed), actions: run.actions, hints: run.hintsUsed, text: m.debrief[grade], verifiedByFlagsmith: true };
    run.log.push({ t: Date.now(), kind: 'sys', text: `VERIFIED via Flagsmith: 0 crew affected, ${collateral} lost the upgrade needlessly${unrelated ? `, ${unrelated} unrelated flag evaluations changed` : ''}. Grade ${grade}.` });
  }

  hintsFor(m) {
    if (m.hints && m.hints.length) return m.hints;
    return [
      'Click an affected crew member, then a healthy one. Compare their traits.',
      'Read the segment rules in the console. Which rule matches ONLY the affected group?',
      `A segment override on "${m.solution.segment}" turns ${m.solution.feature} off just for them. No global rollback needed.`,
    ];
  }

  async hint(mId) {
    const m = this.active(mId); const run = this.runs[mId];
    const all = this.hintsFor(m);
    if (run.status !== 'running') return { hint: null, used: run.hintsUsed, total: all.length };
    if (run.hintsUsed < all.length) {
      run.hintsUsed += 1;
      run.log.push({ t: Date.now(), kind: 'sys', text: `HINT ${run.hintsUsed}/${all.length} (−${HINT_COST} pts): ${all[run.hintsUsed - 1]}` });
    }
    return { hint: all[Math.min(run.hintsUsed, all.length) - 1] || null, used: run.hintsUsed, total: all.length, cost: HINT_COST };
  }

  // Blast-radius ESTIMATE from the segment rule. Flagsmith remains the source of truth once applied
  // (a local estimate can differ, e.g. numeric edge cases), so the UI labels it as an estimate.
  preview(mId, a) {
    const m = this.active(mId);
    const snap = (this.cache[mId] && this.cache[mId].snapshot) || null;
    let affected;
    if (a.type === 'set_flag') affected = m.population;
    else {
      const seg = m.segments.find((x) => x.name === a.segment);
      affected = m.population.filter((p) => seg.conditions.every((c) => SEG_OPS[c.operator] && p.traits[c.property] !== undefined && SEG_OPS[c.operator](p.traits[c.property], c.value)));
    }
    if (!snap) return { estimate: true, available: false, scope: a.type === 'set_flag' ? 'everyone' : `segment "${a.segment}"`, count: affected.length, total: m.population.length, crew: [], rescues: null, collateral: null, breaks: null };
    // Predict each identity's outcome locally: only the targeted feature changes, only for identities in scope.
    const inScope = new Set(affected.map((p) => p.id));
    const rows = snap.crew.map((c) => {
      const flagOn = (name, id) => (name === a.feature && inScope.has(id)) ? a.enabled : !!(c.flags[name] && c.flags[name].enabled);
      const failsWith = (on) => m.failures.some((f) => f.whenEnabled === on(f.feature) && OPS[f.identity.op](c.traits[f.identity.trait], f.identity.value));
      const after = failsWith((n) => flagOn(n, c.id));
      const changed = inScope.has(c.id) && !!(c.flags[a.feature] && c.flags[a.feature].enabled) !== a.enabled;
      return { id: c.id, label: c.label, failing: c.failing, inScope: inScope.has(c.id), rescued: c.failing && !after, breaks: !c.failing && after, loses: changed && !c.failing && !after };
    });
    return {
      estimate: true, available: true, scope: a.type === 'set_flag' ? 'everyone' : `segment "${a.segment}"`,
      count: affected.length, total: m.population.length,
      crew: rows.filter((r) => r.inScope || r.rescued || r.breaks).map((r) => ({ id: r.id, label: r.label, failing: r.failing, rescued: r.rescued, breaks: r.breaks })),
      rescues: rows.filter((r) => r.rescued).length,
      collateral: rows.filter((r) => r.loses || r.breaks).length,
      breaks: rows.filter((r) => r.breaks).length,
    };
  }

  // Postmortem built ONLY from what was actually recorded in the audit log and verified result.
  postmortem(mId) {
    const m = this.active(mId); const run = this.runs[mId];
    const changes = run.log.filter((l) => l.kind === 'change');
    const t0 = run.startedAt || Date.now();
    const lines = [`# Postmortem: ${m.title}`, '', `**Environment:** ${mId} (self-hosted Flagsmith, training)`, `**Status:** ${run.status}${run.result ? ` — grade ${run.result.grade}, score ${run.result.score}` : ''}`, '', '## Timeline'];
    lines.push(`- T+0s mission started`);
    for (const c of changes) lines.push(`- T+${Math.round((c.t - t0) / 1000)}s approved by ${c.approvedBy}: ${c.text} (affected ${c.affectedBefore} → ${c.affectedAfter})`);
    if (run.result && run.result.verifiedByFlagsmith) lines.push(`- T+${run.result.elapsedSec}s verified via Flagsmith evaluation: 0 affected`);
    lines.push('', '## Root cause (from the mission definition)');
    for (const f of m.failures) lines.push(`- \`${f.feature}\` enabled for identities where \`${f.identity.trait} ${f.identity.op} ${f.identity.value}\`: ${f.effect}`);
    if (run.result) lines.push('', '## Assessment', run.result.text, `- Collateral (crew that lost the feature unnecessarily): ${run.result.collateral}`);
    lines.push('', '## Rollback', ...changes.map((c) => `- undo: ${c.text.replace(/^set |^override /, 'revert ')}`));
    return lines.join('\n') + '\n';
  }

  /** Flight recorder: a portable incident record. Everything here was observed from Flagsmith or logged by the server. */
  async recorder(mId) {
    const m = this.active(mId); const run = this.runs[mId];
    const snap = await this.snapshot(mId, true);
    const slim = (crew) => crew.map((x) => ({ id: x.id, traits: x.traits, failing: x.failing, flags: Object.fromEntries(Object.entries(x.flags).map(([k, f]) => [k, { enabled: f.enabled, reason: f.reason }])) }));
    return {
      schema: 'ship-happens/flight-recorder@1',
      note: 'Evaluations come from live self-hosted Flagsmith. Changes are the audited approvals. Nothing here is cryptographically signed.',
      mission: { id: m.id, title: m.title }, status: run.status,
      initialEvaluations: slim(run.initial || []),
      changes: run.log.filter((l) => l.kind === 'change').map((l) => ({ at: new Date(l.t).toISOString(), description: l.text, approvedBy: l.approvedBy, affectedBefore: l.affectedBefore, affectedAfter: l.affectedAfter })),
      finalEvaluations: slim(snap.crew),
      result: run.result ? { grade: run.result.grade, score: run.result.score, collateral: run.result.collateral, unrelated: run.result.unrelated, verifiedByFlagsmith: !!run.result.verifiedByFlagsmith } : null,
      log: run.log.map((l) => ({ at: new Date(l.t).toISOString(), kind: l.kind, text: l.text })),
    };
  }

  async state(mId) {
    const m = this.active(mId); const run = this.runs[mId];
    const snap = await this.tick(mId);
    const elapsed = run.startedAt ? ((run.resolvedAt || Date.now()) - run.startedAt) / 1000 : 0;
    const systems = m.systems.map((s) => {
      const h = Math.round(run.health[s.id]);
      const hit = snap.crew.some((x) => x.failures.some((f) => f.system === s.id));
      return { id: s.id, label: s.label, health: h, status: hit ? (h < 40 ? 'CRITICAL' : 'DEGRADED') : (h < 100 ? 'RECOVERING' : 'NOMINAL') };
    });
    return {
      mission: { id: m.id, title: m.title, ship: m.ship, scene: m.scene || 'space', briefing: m.briefing, timeLimitSec: m.timeLimitSec, practice: !!m.practice },
      takeaway: run.result ? m.takeaway || null : null,
      status: run.status, elapsed: Math.round(elapsed), remaining: Math.max(0, m.timeLimitSec - Math.round(elapsed)),
      systems, crew: snap.crew.map((x) => ({ id: x.id, label: x.label, traits: x.traits, flags: x.flags, failing: x.failing, protected: x.protected, failures: x.failures })),
      affected: snap.affected, total: snap.crew.length, hints: { used: run.hintsUsed, total: this.hintsFor(m).length, cost: HINT_COST }, log: run.log.slice(-30),
      result: run.result && { ...run.result, cause: m.failures.map((f) => ({ feature: f.feature, rule: `${f.identity.trait} ${OP_TEXT[f.identity.op]} ${f.identity.value}`, effect: f.effect })), solution: m.solution },
    };
  }
}

module.exports = { validateMission, scenarioFor, pickVariant, Engine, PROJECT_NAME };
