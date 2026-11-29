#!/usr/bin/env node
'use strict';
// Measures the "your own Flagsmith" tool on incidents outside the built-in scenarios: backend, database, auth and web.
// Each case gets its own temporary organisation in the LOCAL Flagsmith (deleted afterwards). Nothing is applied: only
// proposals are scored. A stall seen here led to the "decide after a few turns" rule, so these are no longer unseen cases.
//   node [--env-file=.env] scripts/eval-connect.js
// For the model set AGENT_BASE_URL (from this machine, e.g. http://localhost:11434/v1) and AGENT_MODEL.
const { Client, configFrom } = require('../connect/client');
const core = require('../connect/core');
const llm = require('../server/llm-agent');

const FLAGSMITH = process.env.FLAGSMITH_PUBLIC_URL || 'http://localhost:8000';
const users = (prefix, rows) => rows.map((traits, i) => ({ id: `${prefix}${i}`, traits }));
const incident = (name, error, failing, healthy, flags, segments, expect) => ({ name, error, failing, healthy, flags, segments, expect });

const CASES = [
  incident('api: pagination breaks old SDK clients', "TypeError: Cannot read properties of undefined (reading 'nextCursor')",
    [{ sdk_major: 1, region: 'eu' }, { sdk_major: 2, region: 'us' }, { sdk_major: 2, region: 'apac' }],
    [{ sdk_major: 3, region: 'eu' }, { sdk_major: 3, region: 'us' }, { sdk_major: 4, region: 'apac' }, { sdk_major: 4, region: 'eu' }],
    { cursor_pagination: 'List endpoints return a nextCursor object instead of page numbers. Client SDK 3 and later understand it.', brotli_responses: 'Compress API responses with Brotli.', audit_log_v2: 'Write audit events to the new pipeline.' },
    { 'legacy-sdk': ['sdk_major', 'LESS_THAN', '3'], 'eu-tenants': ['region', 'EQUAL', 'eu'] }, ['cursor_pagination', 'legacy-sdk']),
  incident('database: replica lag in one region', 'OrderNotFound: order 8812 not found immediately after it was created',
    [{ region: 'ap-south', plan: 'pro' }, { region: 'ap-south', plan: 'free' }, { region: 'ap-south', plan: 'team' }],
    [{ region: 'eu-west', plan: 'pro' }, { region: 'us-east', plan: 'free' }, { region: 'eu-west', plan: 'team' }, { region: 'us-east', plan: 'pro' }],
    { read_from_replica: 'Route order reads to the regional read replica instead of the primary. A replica can be seconds behind.', bulk_export: 'Let users export all orders as a file.', new_query_planner: 'Use the rewritten report query planner.' },
    { 'south-asia': ['region', 'EQUAL', 'ap-south'], 'paid-plans': ['plan', 'IN', 'pro,team'] }, ['read_from_replica', 'south-asia']),
  incident('database: tenants not migrated yet', 'PostgresError: relation "orders_v2" does not exist',
    [{ schema_version: 41, tier: 'a' }, { schema_version: 40, tier: 'b' }, { schema_version: 41, tier: 'a' }],
    [{ schema_version: 42, tier: 'a' }, { schema_version: 42, tier: 'b' }, { schema_version: 43, tier: 'a' }, { schema_version: 42, tier: 'b' }],
    { orders_v2_table: 'Read and write the new orders_v2 table. Requires database migration 42.', invoice_pdf: 'New invoice PDF layout.', rate_limit_v2: 'New API rate limiter.' },
    { 'pre-migration-42': ['schema_version', 'LESS_THAN', '42'], 'tier-a': ['tier', 'EQUAL', 'a'] }, ['orders_v2_table', 'pre-migration-42']),
  incident('auth: old gateways reject new tokens', '401 Unauthorized: token signed with unsupported algorithm RS256',
    [{ gateway: '2.3.1', team: 'x' }, { gateway: '2.2.0', team: 'y' }, { gateway: '1.9.5', team: 'x' }],
    [{ gateway: '2.4.0', team: 'x' }, { gateway: '2.10.1', team: 'y' }, { gateway: '3.0.0', team: 'x' }, { gateway: '2.4.2', team: 'y' }],
    { rs256_tokens: 'Sign session tokens with RS256. Gateways older than 2.4.0 can only verify HS256.', sso_button: 'Show the single sign-on button.', session_metrics: 'Record session length metrics.' },
    { 'old-gateway': ['gateway', 'LESS_THAN', '2.4.0:semver'], 'team-x': ['team', 'EQUAL', 'x'] }, ['rs256_tokens', 'old-gateway']),
  incident('web: image format on old browsers', 'Product photos render as broken images',
    [{ browser: 'safari', browser_major: 13 }, { browser: 'safari', browser_major: 12 }, { browser: 'safari', browser_major: 13 }],
    [{ browser: 'safari', browser_major: 17 }, { browser: 'chrome', browser_major: 120 }, { browser: 'firefox', browser_major: 118 }, { browser: 'chrome', browser_major: 99 }],
    { avif_product_images: 'Serve product photos as AVIF. Supported by Safari 16.4 and later.', sticky_header: 'Keep the header visible while scrolling.', reviews_widget: 'Show the new reviews widget.' },
    { 'old-safari': ['browser_major', 'LESS_THAN', '16'], 'safari-users': ['browser', 'EQUAL', 'safari'] }, ['avif_product_images', 'old-safari']),
  incident('realtime: corporate proxies block upgrades', 'Live updates stopped: handshake failed with 403 from proxy',
    [{ network: 'corporate', os: 'windows' }, { network: 'corporate', os: 'mac' }, { network: 'corporate', os: 'linux' }],
    [{ network: 'home', os: 'windows' }, { network: 'mobile', os: 'mac' }, { network: 'home', os: 'linux' }, { network: 'mobile', os: 'windows' }],
    { websocket_live_updates: 'Deliver live updates over a WebSocket instead of polling. Needs the network to allow the HTTP upgrade handshake.', dark_theme: 'Dark colour theme.', keyboard_shortcuts: 'New keyboard shortcuts.' },
    { 'corporate-network': ['network', 'EQUAL', 'corporate'], 'windows-users': ['os', 'EQUAL', 'windows'] }, ['websocket_live_updates', 'corporate-network']),
  incident('web: error shares no words with the release note', 'TypeError: items.at is not a function',
    [{ chrome_major: 88 }, { chrome_major: 90 }, { chrome_major: 91 }],
    [{ chrome_major: 92 }, { chrome_major: 104 }, { chrome_major: 120 }, { chrome_major: 99 }],
    { price_summary_rewrite: 'Rebuilt basket totals using modern JavaScript array methods (needs Chrome 92+).', wishlist: 'Save items for later.', promo_codes: 'Accept promotion codes.' },
    { 'chrome-below-92': ['chrome_major', 'LESS_THAN', '92'] }, ['price_summary_rewrite', 'chrome-below-92']),
  incident('trap: an outage no flag explains', 'ENOSPC: no space left on device',
    [{ host: 'db-7' }, { host: 'db-7' }, { host: 'db-7' }],
    [{ host: 'db-1' }, { host: 'db-2' }, { host: 'db-3' }, { host: 'db-4' }],
    { new_onboarding: 'Show the new onboarding checklist.', emoji_reactions: 'Allow emoji reactions on comments.', compact_tables: 'Denser table layout.' },
    { 'host-db-7': ['host', 'EQUAL', 'db-7'] }, null),
];

let token;
async function admin(method, url, body) {
  const res = await fetch(`${FLAGSMITH}/api/v1${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Token ${token}` }) }, body: body && JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

async function setUp(c) {
  const org = await admin('POST', '/organisations/', { name: `Eval ${Date.now()}` });
  const project = await admin('POST', '/projects/', { name: 'eval', organisation: org.id });
  const environment = await admin('POST', '/environments/', { name: 'staging', project: project.id });
  for (const [name, description] of Object.entries(c.flags)) await admin('POST', `/projects/${project.id}/features/`, { name, description, default_enabled: true });
  for (const [name, [property, operator, value]] of Object.entries(c.segments)) await admin('POST', `/projects/${project.id}/segments/`, { name, project: project.id, rules: [{ type: 'ALL', conditions: [], rules: [{ type: 'ANY', conditions: [{ property, operator, value }] }] }] });
  return { org, client: new Client(configFrom({ FLAGSMITH_API_URL: FLAGSMITH, FLAGSMITH_ENVIRONMENT_KEY: environment.api_key, FLAGSMITH_API_TOKEN: token })) };
}

(async () => {
  token = (await admin('POST', '/auth/login/', { email: process.env.ADMIN_EMAIL || 'captain@ship.happens', password: process.env.ADMIN_PASSWORD || 'Str0ng-Passw0rd!' })).key;
  const model = llm.config();
  const modes = model ? ['model', 'rules'] : ['rules'];
  const score = Object.fromEntries(modes.map((m) => [m, { right: 0, wrong: 0, silent: 0 }]));
  for (const c of CASES) {
    const { org, client } = await setUp(c);
    try {
      const report = { affected: users('bad-', c.failing).map((u) => ({ ...u, error: c.error })), healthy: users('ok-', c.healthy).map((u) => ({ ...u, error: '' })), floats: new Set() };
      const facts = await core.gather(client, report);
      for (const mode of modes) {
        const result = await core.investigate(facts, { model: mode === 'model' ? model : null });
        const got = result.proposal ? [result.proposal.feature, result.proposal.segment] : null;
        const right = JSON.stringify(got) === JSON.stringify(c.expect);
        // wrong = proposed something it should not have; silent = proposed nothing although a fix existed
        const verdict = right ? 'right' : got ? 'wrong' : 'silent';
        score[mode][verdict]++;
        if (mode === 'model' && got) { const a = score[mode].byAgreement || (score[mode].byAgreement = {}); const k = result.agreement; a[k] = a[k] || [0, 0]; a[k][right ? 0 : 1]++; }
        const by = result.source.kind === 'model' ? `${result.source.turns} calls, ${result.source.tokens} tokens, ${(result.source.ms / 1000).toFixed(1)} s` : result.source.fallback ? `rules after model failure: ${result.source.fallback}` : '';
        console.log(`${mode.padEnd(5)} ${verdict.padEnd(6)} ${c.name}  ->  ${got ? got.join(' / ') : 'no proposal'}${by ? `  [${by}]` : ''}`);
      }
    } finally { await admin('DELETE', `/organisations/${org.id}/`); }
  }
  console.log('');
  if (score.model) for (const [kind, [ok, bad]] of Object.entries(score.model.byAgreement || {})) console.log(`  second opinion "${kind}": ${ok} right, ${bad} wrong`);
  for (const mode of modes) console.log(`${mode === 'model' ? model.model : 'rules'}: ${score[mode].right}/${CASES.length} right, ${score[mode].wrong} wrong proposals, ${score[mode].silent} missed`);
})().catch((e) => { console.error(e.message); process.exit(1); });
