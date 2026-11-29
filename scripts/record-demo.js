#!/usr/bin/env node
'use strict';
// Records the demo video from the REAL running app and the REAL self-hosted Flagsmith dashboard, with captions.
// Every number on screen is whatever that run produced; nothing is mocked or edited in afterwards.
//
//   node scripts/simulate-players.js 240          # once, so the experiment has data
//   NODE_PATH=$(npm root -g) node scripts/record-demo.js
//
// With AGENT_MODEL configured the agent section is the real model. Needs `playwright` and ffmpeg. Output: docs/demo/ship-happens-demo.mp4 (silent; add a voiceover if you like,
// docs/demo/SCRIPT.md has the caption timings). Set STUB_FLAGSMITH_UI_FLAGS=1 if the machine cannot reach
// flagsmith.com (the dashboard fetches its own UI flags from there; project data stays real).
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const BRIDGE = process.env.BRIDGE_URL || 'http://localhost:3000';
const FLAGSMITH = process.env.FLAGSMITH_PUBLIC_URL || 'http://localhost:8000';
const EMAIL = process.env.ADMIN_EMAIL || 'captain@ship.happens';
const PASSWORD = process.env.ADMIN_PASSWORD || 'Str0ng-Passw0rd!';
const OUT = path.join(__dirname, '..', 'docs', 'demo');
const SIZE = { width: 1600, height: 900 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The caption bar is injected into the page being filmed; it sits above dialogs by using the popover top layer. */
function captionInit() {
  window.__caption = (title, text) => {
    let bar = document.getElementById('demo-caption');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'demo-caption'; bar.setAttribute('popover', 'manual');
      bar.style.cssText = 'position:fixed;inset:auto auto 26px 50%;transform:translateX(-50%);margin:0;max-width:1180px;width:max-content;padding:13px 24px 15px;border-radius:18px;border:1px solid rgba(255,255,255,.18);background:rgba(8,12,18,.93);color:#f4f7fa;font:500 21px/1.4 "Google Sans Flex",system-ui,sans-serif;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.45);pointer-events:none;overflow:visible';
      document.documentElement.append(bar);
    }
    bar.innerHTML = '';
    const head = document.createElement('div'); head.textContent = title; head.style.cssText = 'color:#2ee6bd;font:700 15px/1.3 "Bricolage Grotesque",system-ui,sans-serif;margin-bottom:3px';
    const body = document.createElement('div'); body.textContent = text;
    bar.append(head, body);
    try { bar.hidePopover(); } catch { /* not open yet */ }
    bar.showPopover();
  };
}

(async () => {
  const found = await (await fetch(`${BRIDGE}/api/models`)).json();
  const server = !found.current && found.servers.find((s) => !s.remote && s.models.some((m) => m.tools !== false));
  if (server) await fetch(`${BRIDGE}/api/model`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: server.id, model: server.models.find((m) => m.tools !== false).id }) });
  const environment = (await (await fetch(`${BRIDGE}/api/missions/oxygen-crisis/environment`)).json()).clientKey;
  const raw = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-demo-'));
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: raw, size: SIZE }, colorScheme: 'dark', bypassCSP: true });
  await context.addInitScript(captionInit);
  // recording sessions must not add players to the experiment they are about to show
  await context.route('**/api/experiment/assign', (r) => r.fulfill({ contentType: 'application/json', body: '{"variant":"coach","experiment":true}' }));
  await context.route('**/api/experiment/event', (r) => r.fulfill({ contentType: 'application/json', body: '{"accepted":true}' }));
  if (process.env.STUB_FLAGSMITH_UI_FLAGS === '1') {
    await context.route(/(edge\.)?api\.flagsmith\.com/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: /identities/.test(r.request().url()) ? '{"flags":[],"traits":[]}' : '[]' }));
  }
  const page = await context.newPage();
  const started = Date.now();
  const script = [];
  const say = async (title, text, seconds) => {
    script.push({ at: (Date.now() - started) / 1000, title, text });
    await page.evaluate(([a, b]) => window.__caption(a, b), [title, text]);
    await sleep(seconds * 1000);
  };
  const loaded = async () => { await page.waitForSelector('#loading', { state: 'hidden' }); await page.waitForSelector('.crew-card'); await sleep(900); };
  const flag = async (name) => {
    const card = page.locator(`details.feature[data-f="${name}"]`);
    if (!(await card.evaluate((d) => d.open))) await card.locator('> summary').click();
    await sleep(500);
  };

  // 1. the problem
  await page.goto(BRIDGE); await page.waitForSelector('#missions .mission-card'); await sleep(900);
  await say('The problem', 'A release works for most users and breaks one group. Rolling it back takes the feature away from everyone.', 6.5);
  await say('Ship Happens', 'A place to rehearse that incident, running on self-hosted Flagsmith. Every flag, segment and change is real.', 6);
  await page.click('.mission-card[data-id="oxygen-crisis"]'); await page.waitForSelector('#dlgBrief[open]'); await sleep(600);
  await say('Incident brief', 'Each scenario maps to a real one, such as a release that breaks old clients, one region or one team.', 6);

  // 2. diagnose and target, by hand (deep link keeps the recorded cause the same on every take)
  await page.goto(`${BRIDGE}/?mission=oxygen-crisis`); await loaded();
  await say('Identity evaluation', 'The app sends each identity and its traits to Flagsmith and shows only what Flagsmith returns.', 5.5);
  await page.click('.crew-card.fail'); await sleep(700);
  await say('Why did they get it?', 'This failing user receives the new flag. The reason is STATIC: the environment default decided it.', 5.5);
  await page.click('.crew-card.ok'); await sleep(700);
  await say('Compare', 'Next to a healthy user, the traits that differ are highlighted. Suit firmware stands out.', 5.5);
  await page.click('.guide [data-g="ack"]').catch(() => {});
  await flag('oxygen_filter_v2');
  await page.selectOption('[data-sel="oxygen_filter_v2"]', 'legacy-suits');
  await say('Segments', 'A Flagsmith segment names the cohort with a rule: suit_firmware below 3.', 5);
  await page.click('details.feature[open] [data-act="segment"][data-en="false"]'); await page.waitForSelector('#apYes:not([disabled])'); await sleep(500);
  await say('Segment override, with approval', 'Blast radius first: 5 rescued, no collateral (an estimate). The same change is shown as a Flagsmith CLI command.', 7);
  await page.click('#apYes'); await page.waitForSelector('#dlgDebrief[open]'); await sleep(900);
  await say('Verified by Flagsmith', 'Every identity is evaluated again. The report gives the root cause, the command, the rollback and the lesson.', 7.5);
  await page.click('#dbClose'); await page.click('#seg-flagsmith'); await sleep(600);
  await say('No redeploy', 'The Flagsmith tab lists the real Admin API calls behind the change.', 6);

  // 3. the same override in Flagsmith itself
  await page.goto(`${FLAGSMITH}/login`); await page.waitForSelector('input[name="email"]', { timeout: 30000 });
  await page.fill('input[name="email"]', EMAIL); await page.fill('input[name="password"]', PASSWORD); await page.click('button[type="submit"]'); await sleep(3500);
  await page.goto(`${FLAGSMITH}/project/1/environment/${environment}/features`); await sleep(3000);
  await page.click('text=oxygen_filter_v2 >> nth=0'); await sleep(1200);
  await page.locator('text="Segment Overrides" >> visible=true').first().click(); await sleep(1500);
  await say('The self-hosted Flagsmith dashboard', 'The same segment override, in Flagsmith itself: legacy-suits is off, everyone else keeps the new filter.', 7);

  // the incident is also on the flag itself, in Flagsmith's own Health tab
  await page.locator('text="Health" >> visible=true').first().click(); await sleep(2200);
  await say('Feature Health', 'The fix is a mitigation, not a repair. Ship Happens marks the flag unhealthy in Flagsmith, with the reason, so the whole team can see it.', 7.5);

  // 4. the agent (Track 02): a different incident
  await page.goto(`${BRIDGE}/?mission=checkout-meltdown`); await loaded();
  await say('A second incident: an online store', 'The same engine, now a checkout pipeline. Some customers cannot pay.', 5);
  const { model } = await (await fetch(`${BRIDGE}/api/agent`)).json();
  await page.click('#btnAgent');
  if (model) await say('Flagsmith incident agent', `A model on this machine (${model}) investigates with read-only Flagsmith tools. It has no tool that changes anything.`, 6);
  await page.waitForSelector('#agReview:not([hidden])', { timeout: 200000 }); await sleep(600);
  // the caption follows what actually happened: if the model failed, the app fell back to the rules and the video says so
  const byModel = (await page.textContent('#agSource')).startsWith('Investigated by the model');
  await say('A proposal, checked by code', byModel
    ? 'Code confirms the segment matches every affected user and no healthy one, and that the flag is on for them.'
    : 'This run used the built-in rules: match the segment, then match the errors to release notes.', 8);
  await page.click('#agReview'); await page.waitForSelector('#apYes:not([disabled])'); await sleep(500);
  await say('A human approves every change', 'The agent cannot apply anything. The approval is single-use and bound to this exact change.', 5.5);
  await page.click('#apYes'); await page.waitForSelector('#dlgDebrief[open]'); await sleep(900);
  await say('Verified', 'Flagsmith confirms nobody is affected. Causes change between runs, so the answer cannot be memorised.', 6);

  // the run for section 6 starts now, so the video does not sit waiting for it
  const { model: ownModel } = await (await fetch(`${BRIDGE}/api/agent`)).json();
  const ownRun = require('./demo-own-project')({ flagsmith: FLAGSMITH, email: EMAIL, password: PASSWORD, model: ownModel });
  ownRun.catch(() => {}); // reported where it is awaited

  // 5. the experiment (Track 01): Flagsmith's own results page
  await page.goto(`${FLAGSMITH}/project/1/environment/${environment}/experiments`); await sleep(3000);
  await page.click('text=Guide with spotlight and reasons vs plain guide'); await sleep(4000);
  await say('A Flagsmith experiment', 'Does a guide that also highlights the panel and explains why help people diagnose? A multivariate flag splits players 50/50.', 7);
  await page.mouse.wheel(0, 520); await sleep(900);
  await say('Results computed by Flagsmith', 'The traffic is 240 simulated players with success rates set in a script. It proves the pipeline, not how people behave.', 8);

  // 6. the same triage on a project of your own: the real command-line tool, run now against a separate organisation
  const output = await ownRun;
  await page.goto('about:blank');
  await page.evaluate((text) => {
    document.body.style.cssText = 'margin:0;background:#0b1016;color:#dbe4ee;font:14.5px/1.38 "JetBrains Mono",Consolas,monospace;padding:20px 52px 170px';
    const command = document.createElement('div'); command.textContent = '$ node --env-file=triage.env connect/triage.js run my-incident.csv'; command.style.cssText = 'color:#2ee6bd;font-weight:700;margin-bottom:12px';
    const pre = document.createElement('pre'); pre.textContent = text.trim(); pre.style.cssText = 'margin:0;white-space:pre-wrap;font:inherit';
    document.body.replaceChildren(command, pre);
  }, output);
  await say('On your own project', 'Not only these scenarios: export failing and healthy users from your logs or database, and point the tool at your Flagsmith. This is its real output on a separate test project.', 10);
  await say('Read-only until you confirm', 'It proposes one segment override, warns when the cause is unconfirmed, and applies only after you type the environment name. Every change can be undone.', 8.5);

  // 7. the helper and the manual
  await page.goto(BRIDGE); await page.waitForSelector('#missions .mission-card'); await sleep(700);
  await page.click('#btnShippy'); await sleep(1000);
  await page.fill('#shInput', 'How do I use it on my own project?'); await page.press('#shInput', 'Enter'); await sleep(2600);
  await say('Shippy, the helper', 'It answers from its own notes and reads your screen, with or without a model. It never changes a flag.', 7);
  await page.click('#shClose'); await page.click('#btnHelp'); await sleep(1400);
  await page.keyboard.press('ArrowRight'); await sleep(1500);
  await page.keyboard.press('ArrowRight'); await sleep(1500);
  await say('The Flight Manual', 'The help is a book you can leaf through, with diagrams of how Flagsmith decides a flag and how the agent is kept safe.', 5.5);
  await page.keyboard.press('ArrowRight'); await sleep(2200);
  await page.keyboard.press('Escape'); await sleep(500);

  // 8. the skill (Track 04) and close
  await page.goto(BRIDGE); await page.waitForSelector('#missions .mission-card'); await sleep(700);
  await say('Also included', 'An Agent Skill that runs the same triage with only the Flagsmith CLI: investigate, propose, stop for approval, apply, verify.', 6.5);
  await say('Break it here, not in production', 'github.com/Akshtale/Ship-Happens  ·  docker compose up -d --build', 5.5);

  const wall = (Date.now() - started) / 1000;
  const video = page.video();
  await context.close();
  const webm = await video.path();
  await browser.close();
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, 'ship-happens-demo.mp4');
  cp.execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', webm, '-vf', 'fps=30,scale=1920:1080:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-crf', '23', '-preset', 'slow', '-movflags', '+faststart', '-an', file]);
  const seconds = Number(cp.execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());
  // the recording runs a little faster than the wall clock, so fit the cue times to the length of the file
  const scale = Math.min(1, seconds / wall);
  for (const line of script) line.at *= scale;
  const stamp = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  fs.writeFileSync(path.join(OUT, 'SCRIPT.md'), `# Demo video script\n\nVideo: [ship-happens-demo.mp4](ship-happens-demo.mp4), ${stamp(seconds)}, silent with captions burned in. To add a voiceover, read each line at its time.\nRegenerate both with \`node scripts/record-demo.js\`.\n\n| Time | Heading | Line |\n|---|---|---|\n${script.map((l) => `| ${stamp(l.at)} | ${l.title} | ${l.text} |`).join('\n')}\n`);
  fs.rmSync(raw, { recursive: true, force: true });
  console.log(`saved ${file} (${stamp(seconds)}, ${(fs.statSync(file).size / 1048576).toFixed(1)} MB)`);
})().catch((e) => { console.error(e); process.exit(1); });
