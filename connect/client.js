'use strict';
// A client for YOUR Flagsmith (hosted or self-hosted), using only its public Admin and SDK APIs.
const { serializeIdentity } = require('../server/flagsmith');

const CLOUD_API = 'https://api.flagsmith.com';
const CLOUD_SDK = 'https://edge.api.flagsmith.com';

const clean = (url) => String(url || '').replace(/\/+$/, '').replace(/\/api\/v1$/, '');

function configFrom(env) {
  const api = clean(env.FLAGSMITH_API_URL || CLOUD_API);
  const sdk = clean(env.FLAGSMITH_SDK_API_URL || (api === CLOUD_API ? CLOUD_SDK : api));
  const missing = [];
  if (!env.FLAGSMITH_ENVIRONMENT_KEY) missing.push('FLAGSMITH_ENVIRONMENT_KEY (the environment’s client-side or server-side SDK key)');
  if (!env.FLAGSMITH_API_KEY && !env.FLAGSMITH_API_TOKEN) missing.push('FLAGSMITH_API_KEY (an organisation API key) or FLAGSMITH_API_TOKEN (your account token)');
  if (missing.length) throw new Error(`not configured. Set:\n  ${missing.join('\n  ')}\nSee connect/README.md.`);
  for (const [name, url] of [['FLAGSMITH_API_URL', api], ['FLAGSMITH_SDK_API_URL', sdk]]) {
    const u = new URL(url);
    const local = ['localhost', '127.0.0.1', '[::1]', 'host.docker.internal'].includes(u.hostname);
    if (u.protocol !== 'https:' && !local && env.FLAGSMITH_ALLOW_HTTP !== '1') throw new Error(`${name} is plain http to ${u.hostname}, which would send your key unencrypted. Use https, or set FLAGSMITH_ALLOW_HTTP=1 on a network you trust.`);
  }
  return { api, sdk, envKey: env.FLAGSMITH_ENVIRONMENT_KEY, auth: env.FLAGSMITH_API_KEY ? `Api-Key ${env.FLAGSMITH_API_KEY}` : `Token ${env.FLAGSMITH_API_TOKEN}` };
}

class Client {
  constructor(config) { this.config = config; }

  /** `retry` marks a request that is safe to send twice. Writes never are: one may have landed before the line dropped. */
  async request(base, method, path, { body, headers, ok404 = false, retry = method === 'GET' } = {}) {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        // redirects are refused so a key can never be forwarded to another address
        res = await fetch(`${base}/api/v1${path}`, { method, redirect: 'error', signal: AbortSignal.timeout(20000), headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
      } catch (e) {
        // Flagsmith now and then resets a kept-alive connection; the next one works
        if (retry && attempt < 3) { await new Promise((r) => setTimeout(r, 150 * (attempt + 1))); continue; }
        throw new Error(`cannot reach ${new URL(base).host} (${(e.cause && e.cause.code) || e.name})`);
      }
      if (res.status === 429 && attempt < 4) { await new Promise((r) => setTimeout(r, 1000 * (Number(res.headers.get('retry-after')) || attempt + 1))); continue; }
      const text = await res.text();
      if (ok404 && res.status === 404) return null;
      if (!res.ok) {
        const hint = res.status === 401 || res.status === 403 ? ' Check the key and that it has access to this project.' : '';
        throw Object.assign(new Error(`Flagsmith answered ${res.status} to ${method} ${path.split('?')[0]}: ${text.slice(0, 200)}${hint}`), { status: res.status });
      }
      if (!text) return null;
      try { return JSON.parse(text); } catch { throw new Error(`${new URL(base).host} did not answer with JSON. Is this a Flagsmith API address?`); }
    }
  }

  admin(method, path, body, options = {}) { return this.request(this.config.api, method, path, { body, headers: { Authorization: this.config.auth }, ...options }); }

  /** Every item of a paginated list. Pages are requested by number, never by following a URL from the response. */
  async all(path) {
    const out = [];
    for (let page = 1; page <= 50; page++) {
      const data = await this.admin('GET', `${path}${path.includes('?') ? '&' : '?'}page=${page}&page_size=100`);
      if (Array.isArray(data)) return data;
      out.push(...data.results);
      if (!data.next) return out;
    }
    throw new Error(`more than 5,000 results from ${path.split('?')[0]}`);
  }

  environment() { return this.admin('GET', `/environments/${this.config.envKey}/`); }

  /** What one identity gets. `transient` asks Flagsmith not to store the identity or these traits. */
  async evaluate(id, traits = {}, floats = new Set()) {
    const body = `{"transient":true,${serializeIdentity(id, traits, floats).slice(1)}`;
    // a transient lookup stores nothing, so although it is a POST it is a read
    const r = await this.request(this.config.sdk, 'POST', '/identities/', { body, headers: { 'X-Environment-Key': this.config.envKey }, retry: true });
    const flags = {};
    for (const f of r.flags) flags[f.feature.name] = { enabled: f.enabled, value: f.feature_state_value, reason: f.reason || null };
    const merged = {};
    for (const t of r.traits || []) merged[t.trait_key] = t.trait_value;
    return { flags, traits: { ...merged, ...traits } };
  }

  async identityExists(id) {
    const found = await this.all(`/environments/${this.config.envKey}/identities/?q=${encodeURIComponent(`"${id}"`)}`).catch((e) => (e.status === 404 ? this.all(`/environments/${this.config.envKey}/edge-identities/?q=${encodeURIComponent(`"${id}"`)}`) : Promise.reject(e)));
    return found.some((i) => i.identifier === id);
  }
}

module.exports = { Client, configFrom };
