'use strict';
// Which language model, if any, the app uses. Nothing about a particular model is built in.
//
// Servers: the one in AGENT_BASE_URL, if set. Otherwise the usual local servers are looked for at fixed addresses on
// this machine. The browser can only pick among servers found here and the models they list; it can never supply an
// address, so it cannot make the server call somewhere else, and an API key only goes to AGENT_BASE_URL.
const llm = require('./llm-agent');
const { isPrivateHost } = require('./net');

const LOCAL = [
  { id: 'ollama', name: 'Ollama', port: 11434 },
  { id: 'lmstudio', name: 'LM Studio', port: 1234 },
  { id: 'llamacpp', name: 'llama.cpp server', port: 8080 },
];
const HOSTS = ['host.docker.internal', '127.0.0.1']; // from inside Docker, then directly
const PROBE_MS = 1500;
const CACHE_MS = 10000;

const trim = (url) => String(url || '').replace(/\/+$/, '');

function candidates(env) {
  const configured = trim(env.AGENT_BASE_URL);
  if (configured) {
    let url = null;
    try { url = new URL(configured); } catch { /* reported below */ }
    if (!url || !/^https?:$/.test(url.protocol)) return [[{ id: 'configured', name: 'Configured server', base: '', key: '', remote: true, invalid: 'AGENT_BASE_URL is not a valid http(s) URL' }]];
    return [[{ id: 'configured', name: `Configured server (${url.host})`, base: configured, key: env.AGENT_API_KEY || '', remote: !isPrivateHost(url.hostname) }]];
  }
  return LOCAL.map((p) => HOSTS.map((host) => ({ id: p.id, name: p.name, base: `http://${host}:${p.port}/v1`, key: '', remote: false })));
}

async function getJson(url, key, fetcher) {
  const res = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(PROBE_MS), headers: key ? { Authorization: `Bearer ${key}` } : {} });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  return res.json();
}

/** The models one server offers. Ollama also says which of them can call tools, which the incident agent needs. */
async function listModels(server, fetcher) {
  const data = await getJson(`${server.base}/models`, server.key, fetcher);
  if (!data || !Array.isArray(data.data)) throw new Error('did not list any models');
  const tools = new Map();
  try {
    const tags = await getJson(`${server.base.replace(/\/v1$/, '')}/api/tags`, server.key, fetcher);
    for (const m of tags.models || []) if (Array.isArray(m.capabilities)) tools.set(m.name, m.capabilities.includes('tools'));
  } catch { /* not Ollama: tool support is simply unknown */ }
  return data.data.map((m) => String(m.id)).filter(Boolean).slice(0, 200).sort().map((id) => ({ id, tools: tools.has(id) ? tools.get(id) : null }));
}

class Models {
  constructor(env = process.env, fetcher = fetch) {
    this.env = env;
    this.fetcher = fetcher;
    this.chosen = undefined; // undefined: not chosen yet (AGENT_MODEL applies); null: no model
    this.cache = { at: 0, found: [] };
  }

  /** Servers that answered, with their models. For each local server the first address that answers wins. */
  async discover(fresh = false) {
    if (!fresh && Date.now() - this.cache.at < CACHE_MS) return this.cache.found;
    const results = await Promise.all(candidates(this.env).map(async (addresses) => {
      if (addresses[0].invalid) return { ...addresses[0], models: [], error: addresses[0].invalid };
      const tries = await Promise.allSettled(addresses.map(async (server) => ({ ...server, models: await listModels(server, this.fetcher) })));
      const ok = tries.find((t) => t.status === 'fulfilled');
      return ok ? ok.value : addresses[0].id === 'configured' ? { ...addresses[0], models: [], error: String(tries[0].reason.message || 'cannot be reached') } : null;
    }));
    this.cache = { at: Date.now(), found: results.filter(Boolean) };
    return this.cache.found;
  }

  /** Choose a model that a found server really offers, or null for no model. */
  async choose(provider, model) {
    if (model === null) { this.chosen = null; return null; }
    const server = (await this.discover()).find((s) => s.id === provider);
    if (!server || !server.models.some((m) => m.id === model)) throw Object.assign(new Error('that server does not offer that model'), { code: 'UNKNOWN_MODEL' });
    this.chosen = { provider, model };
    return this.chosen;
  }

  /** The configuration to call the model with, or null when no model is in use. */
  async current() {
    if (this.chosen === null) return null;
    if (this.chosen === undefined && !this.env.AGENT_MODEL) return null;
    const servers = await this.discover();
    // AGENT_MODEL is honoured even if the server cannot list it, so the failure is reported where the model is used
    const wanted = this.chosen || { provider: (servers.find((s) => s.models.some((m) => m.id === this.env.AGENT_MODEL)) || servers[0] || candidates(this.env)[0][0]).id, model: this.env.AGENT_MODEL };
    const server = servers.find((s) => s.id === wanted.provider) || candidates(this.env).flat().find((s) => s.id === wanted.provider);
    if (!server || server.invalid) return null;
    return { ...llm.settings(this.env, !server.remote), base: server.base, key: server.key, model: wanted.model, provider: server.id };
  }

  /** What the browser may see: names and model lists. Never an address with a path, and never a key. */
  async describe(fresh = false) {
    const servers = await this.discover(fresh);
    const cfg = await this.current();
    return {
      current: cfg ? { provider: cfg.provider, model: cfg.model } : null,
      configured: !!trim(this.env.AGENT_BASE_URL),
      servers: servers.map((s) => ({ id: s.id, name: s.name, remote: s.remote, error: s.error || null, models: s.models })),
    };
  }
}

module.exports = { Models };
