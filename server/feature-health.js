'use strict';
// Flagsmith Feature Health: its own way of saying "this release is hurting" on the flag itself. A provider gives a
// webhook URL; an event posted there marks the feature unhealthy (Flagsmith tags it) or healthy again, with a reason.
// Monitoring tools such as Grafana feed the same mechanism, and Ship Happens both reads and writes it.

const HOOK_PATH = '/api/v1/feature-health/';

/**
 * The webhook URL is a secret that came from configuration or from Flagsmith. It is used only for its path, on the
 * Flagsmith address already trusted with the API key, so a wrong URL can never send incident details elsewhere.
 */
function hookTarget(webhookUrl, apiBase) {
  let url;
  try { url = new URL(webhookUrl); } catch { throw new Error('the Feature Health webhook is not a URL'); }
  if (!url.pathname.startsWith(HOOK_PATH)) throw new Error(`the Feature Health webhook should point to ${HOOK_PATH}…`);
  return apiBase.replace(/\/+$/, '') + url.pathname;
}

async function sendHealth(target, { environment, feature, healthy, title, text }) {
  const res = await fetch(target, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ environment, feature, status: healthy ? 'healthy' : 'unhealthy', reason: { text_blocks: [{ title: String(title).slice(0, 100), text: String(text).slice(0, 500) }], url_blocks: [] } }),
  });
  if (!res.ok) throw new Error(`Flagsmith Feature Health answered ${res.status}`);
}

/** The latest event per feature for one environment (an event without an environment applies to all). */
function currentHealth(events, environmentId) {
  const latest = new Map();
  for (const e of [...events].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) {
    if (e.environment && e.environment !== environmentId) continue;
    latest.set(e.feature, e);
  }
  return new Map([...latest].filter(([, e]) => e.type === 'UNHEALTHY').map(([feature, e]) => [feature, {
    since: e.created_at,
    reason: ((e.reason && e.reason.text_blocks) || []).map((b) => [b.title, b.text].filter(Boolean).join(': ')).join('; ').slice(0, 300),
    source: e.provider_name || null,
  }]));
}

module.exports = { hookTarget, sendHealth, currentHealth };
