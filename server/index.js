'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream');
const { Engine } = require('./engine');
const { Director } = require('./director');
const { Experiment } = require('./experiment');
const { Proposals } = require('./proposals');
const { investigate } = require('./agent');
const llm = require('./llm-agent');
const { Models } = require('./models');
const shippy = require('./shippy');
const { HttpError, isId, parseAction, str, int, hostName } = require('./validate');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, '..', 'public');
const MAX_BODY = 16 * 1024;
const WRITE_LIMIT = Number(process.env.RATE_LIMIT_WRITE) || 120; // per 10 s per address
const READ_LIMIT = Number(process.env.RATE_LIMIT_READ) || 600;

const engine = new Engine();
const director = new Director(engine);
const experiment = new Experiment(engine);
const proposals = new Proposals();
const models = new Models();
// where a browser can open the Flagsmith dashboard: not the address the bridge uses inside Docker
const DASHBOARD_URL = (process.env.PUBLIC_FLAGSMITH_URL || 'http://localhost:8000').replace(/\/+$/, '');
let ready = false;
let initError = null;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

// ---- tiny fixed-window rate limiter (per remote address) ----
const buckets = new Map();
function limited(ip, kind) {
  const now = Date.now();
  const key = ip + kind;
  const limit = kind === 'write' ? WRITE_LIMIT : READ_LIMIT;
  let b = buckets.get(key);
  if (!b || now - b.t > 10000) { b = { t: now, n: 0 }; buckets.set(key, b); }
  b.n += 1;
  return b.n > limit;
}
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (now - b.t > 20000) buckets.delete(k); }, 30000).unref();

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) return reject(new HttpError(415, 'Content-Type must be application/json'));
    if (Number(req.headers['content-length']) > MAX_BODY) { req.resume(); return reject(new HttpError(413, 'Body too large')); }
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { tooLarge = true; chunks.length = 0; return; } // keep draining, stop buffering
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooLarge) return reject(new HttpError(413, 'Body too large'));
      let body;
      try { const t = Buffer.concat(chunks).toString('utf8'); body = t ? JSON.parse(t) : {}; } catch { return reject(new HttpError(400, 'Invalid JSON')); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return reject(new HttpError(400, 'Body must be a JSON object'));
      resolve(body);
    });
    req.on('error', reject);
  });
}

// DNS-rebinding guard. A page on evil.example can be re-pointed at 127.0.0.1 and then talks to this server as
// "same-origin", with Origin and Host both naming evil.example. Only loopback names (plus ALLOWED_HOSTS) are served.
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '::1', ...(process.env.ALLOWED_HOSTS || '').split(',').map(hostName).filter(Boolean)]);
function hostAllowed(req) { return ALLOWED_HOSTS.has(hostName(req.headers.host)); }

// Cross-site request forgery guard for writes: Origin (when present) must match Host, and fetch-metadata must say
// the request came from our own pages (or from a non-browser client, which sends none).
function sameOrigin(req) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = req.headers.origin;
  if (!origin) return true; // curl, tests, server-to-server
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

async function api(req, res, url) {
  if (url.pathname === '/api/health') return send(res, 200, { ready, initError: initError ? 'Flagsmith provisioning failed — see bridge logs' : null });
  if (!ready) return send(res, 503, { error: 'Flagsmith is still booting' });

  const write = req.method !== 'GET';
  if (write && !sameOrigin(req)) throw new HttpError(403, 'Cross-origin request refused');
  const body = write ? await readJson(req) : {};

  if (url.pathname === '/api/config' && req.method === 'GET') return send(res, 200, { dashboardUrl: DASHBOARD_URL });
  if (url.pathname === '/api/agent' && req.method === 'GET') { // never returns the address or the key
    const cfg = await models.current();
    return send(res, 200, { model: cfg ? cfg.model : null });
  }
  if (url.pathname === '/api/models' && req.method === 'GET') return send(res, 200, await models.describe(url.searchParams.get('refresh') === '1'));
  if (url.pathname === '/api/model' && req.method === 'POST') { // chooses among what was discovered; no addresses accepted
    const model = body.model === null ? null : str(body.model, 'model', 200);
    try { await models.choose(str(body.provider, 'provider', 40), model); } catch (e) { if (e.code === 'UNKNOWN_MODEL') throw new HttpError(400, e.message); throw e; }
    llm.warm(await models.current());
    return send(res, 200, await models.describe());
  }
  if (url.pathname === '/api/shippy' && req.method === 'POST') {
    const question = str(body.question, 'question', 300);
    if (!question.trim()) throw new HttpError(400, 'question is required');
    return send(res, 200, await shippy.ask(question, { cfg: await models.current() }));
  }
  if (url.pathname === '/api/director/propose' && req.method === 'POST') return send(res, 200, director.propose(body.seed === undefined ? undefined : int(body.seed, 'seed', 0, 1e9)));
  if (url.pathname === '/api/director/approve' && req.method === 'POST') {
    if (typeof body.planId !== 'string' || !/^plan_[a-z0-9-]{1,40}$/.test(body.planId)) throw new HttpError(400, 'Invalid planId');
    return send(res, 200, await director.approve(body.planId, str(body.approver, 'approver', 40) || 'engineer'));
  }
  if (url.pathname === '/api/experiment' && req.method === 'GET') return send(res, 200, await experiment.report());
  if (url.pathname === '/api/experiment/assign' && req.method === 'POST') return send(res, 200, await experiment.assign(str(body.player, 'player', 40), { simulated: body.simulated === true }));
  if (url.pathname === '/api/experiment/refresh' && req.method === 'POST') { await experiment.refresh(); return send(res, 200, { ok: true }); }
  if (url.pathname === '/api/experiment/event' && req.method === 'POST') return send(res, 200, await experiment.record(str(body.player, 'player', 40), str(body.event, 'event', 30)));

  const parts = url.pathname.split('/').filter(Boolean); // api, missions, :id, verb
  if (parts[1] === 'missions' && parts.length === 2 && req.method === 'GET')
    return send(res, 200, Object.values(engine.missions)
      .map((m) => ({ id: m.id, title: m.title, ship: m.ship, scene: m.scene || 'space', briefing: m.briefing || [], realWorld: m.realWorld || null, causes: 1 + (m.variants || []).length, difficulty: m.difficulty, timeLimitSec: m.timeLimitSec, generated: !!m.generatedBy, practice: !!m.practice, order: m.order === undefined ? 99 : m.order }))
      .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title)));

  if (parts[1] === 'missions' && parts.length === 4) {
    const id = parts[2];
    if (!isId(id) || !Object.hasOwn(engine.missions, id)) throw new HttpError(404, 'Unknown mission');
    const verb = parts[3];
    const m = req.method;
    if (verb === 'state' && m === 'GET') return send(res, 200, await engine.state(id));
    if (verb === 'console' && m === 'GET') return send(res, 200, await engine.console(id));
    if (verb === 'postmortem' && m === 'GET') return send(res, 200, engine.postmortem(id), 'text/markdown; charset=utf-8');
    if (verb === 'recorder' && m === 'GET') return send(res, 200, await engine.recorder(id));
    if (verb === 'environment' && m === 'GET') return send(res, 200, engine.environmentInfo(id)); // client-side SDK key: public by design
    if (verb === 'start' && m === 'POST') {
      const player = str(body.player, 'player', 40);
      const variant = body.variant === undefined ? undefined : str(body.variant, 'variant', 30);
      models.current().then((cfg) => llm.warm(cfg)).catch(() => {});
      return send(res, 200, await engine.start(id, player, variant));
    }
    if (verb === 'reset' && m === 'POST') { await engine.provision(engine.missions[id]); return send(res, 200, await engine.state(id)); }
    if (verb === 'hint' && m === 'POST') return send(res, 200, await engine.hint(id));
    if (verb === 'agent' && m === 'POST') { // read-only on Flagsmith: it proposes, a human approves through /proposals
      const exclude = Array.isArray(body.exclude) ? body.exclude.slice(0, 20).map((x) => str(x, 'exclude', 80)) : [];
      return send(res, 200, await investigate(engine, id, exclude, body.mode === 'rules' ? 'rules' : 'auto', await models.current()));
    }
    if (verb === 'proposals' && m === 'POST') {
      if (engine.runs[id].status !== 'running') throw new HttpError(409, 'Mission is not running. Start it first.');
      const action = parseAction(body, engine.missions[id]);
      await engine.snapshot(id);
      const ticket = proposals.create(id, engine.runs[id].token, action);
      return send(res, 200, { ...ticket, action, preview: action.type === 'remove_override' ? null : engine.preview(id, action) });
    }
    if (verb === 'actions' && m === 'POST') {
      if (engine.runs[id].status !== 'running') throw new HttpError(409, 'Mission is not running. Start it first.');
      // the applied action comes from the stored proposal; nothing action-shaped in this body is trusted
      const action = proposals.redeem(body.proposalId, id, engine.runs[id].token);
      const out = await engine.apply(id, { ...action, approver: str(body.approver, 'approver', 40) || 'engineer' });
      return send(res, 200, { ...out, state: await engine.state(id) });
    }
  }
  throw new HttpError(404, 'Not found');
}

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
  let rel;
  try { rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname); } catch { throw new HttpError(400, 'Bad path'); }
  const full = path.normalize(path.join(PUBLIC, rel));
  if (!full.startsWith(PUBLIC + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) throw new HttpError(404, 'Not found');
  res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  if (req.method === 'HEAD') return res.end();
  // pipeline closes both ends: an unreadable file or a client that leaves cannot crash the process or leak the file
  pipeline(fs.createReadStream(full), res, (e) => { if (e && e.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(`Static file failed: ${e.message}`); });
}

const server = http.createServer(async (req, res) => {
  const ip = req.socket.remoteAddress || '';
  try {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { throw new HttpError(400, 'Bad request URL'); }
    if (!hostAllowed(req)) throw new HttpError(403, 'Host not allowed');
    if (limited(ip, req.method === 'GET' ? 'read' : 'write')) throw new HttpError(429, 'Too many requests');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message });
    console.error(e);
    return send(res, 500, { error: 'Internal error' });
  }
});
server.requestTimeout = 30000;
server.headersTimeout = 10000;

server.listen(PORT, () => console.log(`SHIP HAPPENS bridge on :${PORT}`));
// Provisioning is idempotent, so a failed boot (Flagsmith still starting, a dropped connection) is simply tried again.
async function boot(delay = 2000) {
  try {
    await engine.init();
    await experiment.init();
    ready = true; initError = null;
    console.log('Flagsmith provisioned. Missions:', Object.keys(engine.missions).join(', '));
  } catch (e) {
    initError = e.message;
    console.error(`INIT FAILED, retrying in ${delay / 1000} s`, e);
    setTimeout(boot, delay, Math.min(delay * 2, 60000));
  }
}
boot();

module.exports = { server };
