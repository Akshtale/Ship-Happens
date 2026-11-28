const http = require('http');
const fs = require('fs');
const path = require('path');
const { Engine } = require('./engine');
const { Director } = require('./director');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, '..', 'public');
const engine = new Engine();
const director = new Director(engine);
let ready = false; let initError = null;

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => { try { r(d ? JSON.parse(d) : {}); } catch { r({}); } }); });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/health') return send(res, 200, { ready, initError });
    if (url.pathname.startsWith('/api/')) {
      if (!ready) return send(res, 503, { error: 'Flagsmith is still booting', initError });
      if (url.pathname === '/api/director/propose' && req.method === 'POST') { const b = await readBody(req); return send(res, 200, director.propose(b.seed)); }
      if (url.pathname === '/api/director/approve' && req.method === 'POST') { const b = await readBody(req); return send(res, 200, await director.approve(b.planId, b.approver)); }
      const parts = url.pathname.split('/').filter(Boolean); // api, missions, :id, verb
      if (parts[1] === 'missions' && parts.length === 2)
        return send(res, 200, Object.values(engine.missions).map((m) => ({ id: m.id, title: m.title, ship: m.ship, difficulty: m.difficulty })));
      if (parts[1] === 'missions' && parts[2] && engine.missions[parts[2]]) {
        const id = parts[2]; const verb = parts[3];
        if (verb === 'state' && req.method === 'GET') return send(res, 200, await engine.state(id));
        if (verb === 'console' && req.method === 'GET') return send(res, 200, await engine.console(id));
        if (verb === 'postmortem' && req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'text/markdown' }); return res.end(engine.postmortem(id)); }
        if (verb === 'cli-env' && req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(await engine.cliEnv(id)); }
        if (verb === 'start' && req.method === 'POST') { const b = await readBody(req); return send(res, 200, await engine.start(id, b.player)); }
        if (verb === 'reset' && req.method === 'POST') { await engine.provision(engine.missions[id]); return send(res, 200, await engine.state(id)); }
        if (verb === 'actions' && req.method === 'POST') {
          if (engine.runs[id].status !== 'running') return send(res, 409, { error: 'Mission is not running. Start it first.' });
          const b = await readBody(req); const out = await engine.apply(id, b);
          return send(res, 200, { ...out, state: await engine.state(id) });
        }
      }
      return send(res, 404, { error: 'not found' });
    }
    let f = url.pathname === '/' ? '/index.html' : url.pathname;
    const full = path.normalize(path.join(PUBLIC, f));
    if (!full.startsWith(PUBLIC) || !fs.existsSync(full)) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  } catch (e) {
    console.error(e);
    send(res, e.status || 500, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`SHIP HAPPENS bridge on :${PORT}`));
engine.init().then(() => { ready = true; console.log('Flagsmith provisioned. Missions:', Object.keys(engine.missions).join(', ')); })
  .catch((e) => { initError = e.message; console.error('INIT FAILED', e); });
