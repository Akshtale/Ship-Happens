'use strict';
// What Flagsmith itself knows about "what changed?" and "what is already known to be broken?". These are shown to the
// person deciding. They do not change which flag the investigator picks; they can confirm it or cast doubt on it.
const { currentHealth } = require('../server/feature-health');

/** An optional read: not every plan, version or key allows it, and the investigation works without it. */
const optional = async (promise) => { try { return await promise; } catch (e) { if ([400, 401, 403, 404].includes(e.status)) return null; throw e; } };

async function gatherSignals(client, environment) {
  const [states, events, audit] = await Promise.all([
    optional(client.all(`/environments/${client.config.envKey}/featurestates/`)),
    optional(client.admin('GET', `/projects/${environment.project}/feature-health/events/`)),
    optional(client.admin('GET', `/audit/?project=${environment.project}&page_size=50`)),
  ]);
  const changed = new Map();
  for (const s of states || []) if (!s.feature_segment && !s.identity && s.updated_at) changed.set(s.feature, s.updated_at);
  return {
    changed,
    unhealthy: currentHealth(Array.isArray(events) ? events : (events && events.results) || [], environment.id),
    // free plans answer with an empty list even though Flagsmith records the history
    audit: ((audit && audit.results) || []).map((a) => ({ at: a.created_date, text: String(a.log || '').slice(0, 160), environment: a.environment && a.environment.id })),
  };
}

const HOUR = 3600 * 1000;

function age(iso, now) {
  const ms = now - Date.parse(iso);
  if (!Number.isFinite(ms)) return 'unknown';
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / 60000))} min ago`;
  return ms < 48 * HOUR ? `${Math.round(ms / HOUR)} h ago` : `${Math.round(ms / (24 * HOUR))} days ago`;
}

/** Pure: a timeline of the candidate flags, plus anything in it that supports or questions the proposal. */
function describeSignals({ changed, unhealthy, audit }, candidates, proposal, environmentId, now = Date.now()) {
  const timeline = candidates.map((f) => ({
    feature: f.name,
    changedAt: changed.get(f.id) || null,
    changed: changed.get(f.id) ? age(changed.get(f.id), now) : null,
    unhealthy: unhealthy.get(f.id) || null,
    audit: audit.filter((a) => (!a.environment || a.environment === environmentId) && new RegExp(`(^|[^\\w-])${f.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`).test(a.text)).slice(0, 3).map((a) => `${age(a.at, now)}: ${a.text}`),
  })).sort((a, b) => String(b.changedAt || '').localeCompare(String(a.changedAt || '')));

  const warnings = [];
  const supports = [];
  const sick = timeline.filter((t) => t.unhealthy);
  if (proposal) {
    const mine = timeline.find((t) => t.feature === proposal.feature);
    if (mine && mine.unhealthy) supports.push(`Flagsmith Feature Health already marks ${mine.feature} unhealthy (${mine.unhealthy.reason || 'no reason given'}).`);
    const others = sick.filter((t) => t.feature !== proposal.feature);
    if (others.length) warnings.push(`Flagsmith Feature Health marks ${others.map((t) => `${t.feature} (${t.unhealthy.reason || 'no reason'})`).join(', ')} unhealthy, which is not the proposed flag. Check that first.`);
    const fresh = timeline.filter((t) => t.feature !== proposal.feature && t.changedAt && now - Date.parse(t.changedAt) < 24 * HOUR);
    if (mine && mine.changedAt && now - Date.parse(mine.changedAt) > 7 * 24 * HOUR && fresh.length) warnings.push(`${proposal.feature} was last changed in Flagsmith ${mine.changed}, but ${fresh.map((t) => `${t.feature} (${t.changed})`).join(', ')} changed within a day. If the errors are new, look at what changed. A code deploy can also break an unchanged flag.`);
  }
  return { timeline, warnings, supports };
}

module.exports = { gatherSignals, describeSignals, age };
