#!/usr/bin/env node
'use strict';
// Regression check for a bug found in review: the 1 Hz poll used to rebuild whole panels, which dropped keyboard focus,
// restarted CSS animations and reset scroll positions. With nothing changing in the game, the crew grid, ship and log
// must not be touched, and a focused crew card must keep focus.
//   NODE_PATH=$(npm root -g) node scripts/check-ui-stability.js
const { chromium } = require('playwright');
const BRIDGE = process.env.BRIDGE_URL || 'http://localhost:3000';
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await p.goto(`${BRIDGE}/?mission=oxygen-crisis`); await p.waitForSelector('.crew-card'); await p.waitForTimeout(1500);
  const r = await p.evaluate(async () => {
    const counts = { crew: 0, ship: 0, log: 0, inspector: 0 };
    const watch = (sel, key) => new MutationObserver((m) => { counts[key] += m.length; }).observe(document.querySelector(sel), { childList: true });
    watch('#crew', 'crew'); watch('#ship', 'ship'); watch('#log', 'log'); watch('#inspector', 'inspector');
    const card = document.querySelector('.crew-card'); card.focus();
    await new Promise((r) => setTimeout(r, 4500));
    return { counts, cardStillInDom: document.body.contains(card), cardStillFocused: document.activeElement === card };
  });
  await b.close();
  console.log(JSON.stringify(r));
  const touched = Object.values(r.counts).reduce((a, n) => a + n, 0);
  if (touched || !r.cardStillInDom || !r.cardStillFocused) { console.error('FAIL: panels were rebuilt while nothing changed'); process.exit(1); }
  console.log('OK: no panel rebuilt, focus kept');
})();
