#!/usr/bin/env node
'use strict';
// Records the README's GIFs from the running app: the Flight Manual's pages being pulled across, and Shippy.
//   NODE_PATH=<where playwright is> node scripts/capture-readme-gifs.js       (needs the stack running, and ffmpeg)
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const BRIDGE = process.env.BRIDGE_URL || 'http://localhost:3000';
const OUT = path.join(__dirname, '..', 'docs', 'media');
const SIZE = { width: 1280, height: 720 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Records body(), then turns the part after its start() call into a GIF, cropped to the box start() returns. */
async function gif(name, { width, fps, colours = 160, dither = 'bayer:bayer_scale=4' }, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-gif-'));
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir, size: SIZE }, colorScheme: 'dark' });
  const page = await context.newPage();
  const opened = Date.now();
  let from = 0; let box = null;
  await body(page, (crop) => { from = (Date.now() - opened) / 1000; box = crop || null; });
  const wall = (Date.now() - opened) / 1000;
  const video = page.video();
  await context.close();
  const file = await video.path();
  await browser.close();
  const seconds = Number(cp.execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());
  const start = from * Math.min(1, seconds / wall);
  const crop = box ? `crop=${Math.floor(box.width / 2) * 2}:${Math.floor(box.height / 2) * 2}:${Math.floor(box.x)}:${Math.floor(box.y)},` : '';
  const out = path.join(OUT, `${name}.gif`);
  cp.execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', start.toFixed(2), '-i', file, '-vf', `${crop}fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=${colours}:stats_mode=diff[p];[b][p]paletteuse=dither=${dither}:diff_mode=rectangle`, '-loop', '0', out]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`${out} ${(fs.statSync(out).size / 1048576).toFixed(1)} MB`);
}

(async () => {
  await gif('flight-manual', { width: 780, fps: 10, colours: 96, dither: 'none' }, async (page, start) => {
    await page.goto(BRIDGE); await page.waitForSelector('.mission-card[data-id]');
    await page.click('#btnHelp'); await sleep(1500);
    start();
    await sleep(900);
    // take a page by its lower edge and pull it over, with the mouse, the way a reader does
    const pull = async (fromX, toX, lift = -70, steps = 34) => {
      const r = await page.locator('#mnPages').boundingBox();
      const y = r.y + r.height * 0.86;
      await page.mouse.move(r.x + r.width * fromX, y); await page.mouse.down();
      for (let i = 1; i <= steps; i++) { await page.mouse.move(r.x + r.width * (fromX + (toX - fromX) * (i / steps)), y + lift * Math.sin((Math.PI * i) / steps)); await sleep(26); }
      await page.mouse.up(); await sleep(1500);
    };
    await pull(0.72, 0.06); // open the front cover
    await pull(0.96, 0.08);
    await pull(0.96, 0.08);
    await page.click('.mn-tabs [data-goto="4"]'); await sleep(2000);
    await pull(0.96, 0.08);
  });

  await gif('shippy', { width: 460, fps: 12 }, async (page, start) => {
    await fetch(`${BRIDGE}/api/missions/oxygen-crisis/reset`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    await page.goto(`${BRIDGE}/?mission=oxygen-crisis`); await page.waitForSelector('#loading', { state: 'hidden' }); await page.waitForSelector('.crew-card'); await sleep(1200);
    await page.click('#btnShippy'); await sleep(900);
    const panel = await page.locator('#shippy').boundingBox();
    start(panel);
    const ask = async (text, wait) => { await page.locator('#shInput').pressSequentially(text, { delay: 45 }); await sleep(250); await page.press('#shInput', 'Enter'); await sleep(wait); };
    await sleep(1400);
    await ask('what now?', 3000);
    await ask('who is failing?', 3200);
    await ask('just tell me the answer', 3000);
    for (let i = 0; i < 5; i++) { await page.click('#shFaceButton'); await sleep(420); } // poked once too often
    await sleep(2600);
  });
})().catch((e) => { console.error(e.message); process.exit(1); });
