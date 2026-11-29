#!/usr/bin/env node
'use strict';
// Films each scene of the trailer from the running app, the self-hosted Flagsmith dashboard and the real command-line
// tool, and cuts it to the length its narration needs (work/timeline.json, written by voice.py).
//
//   NODE_PATH=<where playwright is> node scripts/trailer/capture.js <work-dir> [scene ...]
//
// What is edited: labels and highlights are drawn over the page, the recorder bypasses the page's CSP to draw them,
// the 3D models are also shown alone on a dark stage, and waiting for the model is cut out (the video says so).
// What is not: every flag state, count, rule and command output comes from the run being filmed.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { BASE_CSS, overlayInit, STAGE_HTML, termHtml } = require('./stage');

const BRIDGE = process.env.BRIDGE_URL || 'http://localhost:3000';
const FLAGSMITH = process.env.FLAGSMITH_PUBLIC_URL || 'http://localhost:8000';
const EMAIL = process.env.ADMIN_EMAIL || 'captain@ship.happens';
const PASSWORD = process.env.ADMIN_PASSWORD || 'Str0ng-Passw0rd!'; // the compose demo default
const ROOT = path.join(__dirname, '..', '..');
const [workArg, ...only] = process.argv.slice(2);
if (!workArg) { console.error('which work directory? node scripts/trailer/capture.js <work-dir> [scene ...]'); process.exit(1); }
const WORK = path.resolve(workArg);
const CLIPS = path.join(WORK, 'clips');
const timeline = JSON.parse(fs.readFileSync(path.join(WORK, 'timeline.json'), 'utf8'));
const lengthOf = (id) => timeline.scenes.find((s) => s.id === id).length;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STAGE = { width: 1920, height: 1080 };
const APP = { width: 1536, height: 864 }; // larger text once scaled up to 1080p

const api = async (url, body) => {
  const res = await fetch(`${BRIDGE}/api${url}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(`${url} -> ${res.status} ${JSON.stringify(data)}`);
  return data;
};
const stateOf = async (id) => { const d = await api(`/missions/${id}/state`); return d.state || d; };
const fresh = async (id) => { await api(`/missions/${id}/reset`, {}); await api(`/missions/${id}/start`, {}); await sleep(1500); return stateOf(id); };

let browser;

/**
 * One browser context per take. The body sets the scene up, calls mark() when filming should start, and times its beats
 * with at(seconds). Returns the raw recording and a way to turn wall-clock moments into positions in it.
 */
async function take(name, viewport, body) {
  const dir = path.join(WORK, 'raw', name);
  fs.rmSync(dir, { recursive: true, force: true });
  const context = await browser.newContext({ viewport, recordVideo: { dir, size: viewport }, colorScheme: 'dark', bypassCSP: true });
  await context.addInitScript(overlayInit, BASE_CSS);
  // filming must not add players to the experiment it later shows
  await context.route('**/api/experiment/assign', (r) => r.fulfill({ contentType: 'application/json', body: '{"variant":"coach","experiment":true}' }));
  await context.route('**/api/experiment/event', (r) => r.fulfill({ contentType: 'application/json', body: '{"accepted":true}' }));
  await context.route('**/__stage', (r) => r.fulfill({ contentType: 'text/html', body: STAGE_HTML }));
  if (process.env.STUB_FLAGSMITH_UI_FLAGS === '1') {
    await context.route(/(edge\.)?api\.flagsmith\.com/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: /identities/.test(r.request().url()) ? '{"flags":[],"traits":[]}' : '[]' }));
  }
  const page = await context.newPage();
  let markedAt = 0;
  const shot = {
    page,
    async mark() {
      // a magenta flash, found again in the recording, so cuts do not depend on the recorder's clock
      await page.evaluate(async () => {
        const flash = document.createElement('div');
        flash.setAttribute('popover', 'manual');
        flash.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;margin:0;border:0;background:#ff00ff';
        document.documentElement.append(flash); flash.showPopover();
        await new Promise((r) => setTimeout(r, 350));
        flash.remove();
      });
      markedAt = Date.now();
    },
    since: () => (Date.now() - markedAt) / 1000,
    async at(seconds) { const wait = seconds * 1000 - (Date.now() - markedAt); if (wait > 0) await sleep(wait); },
    add: (spec) => page.evaluate((s) => window.__ov.add(s), spec),
    ring: (selector, pad) => page.evaluate(([s, p]) => window.__ov.ring(s, p), [selector, pad]),
    clear: () => page.evaluate(() => window.__ov.clear()),
  };
  const result = await body(shot);
  await sleep(1200);
  const video = page.video();
  await context.close();
  const file = await video.path();
  return { file, zero: afterFlash(file), result };
}

/** Seconds into the recording at which the magenta flash ends. */
function afterFlash(file) {
  const raw = cp.execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'fps=30,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 });
  let seen = false;
  for (let i = 0; i * 3 < raw.length; i++) {
    const magenta = raw[i * 3] > 180 && raw[i * 3 + 1] < 80 && raw[i * 3 + 2] > 180;
    if (magenta) seen = true;
    else if (seen) return i / 30;
  }
  throw new Error(`no start marker in ${file}`);
}

/** Cut [from, from+length] out of a recording as a 1080p30 clip of exactly that length. */
function cut(file, from, length, out) {
  const frames = Math.round(length * 30);
  cp.execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', file, '-vf', `fps=30,tpad=stop_mode=clone:stop_duration=${Math.ceil(length)},trim=start=${from.toFixed(3)},setpts=PTS-STARTPTS,scale=1920:1080:flags=lanczos,format=yuv420p`, '-frames:v', String(frames), '-an', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', out]);
}

function join(parts, out) {
  const list = `${out}.txt`;
  fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n'));
  cp.execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', out]);
  fs.rmSync(list);
  for (const p of parts) fs.rmSync(p);
}

const clip = (id) => path.join(CLIPS, `${id}.mp4`);
async function simple(id, viewport, body) {
  const t = await take(id, viewport, body);
  cut(t.file, t.zero, lengthOf(id), clip(id));
  return t.result;
}

/* ---------------- stage helpers ---------------- */
async function openStage(page, html) {
  await page.goto(`${BRIDGE}/__stage`);
  await page.evaluate(async (markup) => { document.querySelector('#s').innerHTML = markup; await document.fonts.ready; }, html);
}

async function stageShip(page, scene, systems, motion, seconds) {
  await page.evaluate(async ([kind, list, cls, secs]) => {
    const { createShip3D } = await import('/js/ship3d.js');
    const box = document.querySelector('#model');
    const ship = createShip3D(box, { showcase: true, scene: kind });
    if (!ship) throw new Error('WebGL is not available to the recorder');
    ship.update(list);
    box.dataset.motion = cls; box.dataset.secs = String(secs);
  }, [scene, systems, motion, seconds]);
  await sleep(1800); // let the model settle before it is filmed
}
const move = (page) => page.evaluate(() => { const box = document.querySelector('#model'); box.style.animationDuration = `${box.dataset.secs}s`; box.classList.add(box.dataset.motion); });

const loaded = async (page) => { await page.waitForSelector('#loading', { state: 'hidden' }); await page.waitForSelector('.crew-card'); await sleep(900); };
const openFlag = async (page, name) => {
  const card = page.locator(`details.feature[data-f="${name}"]`);
  if (!(await card.evaluate((d) => d.open))) await card.locator('> summary').click();
  await sleep(600);
};

const OXY = 'oxygen-crisis';
const SHOP = 'checkout-meltdown';
const live = { kind: 'ribbon', text: 'Live capture · self-hosted Flagsmith', cls: 'right', style: { top: 'auto', bottom: '24px' } };

/* ---------------- the scenes ---------------- */
const SCENES = {
  async cold() {
    const state = await fresh(OXY);
    const failing = state.crew.filter((c) => c.failing).length;
    await simple('cold', STAGE, async (s) => {
      await openStage(s.page, `<div class="glow"></div><div id="model"></div><div class="big" style="opacity:0">${failing}/${state.crew.length}<small>AT RISK</small></div><div class="tag">INCIDENT SIMULATION</div><div class="crew">${state.crew.map(() => '<i></i>').join('')}</div>`);
      await stageShip(s.page, 'space', state.systems, 'push', lengthOf('cold') + 1);
      await s.mark(); await move(s.page);
      const dots = state.crew.map((c, i) => (c.failing ? i : -1)).filter((i) => i >= 0);
      for (let n = 0; n < dots.length; n++) {
        await s.at(0.7 + n * 0.38);
        await s.page.evaluate((i) => document.querySelectorAll('.crew i')[i].classList.add('bad'), dots[n]);
      }
      await s.at(2.7);
      await s.page.evaluate(() => { const el = document.querySelector('.big'); el.style.transition = 'opacity .35s'; el.style.opacity = '1'; });
      await s.at(lengthOf('cold') + 0.2);
    });
  },

  async fork() {
    // the two outcomes are measured now, by really applying each fix and re-evaluating every identity
    const measure = async (action) => {
      const state = await fresh(OXY);
      const { proposalId } = await api(`/missions/${OXY}/proposals`, action);
      const done = await api(`/missions/${OXY}/actions`, { proposalId });
      return { state, collateral: done.state.result.collateral };
    };
    const global = await measure({ type: 'set_flag', feature: 'oxygen_filter_v2', enabled: false });
    const targeted = await measure({ type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits', enabled: false });
    const crew = global.state.crew;
    const grid = (side) => `<div class="grid" id="${side}">${crew.map((c) => `<div class="p${c.failing ? ' hurt' : ''}" data-bad="${c.failing ? 1 : 0}">${c.id.slice(-2)}</div>`).join('')}</div>`;
    const count = (side, n, tone) => `<div class="count ${tone}" id="${side}n">${n}<small>HEALTHY USERS LOSE THE UPGRADE</small></div>`;
    await simple('fork', STAGE, async (s) => {
      await openStage(s.page, `<div class="glow"></div><div class="fork"><div class="side"><h2>Roll it all back</h2>${grid('g')}${count('g', global.collateral, 'red')}</div><div class="side"><h2>Target the segment</h2>${grid('t')}${count('t', targeted.collateral, 'green')}</div></div><div class="foot">TEAL: HAS THE UPGRADE · RED: FAILING · BLUE: RESCUED · DIMMED: LOST IT<br><br>SIMULATED CREW · OUTCOMES MEASURED BY APPLYING EACH FIX IN FLAGSMITH</div>`);
      await s.mark();
      const apply = (side, others) => s.page.evaluate(([id, rest]) => document.querySelectorAll(`#${id} .p`).forEach((p) => { if (p.dataset.bad === '1') p.className = 'p safe'; else if (rest) p.className = 'p lost'; }), [side, others]);
      const show = (id) => s.page.evaluate((i) => document.getElementById(i).classList.add('show'), id);
      await s.at(1.2); await apply('g', false);
      await s.at(3.4); await apply('g', true); await show('gn');
      await s.at(5.2); await apply('t', false); await show('tn');
      await s.at(lengthOf('fork') + 0.2);
    });
    return { global: global.collateral, targeted: targeted.collateral };
  },

  async logo() {
    await simple('logo', STAGE, async (s) => {
      await openStage(s.page, '<div class="glow"></div><div class="brand"><svg class="orbit" viewBox="0 0 1500 640" aria-hidden="true"><ellipse cx="750" cy="320" rx="720" ry="270" fill="none" stroke="rgba(201,204,209,.22)" stroke-width="2"/><circle cx="1470" cy="320" r="7" fill="#e4a324"/></svg><img class="lock" src="/assets/brand/logo/ship-happens-lockup-light.svg" alt=""><div class="url" style="color:#e4a324">Break it here. Not in production.</div></div>');
      await s.page.waitForFunction(() => document.querySelector('img.lock').complete);
      await s.page.evaluate(() => { const b = document.querySelector('.brand'); b.replaceWith(b.cloneNode(true)); }); // restart the entrance
      await s.mark();
      await s.at(lengthOf('logo') + 0.2);
    });
  },

  async app() {
    await fresh(OXY);
    // two takes, so the video does not sit on the loading screen while the incident is set up
    const first = 4.6;
    const rest = lengthOf('app') - first;
    const a = await take('app-a', APP, async (s) => {
      await s.page.goto(BRIDGE); await s.page.waitForSelector('#missions .mission-card'); await sleep(1800);
      await s.mark();
      await s.add(live);
      await s.at(2.2); await s.page.click(`.mission-card[data-id="${OXY}"]`);
      await s.at(first + 0.2);
    });
    const b = await take('app-b', APP, async (s) => {
      await s.page.goto(`${BRIDGE}/?mission=${OXY}`); await loaded(s.page);
      await s.mark();
      await s.add(live);
      await s.at(2.0); await s.add({ kind: 'title', text: 'Driven by real flag evaluations', cls: 'boxed', style: { top: '172px' } });
      await s.at(rest + 0.2);
    });
    const parts = [path.join(CLIPS, 'app-a.mp4'), path.join(CLIPS, 'app-b.mp4')];
    cut(a.file, a.zero, first, parts[0]);
    cut(b.file, b.zero, rest, parts[1]);
    join(parts, clip('app'));
  },

  async compare() {
    const state = await fresh(OXY);
    await simple('compare', APP, async (s) => {
      await s.page.goto(`${BRIDGE}/?mission=${OXY}`); await loaded(s.page);
      await s.page.click('.guide [data-g="ack"]').catch(() => {});
      await s.mark();
      const pick = async (selector) => {
        const card = s.page.locator(selector).first();
        const id = (await card.innerText()).match(/crew_\d+/);
        await card.click();
        return id && id[0];
      };
      const label = (c, where) => s.add({ kind: 'card', heading: `${c.id} · ${c.failing ? 'failing' : 'healthy'}`, lines: [[`suit_firmware  ${c.traits.suit_firmware}`, c.failing ? 'bad' : 'ok'], ['oxygen_filter_v2  ON', 'warn']], style: { left: where, top: '455px' } });
      const bad = state.crew.find((c) => c.failing); const good = state.crew.find((c) => !c.failing);
      await s.at(1.4); const first = await pick('.crew-card.fail');
      await s.at(2.0); await label(state.crew.find((c) => c.id === first) || bad, '440px');
      await s.at(4.0); const second = await pick('.crew-card.ok');
      await s.at(4.6); await label(state.crew.find((c) => c.id === second) || good, '790px');
      await s.at(6.2); await s.add({ kind: 'title', text: 'SAME FLAG. DIFFERENT IMPACT.', cls: 'boxed', style: { top: '172px' } });
      await s.at(lengthOf('compare') + 0.2);
    });
  },

  async segment() {
    await fresh(OXY);
    // the rule this scenario provisions in Flagsmith
    const rule = require(path.join(ROOT, 'missions', `${OXY}.json`)).segments.find((x) => x.name === 'legacy-suits');
    await simple('segment', APP, async (s) => {
      await s.page.goto(`${BRIDGE}/?mission=${OXY}`); await loaded(s.page);
      await s.page.click('.guide [data-g="ack"]').catch(() => {});
      await openFlag(s.page, 'oxygen_filter_v2');
      await s.page.locator('[data-sel="oxygen_filter_v2"]').scrollIntoViewIfNeeded();
      await s.mark();
      await s.at(1.6); await s.page.selectOption('[data-sel="oxygen_filter_v2"]', 'legacy-suits');
      await s.at(2.0); await s.ring('[data-sel="oxygen_filter_v2"]');
      const conditions = rule.conditions.map((c) => [`${c.property}  ${c.operator.replace('LESS_THAN', '<')}  ${c.value}`, 'warn']);
      await s.at(3.0); await s.add({ kind: 'card', heading: 'Flagsmith segment · legacy-suits', lines: conditions, style: { left: '440px', top: '455px' } });
      await s.at(lengthOf('segment') + 0.2);
    });
  },

  async propose() {
    await fresh(OXY);
    await simple('propose', APP, async (s) => {
      await s.page.goto(`${BRIDGE}/?mission=${OXY}`); await loaded(s.page);
      await s.page.click('.guide [data-g="ack"]').catch(() => {});
      await openFlag(s.page, 'oxygen_filter_v2');
      await s.page.selectOption('[data-sel="oxygen_filter_v2"]', 'legacy-suits');
      await s.page.locator('details.feature[open] [data-act="segment"][data-en="false"]').scrollIntoViewIfNeeded();
      await s.mark();
      await s.at(1.0); await s.ring('details.feature[open] [data-act="segment"][data-en="false"]');
      await s.at(1.7); await s.clear(); await s.page.click('details.feature[open] [data-act="segment"][data-en="false"]');
      await s.page.waitForSelector('#apYes:not([disabled])');
      await s.at(3.2); await s.add({ kind: 'ribbon', text: 'Estimate before apply · nothing has changed yet' });
      await s.at(lengthOf('propose') + 0.2);
    });
  },

  async recover() {
    await fresh(OXY);
    await simple('recover', APP, async (s) => {
      await s.page.goto(`${BRIDGE}/?mission=${OXY}`); await loaded(s.page);
      await s.page.click('.guide [data-g="ack"]').catch(() => {});
      await openFlag(s.page, 'oxygen_filter_v2');
      await s.page.selectOption('[data-sel="oxygen_filter_v2"]', 'legacy-suits');
      await s.page.click('details.feature[open] [data-act="segment"][data-en="false"]');
      await s.page.waitForSelector('#apYes:not([disabled])');
      const before = (await stateOf(OXY)).crew.filter((c) => c.failing).length;
      await s.mark();
      await s.at(1.0); await s.ring('#apYes');
      await s.at(1.9); await s.clear(); await s.page.click('#apYes');
      await s.page.waitForSelector('#dlgDebrief[open]');
      const state = await stateOf(OXY);
      const after = state.crew.filter((c) => c.failing).length;
      if (after !== 0 || state.status !== 'resolved') throw new Error(`recovery did not verify: ${after} still failing, ${state.status}`);
      await s.at(4.2); await s.add({ kind: 'card', heading: 'Affected crew, re-evaluated in Flagsmith', lines: [[`${before}  →  ${after}`, 'ok big']], style: { left: '24px', top: '440px' } });
      await s.at(8.2); await s.page.click('#dbClose'); await s.clear();
      await s.add({ kind: 'card', heading: 'Verified', lines: [[`${before}  →  ${after} affected`, 'ok big'], ['healthy crew keep the new filter']], style: { left: '440px', top: '425px' } });
      await s.at(lengthOf('recover') + 0.2);
    });
  },

  async flagsmith() {
    const state = await stateOf(OXY);
    if (state.status !== 'resolved') throw new Error('film "recover" first: this scene shows the override it applied');
    const environment = (await api(`/missions/${OXY}/environment`)).clientKey;
    await simple('flagsmith', APP, async (s) => {
      const { page } = s;
      await page.goto(`${FLAGSMITH}/login`); await page.waitForSelector('input[name="email"]', { timeout: 30000 });
      await page.fill('input[name="email"]', EMAIL); await page.fill('input[name="password"]', PASSWORD); await page.click('button[type="submit"]'); await sleep(3500);
      await page.goto(`${FLAGSMITH}/project/1/environment/${environment}/features`); await sleep(3500);
      await page.click('text=oxygen_filter_v2 >> nth=0'); await sleep(1500);
      await page.locator('text="Segment Overrides" >> visible=true').first().click(); await sleep(1800);
      await s.mark();
      await s.add({ kind: 'ribbon', text: 'Flagsmith dashboard · the same override', style: { top: 'auto', bottom: '24px' } });
      await s.at(5.4); await page.locator('text="Health" >> visible=true').first().click();
      await s.at(6.2); await s.clear(); await s.add({ kind: 'ribbon', text: 'Flagsmith Feature Health · mitigated, not repaired', style: { top: 'auto', bottom: '24px' } });
      await s.at(lengthOf('flagsmith') + 0.2);
    });
  },

  async checkout() {
    const state = await fresh(SHOP);
    const mission = require(path.join(ROOT, 'missions', `${SHOP}.json`));
    const first = 3.6;
    const a = await take('checkout-a', STAGE, async (s) => {
      await openStage(s.page, '<div class="glow"></div><div id="model"></div><div class="tag">SECOND SCENARIO · SAME ENGINE</div>');
      await stageShip(s.page, 'commerce', state.systems, 'pull', first + 1);
      await s.mark(); await move(s.page);
      await s.at(first + 0.2);
    });
    const b = await take('checkout-b', APP, async (s) => {
      await s.page.goto(`${BRIDGE}/?mission=${SHOP}`); await loaded(s.page);
      await s.page.click('.guide [data-g="ack"]').catch(() => {});
      await s.mark();
      const segment = mission.segments.find((x) => x.name === mission.solution.segment);
      const c = segment.conditions[0];
      await s.at(1.2); await s.add({ kind: 'card', heading: `missions/${SHOP}.json (excerpt)`, lines: [[`"feature": "${mission.features[0].name}"`], [`"segment": "${segment.name}"`], [`"${c.property}" ${c.operator} "${c.value}"`, 'warn'], ['"scene": "commerce"']], style: { left: '440px', top: '372px' } });
      await s.at(lengthOf('checkout') - first + 0.2);
    });
    const parts = [path.join(CLIPS, 'checkout-a.mp4'), path.join(CLIPS, 'checkout-b.mp4')];
    cut(a.file, a.zero, first, parts[0]);
    cut(b.file, b.zero, lengthOf('checkout') - first, parts[1]);
    join(parts, clip('checkout'));
  },

  async agent() {
    // use whatever model a local server offers; nothing is built in
    const found = await api('/models');
    if (!found.current) {
      const wanted = process.env.TRAILER_MODEL;
      const server = found.servers.find((x) => !x.remote && x.models.some((m) => m.tools !== false));
      if (!server) throw new Error('no local model server found');
      await api('/model', { provider: server.id, model: wanted || server.models.find((m) => m.tools !== false).id });
    }
    const { model } = await api('/agent');
    const head = 4.2;
    const tail = lengthOf('agent') - head;
    let ready = 0; let took = 0; let byModel = false;
    for (let attempt = 1; attempt <= 4 && !byModel; attempt++) {
      await fresh(SHOP);
      const t = await take('agent', APP, async (s) => {
        await s.page.goto(`${BRIDGE}/?mission=${SHOP}`); await loaded(s.page);
        await s.page.click('.guide [data-g="ack"]').catch(() => {});
        await s.mark();
        await s.at(0.5); await s.page.click('#btnAgent');
        const asked = Date.now();
        await s.at(1.4); await s.add({ kind: 'ribbon', text: `Local model · ${model} · read-only tools` });
        await s.at(head + 0.3);
        await s.page.waitForSelector('#agReview:not([hidden])', { timeout: 240000 });
        took = Math.round((Date.now() - asked) / 1000);
        byModel = (await s.page.textContent('#agSource')).startsWith('Investigated by the model');
        await s.clear();
        await s.add({ kind: 'ribbon', text: `Waiting cut · this run took ${took} s` });
        await sleep(500);
        ready = s.since() - 0.3;
        await s.at(ready + 3.2); await s.add({ kind: 'card', heading: 'How far to trust it', lines: [['A SUSPECT,', 'warn big'], ['NOT CERTAINTY', 'warn big']], style: { left: '24px', top: '380px' } });
        await s.at(ready + 5.6); await s.clear(); await s.page.click('#agReview');
        await s.page.waitForSelector('#apYes:not([disabled])');
        await s.at(ready + 6.3); await s.add({ kind: 'ribbon', text: 'A person approves every change' });
        await s.at(ready + tail + 0.2);
      });
      if (!byModel) { console.warn(`attempt ${attempt}: the model did not finish this one; filming again`); continue; }
      const parts = [path.join(CLIPS, 'agent-a.mp4'), path.join(CLIPS, 'agent-b.mp4')];
      cut(t.file, t.zero, head, parts[0]);
      cut(t.file, t.zero + ready, tail, parts[1]);
      join(parts, clip('agent'));
    }
    if (!byModel) throw new Error('the model did not produce a proposal in 4 attempts');
    return { model, seconds: took };
  },

  async cli() {
    const run = await require('../demo-own-project')({ flagsmith: FLAGSMITH, email: EMAIL, password: PASSWORD, model: '' });
    fs.writeFileSync(path.join(WORK, 'cli-output.txt'), `${run.check}\n${run.output}`);
    await simple('cli', STAGE, async (s) => {
      await s.page.setContent(termHtml);
      await s.page.addStyleTag({ content: 'pre{font-size:22px}' });
      await s.page.evaluate(() => { document.querySelector('#name').textContent = 'a separate test organisation · synthetic incident report'; });
      const print = (command, output) => s.page.evaluate(([cmd, text]) => {
        const out = document.querySelector('#out');
        out.replaceChildren(...[cmd, ...text.trimEnd().split('\n')].map((line, i) => {
          const span = document.createElement('span');
          span.textContent = line || ' ';
          if (!i) span.className = 'cmd';
          else if (/nothing was changed|read-only|unconfirmed/i.test(line)) span.className = 'hot';
          return span;
        }));
      }, [command, output]);
      await s.mark();
      await print('$ node --env-file=triage.env connect/triage.js check', run.check);
      await s.add({ kind: 'ribbon', text: 'Real output · --rules (no model) · read-only until confirmed', style: { top: 'auto', bottom: '60px' } });
      await s.at(2.8); await print(`$ node --env-file=triage.env connect/triage.js run incident.example.csv${run.flags}`, run.output);
      await s.at(5.4);
      // long output is scrolled, never shortened
      await s.page.evaluate(() => {
        const win = document.querySelector('.win'); const out = document.querySelector('#out');
        const over = out.scrollHeight - (win.clientHeight - document.querySelector('.bar').offsetHeight);
        if (over > 0) { out.style.transition = 'transform 3.2s ease-in-out'; out.style.transform = `translateY(${-over}px)`; }
      });
      await s.at(lengthOf('cli') + 0.2);
    });
  },

  async experiment() {
    const environment = (await api(`/missions/${OXY}/environment`)).clientKey;
    await simple('experiment', APP, async (s) => {
      const { page } = s;
      await page.goto(`${FLAGSMITH}/login`); await page.waitForSelector('input[name="email"]', { timeout: 30000 });
      await page.fill('input[name="email"]', EMAIL); await page.fill('input[name="password"]', PASSWORD); await page.click('button[type="submit"]'); await sleep(3500);
      await page.goto(`${FLAGSMITH}/project/1/environment/${environment}/experiments`); await sleep(3500);
      await page.click('text=Guide with spotlight and reasons vs plain guide'); await sleep(4500);
      // the interval is read off Flagsmith's own results table, which the label then states in full
      const interval = /\[\s*(-?[\d.]+)%\s*,\s*(-?[\d.]+)%\s*\]/.exec(await page.innerText('body'));
      if (!interval) throw new Error('no credible interval on the results page');
      await s.mark();
      await s.add({ kind: 'ribbon', text: `240 scripted bots, not people · lift 95% credible interval ${interval[1]}% to ${interval[2]}%`, style: { top: 'auto', bottom: '24px' } });
      await s.at(3.2); await page.mouse.move(800, 500);
      for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 45); await sleep(90); }
      await s.at(lengthOf('experiment') + 0.2);
    });
  },

  async skill() {
    // a transcript of the measured run, from docs/agent-run: shown as a record, not performed again
    const record = fs.readFileSync(path.join(ROOT, 'docs', 'agent-run', 'run-2026-11-29.md'), 'utf8');
    const proposed = 'flagsmith flag update oxygen_filter_v2 --disable --segment legacy-suits --yes';
    if (!record.includes(proposed) || !record.includes('43,966')) throw new Error('the run record no longer matches this scene');
    const steps = [
      [['# 1  investigate: 7 read-only CLI calls', 'dim'], ['$ flagsmith flag get oxygen_filter_v2', 'cmd'], ['$ flagsmith eval oxygen_filter_v2 --identity crew_02 …', 'cmd'], ['$ flagsmith segment list', 'cmd'], ['    legacy-suits: suit_firmware LESS_THAN 3', '']],
      [['', ''], ['# 2  propose, then stop', 'dim'], [`    ${proposed}`, ''], ['    rollback: flagsmith flag delete oxygen_filter_v2 --segment legacy-suits --yes', 'dim']],
      [['', ''], ['# 3  the engineer chose: "Yes, apply this command"', 'hot']],
      [['', ''], ['# 4  apply, then verify', 'dim'], [`$ ${proposed}`, 'cmd'], ['    crew_02  {"enabled":false,"reason":"TARGETING_MATCH; segment=legacy-suits"}', ''], ['    crew_08  {"enabled":true,"reason":"DEFAULT"}', '']],
    ];
    await simple('skill', STAGE, async (s) => {
      await s.page.setContent(termHtml);
      await s.page.addStyleTag({ content: 'pre{font-size:25px;line-height:1.75}' });
      await s.page.evaluate(() => { document.querySelector('#name').textContent = 'recorded agent skill run · docs/agent-run/run-2026-11-29.md (excerpt)'; });
      await s.page.addStyleTag({ content: '.flow{position:fixed;right:150px;top:230px;display:flex;flex-direction:column;gap:30px;font:800 40px "Segoe UI",sans-serif}.flow div{display:flex;align-items:center;gap:22px;color:#3d4b5c;transition:color .35s,transform .35s}.flow b{width:56px;height:56px;border-radius:50%;border:3px solid #263445;display:grid;place-items:center;font-size:28px;transition:all .35s}.flow div.on{color:#f2f6fa;transform:translateX(-14px)}.flow div.on b{background:#2ee6bd;border-color:#2ee6bd;color:#03221b;box-shadow:0 0 34px rgba(46,230,189,.65)}.flow div.human.on b{background:#e4a324;border-color:#e4a324;box-shadow:0 0 40px rgba(228,163,36,.8)}' });
      await s.page.evaluate(() => { const flow = document.createElement('div'); flow.className = 'flow'; for (const [name, cls] of [['Investigate', ''], ['Propose', ''], ['Human says yes', 'human'], ['Apply', ''], ['Verify', '']]) { const row = document.createElement('div'); row.className = cls; const dot = document.createElement('b'); dot.textContent = '✓'; row.append(dot, document.createTextNode(name)); flow.append(row); } document.body.append(flow); });
      const tick = (n) => s.page.evaluate((i) => document.querySelectorAll('.flow div')[i].classList.add('on'), n);
      await s.mark();
      for (let i = 0; i < steps.length; i++) {
        await s.at(0.2 + i * 1.2);
        await s.page.evaluate((lines) => { for (const [text, cls] of lines) { const span = document.createElement('span'); span.textContent = text || ' '; span.className = cls; document.querySelector('#out').append(span); } }, steps[i]);
        if (i < 3) await tick(i);
      }
      await s.at(4.5); await tick(3); await s.at(5.1); await tick(4);
      await s.at(5.4); await s.add({ kind: 'ribbon', text: '43,966 tokens: the measured investigation stage only', style: { top: 'auto', bottom: '60px' } });
      await s.at(lengthOf('skill') + 0.2);
    });
  },

  async end() {
    // which crew were failing, then the targeted fix really applied: every light that turns green was verified
    const hurt = new Set((await fresh(OXY)).crew.map((c, i) => (c.failing ? i : -1)).filter((i) => i >= 0));
    const { proposalId } = await api(`/missions/${OXY}/proposals`, { type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits', enabled: false });
    await api(`/missions/${OXY}/actions`, { proposalId });
    const state = await stateOf(OXY);
    if (state.crew.some((c) => c.failing)) throw new Error('the finale needs a recovered ship');
    await simple('end', STAGE, async (s) => {
      const dots = state.crew.map((c, i) => `<i class="${hurt.has(i) ? 'bad' : ''}" style="opacity:.35"></i>`).join('');
      await openStage(s.page, `<div class="glow"></div><div id="model"></div><div class="crew">${dots}</div><div class="tag">INCIDENT SIMULATION</div><div class="big" style="color:#57e3a4;opacity:0"><span id="n">0</span>/${state.crew.length}<small style="color:#57e3a4">CREW STABLE</small></div>
        <div class="brand finale"><img class="lock" src="/assets/brand/logo/ship-happens-lockup-light.svg" alt=""><div class="url" style="color:#e4a324;font-size:46px">Break it here. Not in production.</div><div class="url">github.com/Akshtale/Ship-Happens</div><div class="sub">OPEN SOURCE · SELF-HOSTED FLAGSMITH</div></div><div id="pal"></div>`);
      await s.page.addStyleTag({ url: '/css/shippy.css' });
      await s.page.addStyleTag({ content: '.finale{opacity:0}.finale.go{opacity:1}.finale:not(.go) *{animation:none!important}.finale.go img.lock{animation:slam .75s cubic-bezier(.2,1.5,.35,1) both}@keyframes slam{from{transform:scale(2.1);opacity:0;filter:blur(14px)}to{transform:scale(1);opacity:1;filter:blur(0)}}.flash{position:fixed;inset:0;background:#fff3d6;animation:flash .7s ease-out forwards}@keyframes flash{from{opacity:.75}to{opacity:0}}#model,.crew,.big,.tag{transition:opacity .6s}.crew{bottom:130px}.burst{position:fixed;left:50%;top:40%;width:12px;height:12px;border-radius:50%;background:#e4a324;animation:burst 1.4s cubic-bezier(.1,.8,.3,1) forwards}@keyframes burst{to{transform:translate(var(--x),var(--y)) scale(.2);opacity:0}}#pal{position:fixed;right:170px;bottom:110px;width:200px;height:200px;opacity:0;transform:translateY(90px) scale(.5);transition:opacity .5s,transform .65s cubic-bezier(.2,1.6,.4,1)}#pal.in{opacity:1;transform:none}#pal>*:not(i){width:100%;height:100%}' });
      await stageShip(s.page, 'space', state.systems, 'pull', 4.6);
      await s.page.evaluate(async () => { const { createDirector } = await import('/js/shippy-face.js'); window.__pal = createDirector(); window.__pal.add(document.querySelector('#pal'), { follow: false }); });
      await s.page.waitForFunction(() => document.querySelector('img.lock').complete);
      await s.mark(); await move(s.page);
      await s.page.evaluate(() => { document.querySelector('.big').style.opacity = '1'; });
      for (let i = 0; i < state.crew.length; i++) {
        await s.at(0.55 + i * 0.2);
        await s.page.evaluate((k) => { const dot = document.querySelectorAll('.crew i')[k]; dot.classList.remove('bad'); dot.style.opacity = '1'; dot.animate([{ transform: 'scale(2)' }, { transform: 'scale(1)' }], { duration: 300 }); document.querySelector('#n').textContent = String(k + 1); }, i);
      }
      await s.at(3.4);
      await s.page.evaluate(() => {
        for (const el of document.querySelectorAll('#model,.crew,.big,.tag')) el.style.opacity = '0';
        document.querySelector('.finale').classList.add('go');
        const flash = document.createElement('div'); flash.className = 'flash'; document.body.append(flash);
        for (let i = 0; i < 70; i++) {
          const spark = document.createElement('i'); spark.className = 'burst';
          const angle = Math.random() * Math.PI * 2; const reach = 300 + Math.random() * 750;
          spark.style.setProperty('--x', `${Math.cos(angle) * reach}px`); spark.style.setProperty('--y', `${Math.sin(angle) * reach}px`);
          if (i % 3 === 0) spark.style.background = '#2ee6bd';
          document.body.append(spark);
        }
      });
      await s.at(4.2); await s.page.evaluate(() => { document.querySelector('#pal').classList.add('in'); window.__pal.play('celebrate', 0); });
      await s.at(6.8); await s.page.evaluate(() => window.__pal.play('wink', 0));
      await s.at(lengthOf('end') + 0.2);
    });
  },
};

(async () => {
  fs.mkdirSync(CLIPS, { recursive: true });
  const wanted = only.length ? only : timeline.scenes.map((s) => s.id);
  browser = await chromium.launch();
  try {
    for (const id of wanted) {
      if (!SCENES[id]) throw new Error(`unknown scene ${id}`);
      const facts = await SCENES[id]();
      console.log(`filmed ${id}${facts ? ` ${JSON.stringify(facts)}` : ''}`);
    }
  } finally {
    await browser.close();
    await api(`/missions/${SHOP}/reset`, {}).catch(() => {});
  }
})().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
