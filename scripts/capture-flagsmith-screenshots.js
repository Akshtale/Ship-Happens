#!/usr/bin/env node
'use strict';
// Captures screenshots of the REAL Flagsmith dashboard (self-hosted, localhost:8000) for the Track 01 submission.
//   NODE_PATH=$(npm root -g) node scripts/capture-flagsmith-screenshots.js
// Needs `playwright` (already global in many setups: npm i -g playwright).
// If the machine can't reach flagsmith.com, the dashboard shows a "Maintenance" page because it fetches its
// OWN UI feature flags from there; set STUB_FLAGSMITH_UI_FLAGS=1 to stub only that call (project data stays real).
const { chromium } = require('playwright');
const path = require('path');
const BRIDGE = process.env.BRIDGE_URL || 'http://localhost:3000';
const FS = process.env.FLAGSMITH_PUBLIC_URL || 'http://localhost:8000';
const OUT = path.join(__dirname, '..', 'docs', 'screenshots');
const EMAIL = process.env.ADMIN_EMAIL || 'captain@ship.happens';
const PASSWORD = process.env.ADMIN_PASSWORD || 'Str0ng-Passw0rd!';

(async () => {
  const env = (await (await fetch(`${BRIDGE}/api/missions/oxygen-crisis/cli-env`)).text()).match(/FLAGSMITH_ENVIRONMENT=(\S+)/)[1];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  if (process.env.STUB_FLAGSMITH_UI_FLAGS === '1') {
    await ctx.route(/(edge\.)?api\.flagsmith\.com/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: /identities/.test(r.request().url()) ? '{"flags":[],"traits":[]}' : '[]' }));
  }
  const p = await ctx.newPage();
  await p.goto(`${FS}/login`); await p.waitForSelector('input[name="email"]', { timeout: 20000 });
  await p.fill('input[name="email"]', EMAIL); await p.fill('input[name="password"]', PASSWORD);
  await p.click('button[type="submit"]'); await p.waitForTimeout(3500);

  await p.goto(`${FS}/project/1/environment/${env}/experiments`); await p.waitForTimeout(3500);
  await p.screenshot({ path: path.join(OUT, '1-experiments-list.png') });

  await p.click('text=Coach overlay vs no overlay'); await p.waitForTimeout(5000);
  await p.screenshot({ path: path.join(OUT, '2-experiment-results.png'), fullPage: true });

  await p.goto(`${FS}/project/1/environment/${env}/features`); await p.waitForTimeout(3500);
  await p.screenshot({ path: path.join(OUT, '3-multivariate-flag.png') });
  await browser.close();
  console.log('saved to', OUT);
})().catch((e) => { console.error(e.message); process.exit(1); });
