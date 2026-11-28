#!/usr/bin/env node
'use strict';
// Prints shell exports for the official Flagsmith CLI (for the agent-skill demo).
//
//   docker compose exec -T bridge node server/cli-env.js oxygen-crisis
//
// This is deliberately NOT an HTTP endpoint: it mints an organisation Master API key, so it runs only for someone
// who can already exec into the container. Every call revokes the keys earlier calls created (rotation), so at most
// one "ship-happens-cli-*" key is ever live.
const { Flagsmith, BASE } = require('./flagsmith');
const { PROJECT_NAME } = require('./engine');
const { isId } = require('./validate');

const PREFIX = 'ship-happens-cli-';

(async () => {
  const mission = process.argv[2];
  if (!isId(mission)) { console.error('usage: cli-env.js <mission-id>'); process.exit(2); }
  const fs = new Flagsmith();
  await fs.waitUntilReady(30000);
  await fs.login();
  const org = (await fs.admin('GET', '/organisations/')).results[0];
  const projects = await fs.admin('GET', `/projects/?organisation=${org.id}`);
  const project = (Array.isArray(projects) ? projects : projects.results).find((p) => p.name === PROJECT_NAME);
  if (!project) throw new Error('Training project not found; is the bridge up?');
  const env = (await fs.admin('GET', `/environments/?project=${project.id}`)).results.find((e) => e.name === mission);
  if (!env) throw new Error(`Unknown mission environment: ${mission}`);

  const keys = await fs.admin('GET', `/organisations/${org.id}/master-api-keys/`);
  for (const k of keys.results || []) {
    if (k.name.startsWith(PREFIX)) await fs.admin('DELETE', `/organisations/${org.id}/master-api-keys/${k.prefix}/`);
  }
  const key = (await fs.admin('POST', `/organisations/${org.id}/master-api-keys/`, { name: PREFIX + Date.now() })).key;

  // the host the CLI should use is the one reachable from where the CLI runs (the host machine), not the compose service name
  const u = new URL(process.env.PUBLIC_FLAGSMITH_URL || 'http://localhost:8000');
  const host = u.host.replace(/[^A-Za-z0-9]/g, '_');
  process.stdout.write([
    `export FLAGSMITH_API_URL=${u.origin}`,
    `export FLAGSMITH_SDK_API_URL=${u.origin}`,
    `export FLAGSMITH_API_KEY_${host}=${key}`,
    `export FLAGSMITH_PROJECT="${PROJECT_NAME}"`,
    `export FLAGSMITH_ENVIRONMENT=${env.api_key}`,
    'export FLAGSMITH_NO_INPUT=1',
  ].join('\n') + '\n');
  void BASE;
})().catch((e) => { console.error(e.message); process.exit(1); });
