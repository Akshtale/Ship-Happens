const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const { Models } = require('../server/models');

const json = (data) => new Response(JSON.stringify(data), { status: 200 });
/** A fake network: what answers at each URL. Records what was called and with which key. */
function network(answers) {
  const calls = [];
  const fetcher = async (url, options = {}) => {
    calls.push({ url: String(url), auth: options.headers && options.headers.Authorization, redirect: options.redirect });
    const hit = Object.entries(answers).find(([prefix]) => String(url) === prefix);
    if (!hit) throw new TypeError('fetch failed');
    return json(hit[1]);
  };
  return { fetcher, calls };
}
const OLLAMA = {
  'http://host.docker.internal:11434/v1/models': { data: [{ id: 'small:1b' }, { id: 'tooly:4b' }] },
  'http://host.docker.internal:11434/api/tags': { models: [{ name: 'tooly:4b', capabilities: ['completion', 'tools'] }, { name: 'small:1b', capabilities: ['completion'] }] },
};

test('models: nothing is built in; local servers are discovered and one of their models can be chosen', async () => {
  const net = network(OLLAMA);
  const models = new Models({ AGENT_API_KEY: 'secret' }, net.fetcher);
  assert.equal(await models.current(), null, 'no model until one is chosen');
  const found = await models.describe();
  assert.deepEqual(found.servers.map((s) => [s.id, s.models.map((m) => [m.id, m.tools])]), [['ollama', [['small:1b', false], ['tooly:4b', true]]]]);
  await models.choose('ollama', 'tooly:4b');
  const cfg = await models.current();
  assert.deepEqual([cfg.model, cfg.base, cfg.effort, cfg.key], ['tooly:4b', 'http://host.docker.internal:11434/v1', 'none', '']);
  assert.ok(net.calls.every((c) => !c.auth), 'a key is never sent to a server found by looking');
  assert.ok(net.calls.every((c) => c.redirect === 'error'));
  assert.ok(!JSON.stringify(await models.describe()).includes('host.docker.internal'), 'addresses are not sent to the browser');
  await models.choose(null, null);
  assert.equal(await models.current(), null);
});

test('models: only a listed model on a found server can be chosen', async () => {
  const models = new Models({}, network(OLLAMA).fetcher);
  for (const [provider, model] of [['ollama', 'not-pulled'], ['lmstudio', 'tooly:4b'], ['http://evil.example/v1', 'tooly:4b'], ['configured', 'tooly:4b']]) {
    await assert.rejects(models.choose(provider, model), /does not offer/, `${provider} ${model}`);
  }
});

test('models: a configured server gets the key, replaces the search, and may be marked remote', async () => {
  const net = network({ 'https://api.example.com/v1/models': { data: [{ id: 'hosted-model' }] } });
  const models = new Models({ AGENT_BASE_URL: 'https://api.example.com/v1/', AGENT_API_KEY: 'secret', AGENT_MODEL: 'hosted-model' }, net.fetcher);
  const cfg = await models.current();
  assert.deepEqual([cfg.model, cfg.key, cfg.effort], ['hosted-model', 'secret', '']);
  const found = await models.describe();
  assert.deepEqual([found.servers[0].remote, found.configured], [true, true]);
  assert.ok(!JSON.stringify(found).includes('secret'));
  assert.ok(net.calls.every((c) => c.url.startsWith('https://api.example.com/')));
});

test('models: a bad address or a silent server does not break anything', async () => {
  const bad = new Models({ AGENT_BASE_URL: 'not a url' }, network({}).fetcher);
  assert.equal(await bad.current(), null);
  const described = await bad.describe();
  assert.ok(described.servers.every((s) => s.error), JSON.stringify(described));
  const quiet = new Models({}, network({}).fetcher);
  assert.deepEqual((await quiet.describe()).servers, []);
});

test('page turn: the held page starts flat, finishes at the far edge, and only a real pull or flick turns it', async () => {
  const { dragProgress, shouldFinish } = await import(pathToFileURL(path.join(__dirname, '..', 'public', 'js', 'pageturn.js')).href);
  const base = { startX: 900, spineX: 500, width: 400, forward: true };
  const at = (x) => dragProgress({ ...base, x });
  assert.equal(at(900), 0);
  assert.equal(at(950), 0, 'pulling the wrong way does nothing');
  assert.ok(at(700) > 0.2 && at(700) < at(500) && at(500) < at(300), 'further pull, further turn');
  assert.equal(at(100), 1);
  assert.equal(at(-500), 1);
  assert.equal(dragProgress({ startX: 100, x: 900, spineX: 500, width: 400, forward: false }), 1, 'backwards mirrors it');
  assert.deepEqual([shouldFinish(0.6, 0), shouldFinish(0.2, 0), shouldFinish(0.2, 0.9), shouldFinish(0.02, 2)], [true, false, true, false]);
});
