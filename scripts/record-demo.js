#!/usr/bin/env node
'use strict';
// Records a captioned screen capture of the whole demo (≈2:30) against the running stack.
//   NODE_PATH=$(npm root -g) node scripts/record-demo.js
// Output: docs/demo/ship-happens-demo.webm — narrate over it (see docs/DEMO_SCRIPT.md) and upload to YouTube/Loom.
// Captions are injected by this script only; they are not part of the app (hence bypassCSP for the recorder).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BRIDGE = process.env.BRIDGE_URL || 'http://localhost:3000';
const FS = process.env.FLAGSMITH_PUBLIC_URL || 'http://localhost:8000';
const OUT_DIR = path.join(__dirname, '..', 'docs', 'demo');
const SIZE = { width: 1280, height: 720 };
const wait = (p, ms) => p.waitForTimeout(ms);

async function caption(page, text, { card = false } = {}) {
  await page.evaluate(([t, isCard]) => {
    let el = document.getElementById('demo-cap');
    if (!el) { el = document.createElement('div'); el.id = 'demo-cap'; document.body.append(el); }
    el.removeAttribute('style'); // reset leftovers from a previous caption style
    Object.assign(el.style, isCard
      ? { position: 'fixed', inset: '0', zIndex: '9999', display: 'grid', placeItems: 'center', padding: '48px', textAlign: 'center', background: 'rgba(3,6,8,0.94)', color: '#d9ede6', font: '600 34px/1.35 "Chakra Petch", system-ui, sans-serif', letterSpacing: '0.03em', whiteSpace: 'pre-line' }
      : { position: 'fixed', left: '50%', bottom: '28px', transform: 'translateX(-50%)', zIndex: '9999', maxWidth: '1000px', padding: '12px 22px', background: 'rgba(3,6,8,0.9)', border: '1px solid #ffb347', color: '#fff', font: '600 22px/1.35 "Chakra Petch", system-ui, sans-serif', textAlign: 'center', whiteSpace: 'pre-line', borderRadius: '3px' });
    el.textContent = t;
  }, [text, card]);
}
const clearCaption = (page) => page.evaluate(() => document.getElementById('demo-cap')?.remove());

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: SIZE, recordVideo: { dir: OUT_DIR, size: SIZE }, bypassCSP: true });
  // the Flagsmith dashboard fetches its own UI flags from flagsmith.com; stub that one call only if it is unreachable
  if (process.env.STUB_FLAGSMITH_UI_FLAGS === '1') {
    await ctx.route(/(edge\.)?api\.flagsmith\.com/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: /identities/.test(r.request().url()) ? '{"flags":[],"traits":[]}' : '[]' }));
  }
  const page = await ctx.newPage();
  await fetch(`${BRIDGE}/api/missions/oxygen-crisis/reset`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });

  // 1 — hook
  await page.goto(BRIDGE + '/'); await page.waitForSelector('.mission-card');
  await caption(page, 'SHIP HAPPENS\nAn escape room where every disaster is a real feature-flag incident.\nPowered by self-hosted Flagsmith.', { card: true }); await wait(page, 5500);
  await clearCaption(page); await wait(page, 2500);

  // 2 — incident
  await caption(page, 'A release shipped 7 minutes ago. It works for most people… not everyone.');
  await page.click('.mission-card[data-id="oxygen-crisis"]'); await page.waitForSelector('.crew-card'); await wait(page, 4500);

  // 3 — investigate
  await caption(page, 'Step 1: inspect a failing crew member. What did Flagsmith evaluate for them?');
  await page.click('.crew-card.fail >> nth=0'); await wait(page, 4500);
  await caption(page, 'reason: STATIC → the global flag applied. Compare with someone healthy…');
  await page.click('.crew-card.ok >> nth=0'); await wait(page, 4500);
  await caption(page, 'Step 2: read the segments. One rule matches only the failing group: suit_firmware < 3');
  await page.locator('#segments').scrollIntoViewIfNeeded(); await wait(page, 4500);

  // 4 — the tempting wrong fix vs the surgical fix
  await caption(page, 'The lazy fix: disable for EVERYONE. The surgical fix: override only that segment.');
  await page.selectOption('[data-sel="oxygen_filter_v2"]', 'legacy-suits'); await wait(page, 3500);
  await page.click('[data-act="segment"][data-f="oxygen_filter_v2"][data-en="false"]');
  await page.waitForSelector('.impact'); await caption(page, 'Nothing is applied without human approval. Blast radius estimated first: rescues 5, collateral 0.'); await wait(page, 6000);
  await page.click('#apYes'); await page.waitForSelector('#dlgDebrief[open]');
  await caption(page, 'Grade S. The simulation recovered because Flagsmith says so: every identity is re-evaluated live.'); await wait(page, 6500);

  // 5 — postmortem from the audit log
  await page.click('#dbPost'); await page.waitForSelector('#dlgPost[open]');
  await caption(page, 'A postmortem generated only from what was actually recorded.'); await wait(page, 5000);
  await page.click('#pmClose'); await page.click('#dbClose'); await clearCaption(page);

  // 6 — proof it is real Flagsmith
  try {
    const env = (await (await fetch(`${BRIDGE}/api/missions/oxygen-crisis/cli-env`)).text()).match(/FLAGSMITH_ENVIRONMENT=(\S+)/)[1];
    await page.goto(`${FS}/login`); await page.waitForSelector('input[name="email"]', { timeout: 15000 });
    await page.fill('input[name="email"]', process.env.ADMIN_EMAIL || 'captain@ship.happens');
    await page.fill('input[name="password"]', process.env.ADMIN_PASSWORD || 'Str0ng-Passw0rd!');
    await page.click('button[type="submit"]'); await wait(page, 3500);
    await page.goto(`${FS}/project/1/environment/${env}/features`); await wait(page, 3500);
    await page.click('text=oxygen_filter_v2 >> nth=0'); await wait(page, 1500);
    await page.locator('text="Segment Overrides" >> visible=true').first().click(); await wait(page, 1500);
    await caption(page, 'The real self-hosted Flagsmith dashboard: the segment override we just approved is live on legacy-suits.'); await wait(page, 6500);
    await page.goto(`${FS}/project/1/environment/${env}/experiments`); await wait(page, 3000);
    await page.click('text=Coach overlay vs no overlay'); await wait(page, 4500);
    await caption(page, 'Track 01: a real Flagsmith experiment. Does a coach overlay help players diagnose faster?\nFlagsmith assigned variants, stored events and computed these results (simulated bots, labelled).'); await wait(page, 8000);
  } catch (e) { console.error('Flagsmith dashboard scene skipped:', e.message); }

  // 7 — Chaos Director
  await page.goto(BRIDGE + '/'); await page.waitForSelector('#director'); await wait(page, 1500);
  await caption(page, 'Chaos Director (template-driven): proposes a new incident and asks for approval first…');
  await page.click('#director'); await page.waitForSelector('#dlgApprove[open]'); await wait(page, 5000);
  await caption(page, '…then provisions it in Flagsmith and proves it is solvable before offering it.');
  await page.click('#apYes'); await wait(page, 9000);

  // 8 — agent skill
  await caption(page, 'Track 04: a Flagsmith Agent Skill.\nOnly the official CLI: eval → segment get → propose → STOP for approval → apply → verify.\n8 CLI calls, ~700 chars of output, verified by the game engine: grade S.', { card: true }); await wait(page, 9000);

  // 9 — outro
  await caption(page, 'SHIP HAPPENS\nA reusable, self-hosted, open-source incident-response trainer.\nWrite your own scenario in JSON.\ngithub.com/Akshtale/Ship-Happens', { card: true }); await wait(page, 6000);

  const video = page.video();
  await ctx.close(); await browser.close();
  const tmp = await video.path();
  const dest = path.join(OUT_DIR, 'ship-happens-demo.webm');
  fs.renameSync(tmp, dest);
  console.log('saved', dest, (fs.statSync(dest).size / 1e6).toFixed(1) + ' MB');
})().catch((e) => { console.error(e); process.exit(1); });
