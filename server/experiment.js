'use strict';
// Track 01 — a real Flagsmith experiment, end to end, on self-hosted Flagsmith:
//   multivariate flag  ->  identity gets a variant  ->  $flag_exposure + conversion events
//   ->  events stored in Flagsmith's own database  ->  Flagsmith computes the results.
// The bridge acts as the server-side SDK. Nothing here computes statistics: Flagsmith does.

const MISSION = 'oxygen-crisis';
const FEATURE = 'briefing_style';
const VARIANT = 'coach';      // next-step guide + the relevant panel spotlighted + why each step matters
const CONTROL = 'control';    // the plain next-step guide
const EVENTS = ['diagnosed', 'resolved'];
const HYPOTHESIS = 'Players whose next-step guide also spotlights the relevant panel and explains why are more likely to diagnose the failing crew (inspect an affected crew member) than players with the plain guide.';

class Experiment {
  constructor(engine) {
    this.engine = engine;
    this.ready = false;
    this.error = null;
    this.experimentId = null;
    this.seen = new Set();                       // dedupe: exposure/conversion once per player
    this.tally = { real: { control: 0, coach: 0 }, simulated: { control: 0, coach: 0 } };
  }

  get fs() { return this.engine.fs; }
  get ctx() { return this.engine.projects[MISSION]; }

  async init() {
    try { await this.setup(); this.ready = true; } catch (e) {
      this.error = e.message;
      console.error('Experiment setup failed (the game still works):', e.message);
    }
  }

  async setup() {
    const { projectId, envKey } = this.ctx;
    const A = (...a) => this.fs.admin(...a);

    // 1. multivariate flag: control value + one 50% option
    const list = (await A('GET', `/projects/${projectId}/features/?page_size=200`)).results;
    let feature = list.find((f) => f.name === FEATURE);
    if (!feature) {
      feature = await A('POST', `/projects/${projectId}/features/`, {
        name: FEATURE, type: 'MULTIVARIATE', initial_value: CONTROL, default_enabled: true,
        description: 'Experiment: do spotlights and explanations in the next-step guide help players diagnose?',
        // `key` is the stable variant id Flagsmith matches $flag_exposure values against (without it the UI shows "Variant_1" with no data)
        multivariate_options: [{ type: 'unicode', string_value: VARIANT, key: VARIANT, default_percentage_allocation: 50 }],
      });
    }
    this.featureId = feature.id;
    // repair installs created before the option had a key
    for (const o of feature.multivariate_options || []) {
      if (o.string_value === VARIANT && o.key !== VARIANT) {
        // PUT, not PATCH: partial updates of mv-options hit a server-side KeyError in Flagsmith 2.295.2
        await A('PUT', `/projects/${projectId}/features/${feature.id}/mv-options/${o.id}/`, { type: 'unicode', string_value: VARIANT, key: VARIANT, default_percentage_allocation: 50, feature: feature.id });
      }
    }

    // 2. store experiment events in Flagsmith's own database (self-hosted PostgreSQL)
    const wh = await A('GET', `/environments/${envKey}/warehouse-connections/`);
    if (!(Array.isArray(wh) ? wh : wh.results || []).length) {
      await A('POST', `/environments/${envKey}/warehouse-connections/`, { name: 'Flagsmith database', warehouse_type: 'postgres', config: { source: 'flagsmith_database' } });
    }

    // 3. metrics (conversion = event happened at least once for the identity)
    const have = await A('GET', `/environments/${envKey}/experiment-metrics/`);
    const metrics = Array.isArray(have) ? have : have.results || [];
    const metricIds = [];
    for (const event of EVENTS) {
      let m = metrics.find((x) => x.name === event);
      if (!m) {
        m = await A('POST', `/environments/${envKey}/experiment-metrics/`, {
          name: event, description: event === 'diagnosed' ? 'Player inspected a crew member who is actually affected' : 'Player resolved the incident',
          aggregation: 'occurrence', direction: 'up', definition: { version: 1, event },
        });
      }
      metricIds.push(m.id);
    }

    // 4. the experiment itself
    const exps = await A('GET', `/environments/${envKey}/experiments/`);
    let exp = (Array.isArray(exps) ? exps : exps.results || []).find((e) => (e.feature && typeof e.feature === 'object' ? e.feature.id : e.feature) === this.featureId && e.status !== 'completed');
    if (!exp) {
      exp = await A('POST', `/environments/${envKey}/experiments/`, {
        feature: this.featureId, name: 'Guide with spotlight and reasons vs plain guide', hypothesis: HYPOTHESIS,
        metrics: metricIds.map((metric) => ({ metric, expected_direction: 'increase' })),
        // 100% of identities take part; a 50/50 split between control and the coach variant
        experiment_rollout: {
          enabled: true, rollout_percentage: 100,
          feature_state_value: { type: 'string', value: CONTROL },
          multivariate_feature_state_values: feature.multivariate_options.map((o) => ({ multivariate_feature_option: o.id, percentage_allocation: 50 })),
        },
      });
    }
    this.experimentId = exp.id;
    if (exp.status === 'created') await A('POST', `/environments/${envKey}/experiments/${exp.id}/start/`, {});
  }

  /** Ask Flagsmith which variant this player gets, and record the exposure. */
  async assign(player, { simulated = false } = {}) {
    if (!this.ready) return { variant: CONTROL, experiment: false };
    if (!player) return { variant: CONTROL, experiment: false };
    const flags = await this.fs.evaluateIdentity(this.ctx.envKey, player, {});
    const variant = flags[FEATURE] && flags[FEATURE].value === VARIANT ? VARIANT : CONTROL;
    this.variants = this.variants || new Map();
    if (this.variants.has(player)) return { variant: this.variants.get(player), experiment: true };
    // delivered only counts once Flagsmith accepted the event; a failed send can be retried by the next assign
    const sent = await this.once('exp:' + player, () => this.fs.sendEvents(this.ctx.envKey, [{ event: '$flag_exposure', feature_name: FEATURE, identifier: player, timestamp: Date.now(), value: variant, metadata: { simulated } }]));
    if (sent === 'duplicate') return { variant: this.variants.get(player) || variant, experiment: true };
    this.tally[simulated ? 'simulated' : 'real'][variant] += 1;
    this.variants.set(player, variant);
    return { variant, experiment: true };
  }

  /** Run `send` at most once per key: concurrent callers wait, failures are not remembered, successes are. */
  async once(key, send) {
    this.inflight = this.inflight || new Map();
    if (this.seen.has(key)) return 'duplicate';
    if (this.inflight.has(key)) { await this.inflight.get(key).catch(() => {}); return this.seen.has(key) ? 'duplicate' : this.once(key, send); }
    const p = Promise.resolve().then(send);
    this.inflight.set(key, p);
    try { await p; this.seen.add(key); return 'sent'; } finally { this.inflight.delete(key); }
  }

  /** Record a conversion event once per player (only for players who were exposed). */
  async record(player, event) {
    if (!this.ready || !EVENTS.includes(event)) return { accepted: false, reason: 'unavailable' };
    // exposure lives in this process's memory: after a restart the caller must re-assign (first exposure wins in Flagsmith)
    if (!this.variants || !this.variants.has(player)) return { accepted: false, reason: 'not-exposed' };
    const r = await this.once(event + ':' + player, () => this.fs.sendEvents(this.ctx.envKey, [{ event, feature_name: FEATURE, identifier: player, timestamp: Date.now() }]));
    return r === 'duplicate' ? { accepted: false, duplicate: true } : { accepted: true };
  }

  /** Flagsmith's own computed results (never computed here). */
  async report() {
    if (!this.ready) return { ready: false, error: this.error };
    const { envKey } = this.ctx;
    const base = `/environments/${envKey}/experiments/${this.experimentId}`;
    const A = (...a) => this.fs.admin(...a);
    const [experiment, exposures, results] = await Promise.all([A('GET', base + '/'), A('GET', base + '/exposures/', undefined, { ok404: true }), A('GET', base + '/results/', undefined, { ok404: true })]);
    return { ready: true, experiment, exposures, results, local: this.tally, note: 'Statistics are computed by Flagsmith. "simulated" players are scripted bots, clearly labelled in event metadata.' };
  }

  async refresh() {
    const base = `/environments/${this.ctx.envKey}/experiments/${this.experimentId}`;
    await this.fs.admin('POST', base + '/exposures/refresh/', {}).catch(() => {});
    await this.fs.admin('POST', base + '/results/refresh/', {}).catch(() => {});
  }
}

module.exports = { Experiment, MISSION, FEATURE };
