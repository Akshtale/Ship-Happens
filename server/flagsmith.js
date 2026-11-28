// Thin Flagsmith client (zero deps). Admin API for management, Edge/SDK API for evaluation.
const BASE = (process.env.FLAGSMITH_URL || 'http://localhost:8000').replace(/\/$/, '');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'captain@ship.happens';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Str0ng-Passw0rd!';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A reset keep-alive socket can fail AFTER the server committed the request, so only repeat requests that are safe to repeat:
// everything except POST, plus POSTs the caller marks idempotent (identity evaluation, events: first exposure wins).
async function http(method, path, { body, headers = {}, ok404 = false, retry = method !== 'POST' } = {}) {
  let res;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(BASE + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
      break;
    } catch (e) { // keep-alive sockets get reset by the Flagsmith container now and then
      if (!retry || attempt >= 3) throw e;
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

// Flagsmith coerces a segment condition's value to the TRAIT's JSON type: `4` (int) vs `LESS_THAN 4.2` never matches
// (int("4.2") fails), while `4.0` (float) does. JSON.stringify(4.0) is "4", so a whole-number trait that a scenario
// compares against a fractional threshold must be written with an explicit ".0".
// random per process, so no trait value can collide with (or forge) the marker
const FLOAT_MARK = '__f_' + require('crypto').randomBytes(12).toString('hex') + '__';
function serializeIdentity(identifier, traits, floatProps = new Set()) {
  const marked = Object.entries(traits).map(([k, v]) => ({ trait_key: k, trait_value: floatProps.has(k) && Number.isInteger(v) ? FLOAT_MARK + v : v }));
  return JSON.stringify({ identifier, traits: marked }).replace(new RegExp(`"${FLOAT_MARK}(-?\\d+)"`, 'g'), '$1.0');
}

class Flagsmith {
  constructor() { this.token = null; }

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
    } catch (e) {
      // register only when the account genuinely does not exist yet (bad credentials answer 400/401), never during an outage
      if (!/-> (400|401)\b/.test(String(e.message))) throw e;
    }
    const r = await http('POST', '/api/v1/auth/users/', {
      body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, re_password: ADMIN_PASSWORD, first_name: 'Chief', last_name: 'Engineer' },
    });
    this.token = r.key;
  }

  admin(method, path, body, opts = {}) {
    return http(method, '/api/v1' + path, { body, headers: { Authorization: 'Token ' + this.token }, ...opts });
  }

  // ---- SDK-side (client) evaluation: this is what the simulated ship's crew "runs" ----
  async evaluateIdentity(envKey, identifier, traits, floatProps) {
    const r = await http('POST', '/api/v1/identities/', {
      headers: { 'X-Environment-Key': envKey },
      retry: true, // read-only evaluation (identity upsert is idempotent)
      body: serializeIdentity(identifier, traits, floatProps),
    });
    const flags = {};
    for (const f of r.flags) {
      flags[f.feature.name] = { enabled: f.enabled, value: f.feature_state_value, reason: f.reason || 'STATIC', variant: f.variant || null };
    }
    return flags;
  }

  // Server-side SDK event ingestion (experiments). Same path the Flagsmith ingestion server uses.
  sendEvents(envKey, events) {
    return http('POST', '/api/v1/events', { headers: { 'X-Environment-Key': envKey }, body: { events }, retry: true });
  }
}

module.exports = { Flagsmith, serializeIdentity, BASE, sleep };
