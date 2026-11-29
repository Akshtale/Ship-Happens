'use strict';
// Drop this file into a Node.js backend. Tell it which requests worked and which failed; it keeps a bounded sample
// and produces the report that connect/triage.js reads. No dependencies, no network calls, nothing written by itself.
//
//   const incidents = require('./collector').createCollector();
//   incidents.ok(user.id, { plan: user.plan, app_version: 4.8 });
//   incidents.fail(user.id, { plan: user.plan, app_version: 3.9 }, err.message);
//   fs.writeFileSync('incident.json', JSON.stringify(incidents.report(), null, 2));
//
// Pass the SAME identifier and trait names your app gives Flagsmith. Do not pass secrets or personal data as traits:
// they end up in the report, and in the prompt if you use a model.

function createCollector({ maxFailing = 100, maxHealthy = 200, windowMs = 30 * 60 * 1000, scrub = defaultScrub, now = Date.now } = {}) {
  const failing = new Map();
  const healthy = new Map();
  const keep = (map, max, id, row) => {
    map.delete(id);
    map.set(id, row);
    if (map.size > max) map.delete(map.keys().next().value); // oldest first
  };
  return {
    ok(id, traits = {}) {
      if (!failing.has(String(id))) keep(healthy, maxHealthy, String(id), { traits: { ...traits }, at: now() });
    },
    fail(id, traits = {}, error = '') {
      healthy.delete(String(id)); // one failure means this user is not a healthy example
      keep(failing, maxFailing, String(id), { traits: { ...traits }, error: scrub(String(error)).slice(0, 300), at: now() });
    },
    report() {
      const since = now() - windowMs;
      const rows = (map) => [...map].filter(([, r]) => r.at >= since).map(([id, { at, ...r }]) => ({ id, ...r }));
      return { affected: rows(failing), healthy: rows(healthy) };
    },
    clear() { failing.clear(); healthy.clear(); },
  };
}

/** Removes the usual personal data and credentials from error texts. Extend it for your own formats. */
function defaultScrub(text) {
  return text
    .replace(/\b(bearer|token|api[_-]?key|password|secret)(["'\s:=]+)[^\s"',;]+/gi, '$1$2[removed]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[jwt]')
    .replace(/\b\d{12,19}\b/g, '[number]');
}

module.exports = { createCollector, defaultScrub };
