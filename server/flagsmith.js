// Thin Flagsmith client (zero deps). Admin API for management, Edge/SDK API for evaluation.
const BASE = (process.env.FLAGSMITH_URL || 'http://localhost:8000').replace(/\/$/, '');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'captain@ship.happens';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Str0ng-Passw0rd!';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function http(method, path, { body, headers = {}, ok404 = false } = {}) {
  let res;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(BASE + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      break;
    } catch (e) { // keep-alive sockets get reset by the Flagsmith container now and then
      if (attempt >= 3) throw e;
      await sleep(150 * (attempt + 1));
    }
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok && !(ok404 && res.status === 404)) {
    throw new Error(`${method} ${path} -> ${res.status} ${typeof data === 'string' ? data.slice(0, 200) : JSON.stringify(data)}`);
  }
  return data;
}

class Flagsmith {
  constructor() { this.token = null; this.envKey = null; this.envId = null; this.projectId = null; }

  async waitUntilReady(timeoutMs = 180000) {
    const t0 = Date.now();
    for (;;) {
      try {
        const r = await fetch(BASE + '/health/liveness');
        if (r.ok) return;
      } catch { /* not up yet */ }
      if (Date.now() - t0 > timeoutMs) throw new Error('Flagsmith did not become ready at ' + BASE);
      await sleep(2000);
    }
  }

  async login() {
    try {
      const r = await http('POST', '/api/v1/auth/login/', { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
      this.token = r.key; return;
    } catch { /* first boot: register */ }
    const r = await http('POST', '/api/v1/auth/users/', {
      body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, re_password: ADMIN_PASSWORD, first_name: 'Chief', last_name: 'Engineer' },
    });
    this.token = r.key;
  }

  admin(method, path, body, opts = {}) {
    return http(method, '/api/v1' + path, { body, headers: { Authorization: 'Token ' + this.token }, ...opts });
  }

  // ---- SDK-side (client) evaluation: this is what the simulated ship's crew "runs" ----
  async evaluateIdentity(identifier, traits) {
    const r = await http('POST', '/api/v1/identities/', {
      headers: { 'X-Environment-Key': this.envKey },
      body: { identifier, traits: Object.entries(traits).map(([k, v]) => ({ trait_key: k, trait_value: v })) },
    });
    const flags = {};
    for (const f of r.flags) {
      flags[f.feature.name] = { enabled: f.enabled, value: f.feature_state_value, reason: f.reason || 'STATIC', variant: f.variant || null };
    }
    return flags;
  }

  async environmentFlags() {
    const r = await http('GET', '/api/v1/flags/', { headers: { 'X-Environment-Key': this.envKey } });
    const flags = {};
    for (const f of r) flags[f.feature.name] = { enabled: f.enabled, value: f.feature_state_value };
    return flags;
  }
}

module.exports = { Flagsmith, BASE, sleep };
