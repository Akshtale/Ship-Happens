#!/usr/bin/env node
'use strict';
// Builds the silent, picture-locked 2:20 trailer from REAL captures of the running app and Flagsmith dashboard.
//   NODE_PATH=$(npm root -g) STUB_FLAGSMITH_UI_FLAGS=1 node scripts/trailer/make-trailer.js [takeId ...]
// Output (git-ignored): docs/trailer/build/{clips/*.mp4, ship-happens-trailer.mp4}; committed: SRT, cue sheet, VO.
//
// How takes are cut precisely: each take is recorded in its own browser context. After setup, a full-screen MAGENTA cover is
// shown, then removed. The last magenta frame in the recording marks t=0 of the take; ffmpeg trims exactly `dur` seconds from there.
// Overlays (captions, headlines, outlines, cursor) are drawn in the page's top layer so they sit above dialogs.
// Nothing here fabricates app state: every number on screen is what the running app/Flagsmith rendered.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const BEATS = require('./beats');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'docs', 'trailer', 'build');
const CLIPS = path.join(OUT, 'clips');
const RAW = path.join(OUT, 'raw');
const BRIDGE = process.env.BRIDGE_URL || 'http://localhost:3000';
const FS = process.env.FLAGSMITH_PUBLIC_URL || 'http://localhost:8000';
const EMAIL = process.env.ADMIN_EMAIL || 'captain@ship.happens';
const PASSWORD = process.env.ADMIN_PASSWORD || 'Str0ng-Passw0rd!';
const W = 1920, H = 1080, FPS = 30;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const font = (f) => 'data:font/woff2;base64,' + fs.readFileSync(path.join(__dirname, 'fonts', f)).toString('base64');


/* ------------------------------------------------------------------ in-page overlay ------------------------------------------------------------------ */
function overlayInit(fontCss) {
  if (window.__tr) return;
  const CSS = `
  ${fontCss}
  #tr-layer{position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:transparent;overflow:visible;pointer-events:none;color:#F5EFE4}
  #tr-cover{position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:#ff00ff;pointer-events:none}
  .tr-head{position:absolute;left:120px;top:90px;max-width:1100px;opacity:0;transform:translateY(8px);transition:opacity .18s ease-out,transform .18s ease-out;padding:14px 22px 14px 24px;background:rgba(11,16,24,.82);border-left:6px solid var(--c);border-radius:6px}
  .tr-head.on{opacity:1;transform:none}
  .tr-head.tr{left:auto;right:120px;text-align:right;border-left:0;border-right:6px solid var(--c)}
  .tr-head.sm b{font-size:50px}
  .tr-head.tc{left:50%;right:auto;top:64px;transform:translateX(-50%) translateY(8px);text-align:center;border-left:0;border-bottom:6px solid var(--c)}
  .tr-head.tc.on{transform:translateX(-50%)}
  .tr-head,.tr-sub{z-index:5}
  .tr-spot{position:absolute;border-radius:10px;box-shadow:0 0 0 9999px rgba(11,16,24,.64),0 0 0 3px var(--c);opacity:0;transition:opacity .2s}
  .tr-spot.on{opacity:1}
  .tr-dim{position:absolute;inset:0;background:rgba(11,16,24,.74);opacity:0;transition:opacity .2s}
  .tr-dim.on{opacity:1}
  .tr-cmp{position:absolute;top:230px;width:780px;opacity:0;transform:translateY(10px);transition:opacity .18s ease-out,transform .18s ease-out;padding:20px 22px 12px;background:#111820;border:3px solid var(--c);border-radius:14px;overflow:hidden}
  .tr-cmp.on{opacity:1;transform:none}
  .tr-cmp h4{margin:0 0 12px;font:700 40px/1 "Space Grotesk",sans-serif;letter-spacing:.02em;color:var(--c);text-transform:uppercase}
  .tr-cmp .body{transform:scale(1.5);transform-origin:top left;width:calc(100% / 1.5);height:560px;overflow:hidden}
  .tr-head b{display:block;font:700 62px/1.05 "Space Grotesk",sans-serif;letter-spacing:.01em;white-space:pre-line;text-transform:uppercase;color:#F5EFE4}
  .tr-head b.mono{font:500 50px/1.1 "IBM Plex Mono",monospace;text-transform:none}
  .tr-head i{display:block;margin-top:8px;font:500 30px/1.2 "IBM Plex Mono",monospace;font-style:normal;letter-spacing:.06em;color:var(--c)}
  .tr-sub{position:absolute;left:50%;bottom:92px;transform:translateX(-50%);width:max-content;max-width:1500px;text-align:center;opacity:0;padding:12px 28px;background:rgba(11,16,24,.8);border-radius:10px;font:500 56px/1.22 "Inter",sans-serif;color:#F5EFE4;white-space:pre-line}
  .tr-sub.on{opacity:1;transition:opacity .12s ease-out}
  .tr-badge{position:absolute;right:120px;bottom:40px;font:500 20px "IBM Plex Mono",monospace;letter-spacing:.12em;color:#A6C99B;opacity:.9;text-transform:uppercase}
  .tr-out{position:absolute;border:3px solid var(--c);border-radius:8px;box-shadow:0 0 0 2px rgba(11,16,24,.55);opacity:0;transition:opacity .12s ease-out}
  .tr-out.on{opacity:1}
  .tr-ul{position:absolute;height:3px;background:var(--c);opacity:0;transition:opacity .12s ease-out}
  .tr-ul.on{opacity:1}
  #tr-cursor{position:absolute;left:0;top:0;width:34px;height:34px;margin:-6px 0 0 -6px;opacity:0;transition:transform .12s ease-out,opacity .2s}
  #tr-cursor svg{filter:drop-shadow(0 2px 3px rgba(0,0,0,.6))}
  #tr-cursor.press{transform:scale(.82)}
  `;
  const tone = { bad: '#F05C50', ok: '#A6C99B', warn: '#E8AC58', cream: '#F5EFE4' };
  const T = (window.__tr = { t0: 0, timers: [], on: false });
  T.ensure = () => {
    if (document.getElementById('tr-layer')) return;
    const st = document.createElement('style'); st.textContent = CSS; document.documentElement.append(st);
    const layer = document.createElement('div'); layer.id = 'tr-layer'; layer.setAttribute('popover', 'manual'); document.documentElement.append(layer);
    layer.innerHTML = '<div id="tr-cursor"><svg width="34" height="34" viewBox="0 0 34 34"><path d="M6 4l20 11-9 2.5L12.5 27z" fill="#F5EFE4" stroke="#0B1018" stroke-width="2" stroke-linejoin="round"/><circle cx="6" cy="4" r="9" fill="none" stroke="#F47A59" stroke-width="2" opacity=".85"/></svg></div>';
    layer.showPopover();
    const up = () => { try { layer.hidePopover(); layer.showPopover(); } catch (e) { /* ignore */ } };
    new MutationObserver(up).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['open'] });
    document.addEventListener('mousemove', (e) => { const c = document.getElementById('tr-cursor'); c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; c.style.opacity = T.cursor === false ? 0 : 1; }, true);
    T.layer = layer;
  };
  T.cover = (on) => {
    let c = document.getElementById('tr-cover');
    if (on) { if (!c) { c = document.createElement('div'); c.id = 'tr-cover'; c.setAttribute('popover', 'manual'); document.documentElement.append(c); } c.showPopover(); }
    else if (c) { try { c.hidePopover(); } catch (e) { /* ignore */ } c.remove(); }
  };
  const add = (cls, html, style) => { const d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; if (style) d.style.cssText = style; T.layer.append(d); return d; };
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  T.clear = () => { T.timers.forEach(clearTimeout); T.timers = []; T.layer.querySelectorAll('.tr-head,.tr-sub,.tr-out,.tr-ul,.tr-badge,.tr-spot,.tr-dim,.tr-cmp').forEach((e) => e.remove()); };
  T.at = (sec, fn) => T.timers.push(setTimeout(fn, Math.max(0, sec * 1000 - (performance.now() - T.t0))));
  T.start = (cfg) => {
    T.ensure(); T.clear(); T.t0 = performance.now(); T.cursor = cfg.cursor !== false;
    if (cfg.badge) add('tr-badge', 'Live capture · self-hosted Flagsmith');
    for (const h of cfg.heads || []) {
      const d = add('tr-head' + (h.pos === 'tr' ? ' tr sm' : h.pos === 'tc' ? ' tc' : ''), `<b class="${h.mono ? 'mono' : ''}">${esc(h.text)}</b>${h.sub ? `<i>${esc(h.sub)}</i>` : ''}`, `--c:${tone[h.tone] || tone.cream}`);
      T.at(h.a, () => d.classList.add('on')); T.at(h.b, () => d.classList.remove('on'));
    }
    for (const c of cfg.cues || []) {
      const d = add('tr-sub', esc(c.text));
      T.at(c.a, () => d.classList.add('on')); T.at(c.b, () => d.classList.remove('on'));
    }
  };
  // outline a live element (rect is measured when shown, so it follows layout)
  T.outline = (sel, o = {}) => {
    const el = typeof sel === 'string' ? document.querySelector(sel) : sel; if (!el) return false;
    const r = el.getBoundingClientRect(); const p = o.pad ?? 6;
    const d = add(o.underline ? 'tr-ul' : 'tr-out', '', `--c:${tone[o.tone || 'warn']};left:${r.left - p}px;top:${o.underline ? r.bottom + 2 : r.top - p}px;width:${r.width + 2 * p}px;${o.underline ? '' : `height:${r.height + 2 * p}px`}`);
    requestAnimationFrame(() => d.classList.add('on'));
    if (o.ms) setTimeout(() => d.remove(), o.ms);
    return true;
  };
  // dim everything except one element (outlined spotlight, no blur)
  T.spot = (sel, o = {}) => {
    const el = typeof sel === 'string' ? document.querySelector(sel) : sel; if (!el) return false;
    const r = el.getBoundingClientRect(); const p = o.pad ?? 10;
    const d = add('tr-spot', '', `--c:${tone[o.tone || 'warn']};left:${r.left - p}px;top:${r.top - p}px;width:${r.width + 2 * p}px;height:${r.height + 2 * p}px`);
    requestAnimationFrame(() => d.classList.add('on')); return true;
  };
  // side-by-side: a labelled clone of the app's OWN rendered element (e.g. the crew inspector)
  T.cmp = (side, sel, label, col) => {
    const src = document.querySelector(sel); if (!src) return false;
    if (!T.layer.querySelector('.tr-dim')) { const dm = add('tr-dim'); requestAnimationFrame(() => dm.classList.add('on')); }
    const d = add('tr-cmp', '', `--c:${col};${side === 'l' ? 'left:110px' : 'right:110px'}`);
    const h = document.createElement('h4'); h.textContent = label;
    const b = document.createElement('div'); b.className = 'body'; const c = src.cloneNode(true); c.removeAttribute('id'); b.append(c);
    d.append(h, b); requestAnimationFrame(() => d.classList.add('on')); return true;
  };
  T.zoom = (scale, originSel, ms = 200, targetSel = '#game', anchor) => {
    const t = document.querySelector(targetSel); if (!t) return;
    const o = originSel ? document.querySelector(originSel) : null;
    if (o) { const r = o.getBoundingClientRect(); const tr = t.getBoundingClientRect(); const ox = anchor === 'tr' ? r.right : r.left + r.width / 2; const oy = anchor === 'tr' ? r.top : r.top + r.height / 2; t.style.transformOrigin = `${ox - tr.left}px ${oy - tr.top}px`; }
    t.style.transition = `transform ${ms}ms ${ms > 1000 ? 'linear' : 'cubic-bezier(.2,.8,.2,1)'}`; t.style.transform = `scale(${scale})`;
  };
  T.press = () => { const c = document.getElementById('tr-cursor'); c.classList.add('press'); setTimeout(() => c.classList.remove('press'), 150); };
}

/* ------------------------------------------------------------------ capture helpers ------------------------------------------------------------------ */
const api = async (method, p, body) => {
  const r = await fetch(BRIDGE + '/api' + p, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
};
const fixViaApi = async (id = 'oxygen-crisis') => {
  const p = await api('POST', `/missions/${id}/proposals`, { type: 'segment_override', feature: 'oxygen_filter_v2', segment: 'legacy-suits', enabled: false });
  return api('POST', `/missions/${id}/actions`, { proposalId: p.proposalId, approver: 'trailer' });
};

async function newTake(browser, id) {
  fs.mkdirSync(RAW, { recursive: true });
  const dir = path.join(RAW, id); fs.rmSync(dir, { recursive: true, force: true });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir, size: { width: W, height: H } }, bypassCSP: true, deviceScaleFactor: 1 });
  const fontCss = [['Space Grotesk', 700, 'space-grotesk-latin-700-normal.woff2'], ['IBM Plex Mono', 500, 'ibm-plex-mono-latin-500-normal.woff2'], ['Inter', 500, 'inter-latin-500-normal.woff2']]
    .map(([n, w, f]) => `@font-face{font-family:"${n}";font-weight:${w};src:url(${font(f)}) format("woff2")}`).join('');
  await ctx.addInitScript(overlayInit, fontCss);
  // keep the experiment out of the trailer: no exposures or conversions from capture sessions, no coach overlay
  await ctx.route('**/api/experiment/assign', (r) => r.fulfill({ contentType: 'application/json', body: '{"variant":"control","experiment":true}' }));
  await ctx.route('**/api/experiment/event', (r) => r.fulfill({ contentType: 'application/json', body: '{"accepted":true}' }));
  if (process.env.STUB_FLAGSMITH_UI_FLAGS === '1') {
    await ctx.route(/(edge\.)?api\.flagsmith\.com/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: /identities/.test(r.request().url()) ? '{"flags":[],"traits":[]}' : '[]' }));
  }
  const page = await ctx.newPage();
  return { ctx, page, dir };
}

function makeHelpers(page) {
  const Hh = { t0: 0, x: 960, y: 540 };
  Hh.at = async (s) => { const ms = s * 1000 - (Date.now() - Hh.t0); if (ms > 0) await sleep(ms); };
  Hh.glide = async (sel, ms = 600, o = {}) => {
    const box = typeof sel === 'string' ? await page.locator(sel).first().boundingBox() : sel;
    const tx = box.x + (o.fx ?? 0.5) * box.width, ty = box.y + (o.fy ?? 0.5) * box.height;
    const steps = Math.max(6, Math.round(ms / 16));
    for (let i = 1; i <= steps; i++) { const k = 1 - Math.pow(1 - i / steps, 3); await page.mouse.move(Hh.x + (tx - Hh.x) * k, Hh.y + (ty - Hh.y) * k); await sleep(ms / steps); }
    Hh.x = tx; Hh.y = ty;
  };
  Hh.click = async (sel, ms = 600, o = {}) => { await Hh.glide(sel, ms, o); await page.evaluate(() => window.__tr.press()); await sleep(90); await page.mouse.down(); await sleep(60); await page.mouse.up(); };
  Hh.tr = (fn, ...args) => page.evaluate(([f, a]) => window.__tr[f](...a), [fn, args]);
  return Hh;
}

// Cover, then cut: setup is hidden by the magenta cover so the take starts on an exact frame.
async function reveal(page, Hh, take, opts = {}) {
  await page.evaluate(() => { window.__tr.ensure(); window.__tr.cover(true); });
  await sleep(450);
  await page.evaluate(() => window.__tr.cover(false));
  Hh.t0 = Date.now();
  const heads = (take.head || []).map((h) => ({ ...h }));
  await page.evaluate((cfg) => window.__tr.start(cfg), { heads, cues: [], badge: opts.badge !== false, cursor: opts.cursor !== false });
}

function detectT0(webm) {
  const raw = cp.execFileSync('ffmpeg', ['-v', 'error', '-i', webm, '-vf', 'fps=25,scale=32:18', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 29 });
  const fb = 32 * 18 * 3; let last = -1;
  for (let i = 0; i * fb + fb <= raw.length; i++) {
    let r = 0, g = 0, b = 0; for (let j = 0; j < fb; j += 3) { r += raw[i * fb + j]; g += raw[i * fb + j + 1]; b += raw[i * fb + j + 2]; }
    const n = fb / 3; r /= n; g /= n; b /= n;
    if (r > 235 && g < 30 && b > 235) last = i;
  }
  if (last < 0) throw new Error('no sync cover found in ' + webm);
  return (last + 1) / 25;
}

function encode(webm, t0, dur, out) {
  fs.mkdirSync(CLIPS, { recursive: true });
  cp.execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', t0.toFixed(3), '-i', webm, '-t', String(dur), '-vf', `fps=${FPS},scale=${W}:${H}:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-crf', '16', '-preset', 'fast', '-an', out]);
}

/* ------------------------------------------------------------------ the takes ------------------------------------------------------------------ */
const FAIL = '.crew-card.fail', OK = '.crew-card.ok', OVR_OFF = '[data-act="segment"][data-f="oxygen_filter_v2"][data-en="false"]', GLOBAL_OFF = '[data-act="global"][data-f="oxygen_filter_v2"]';

async function openMission(page, id = 'oxygen-crisis') {
  await page.goto(`${BRIDGE}/?mission=${id}`); await page.waitForSelector('.crew-card'); await page.waitForSelector('#features .feature');
}
async function flagsmithLogin(page) {
  await page.goto(`${FS}/login`); await page.waitForSelector('input[name="email"]', { timeout: 20000 });
  await page.fill('input[name="email"]', EMAIL); await page.fill('input[name="password"]', PASSWORD);
  await page.click('button[type="submit"]'); await sleep(3500);
}
const envKey = async (id) => (await api('GET', `/missions/${id}/environment`)).clientKey;
const termHtml = (lines) => `<!doctype html><meta charset=utf-8><body style="margin:0;background:#0B1018"><div id="t" style="position:absolute;left:120px;top:215px;right:120px;font:500 25px/1.4 'IBM Plex Mono',monospace;color:#F5EFE4;white-space:pre-wrap"></div>`;

const dlgZoom = (page, sel, k = 1.3, dy = -30) => page.evaluate(([q, kk, y]) => { const b = document.querySelector(q); b.style.transition = 'transform .25s cubic-bezier(.2,.8,.2,1)'; b.style.transform = `translateY(${y}px) scale(${kk})`; }, [sel, k, dy]);

const TAKES = {
  // Oversized hook graphic. The numbers are read from the live mission state.
  async '01a-hook'(page, Hh, take) {
    const st = await api('POST', '/missions/oxygen-crisis/start', {});
    await page.setContent(`<!doctype html><meta charset=utf-8><style>html,body{margin:0;height:100%;background:#0B1018}</style><body><div style="position:fixed;inset:0;display:grid;place-items:center;text-align:center;background:radial-gradient(1300px 760px at 50% 46%,#3a1417 0%,#0B1018 72%)"><div id="g" style="transform:scale(.94);opacity:0;transition:transform .2s cubic-bezier(.2,.8,.2,1),opacity .12s"><div style="font:700 560px/.88 'Space Grotesk',sans-serif;color:#F05C50;letter-spacing:-.02em">${st.affected}/${st.total}</div><div style="font:700 120px/1 'Space Grotesk',sans-serif;color:#F5EFE4;letter-spacing:.05em">CREW AT RISK</div><div style="margin-top:30px;font:500 34px 'IBM Plex Mono',monospace;color:#E8AC58;letter-spacing:.22em">OXYGEN FAILURE · TRAINING SIMULATION</div></div></div>`);
    await page.evaluate(() => window.__tr.ensure()); await sleep(500);
    await reveal(page, Hh, take, { cursor: false, badge: false });
    await page.evaluate(() => { const g = document.getElementById('g'); g.style.opacity = 1; g.style.transform = 'none'; });
    await Hh.at(2.9);
  },

  async '01-cold'(page, Hh, take) {
    await openMission(page);
    await page.waitForSelector('.sys.CRITICAL', { timeout: 50000 }); // wait until the APP says oxygen is critical
    await page.evaluate(() => { document.querySelector('.coach')?.remove(); window.__tr.ensure(); const t = document.querySelector('#game'); t.style.transformOrigin = '0 120px'; t.style.transform = 'scale(1.55)'; });
    await reveal(page, Hh, take, { cursor: false });
    await Hh.at(2.9);
  },

  async '02-twist'(page, Hh, take) {
    await openMission(page); await sleep(3500);
    await reveal(page, Hh, take);
    await Hh.at(0.5); await Hh.click(FAIL, 500);
    await sleep(250); await Hh.tr('zoom', 1.3, '#inspector', 220, '#game', 'tr');
    await Hh.at(4.9); await page.evaluate(() => window.__tr.outline('#inspector .eval-row:first-of-type', { tone: 'bad', pad: 8 }));
    await Hh.at(6.5);
  },

  async '03-title'(page, Hh, take) {
    await page.goto(BRIDGE + '/'); await page.waitForSelector('.mission-card[data-id="oxygen-crisis"]'); await sleep(2000);
    await page.evaluate(() => {
      window.__tr.ensure();
      const c = document.createElement('div'); c.id = 'tr-title';
      c.style.cssText = 'position:fixed;inset:0;overflow:hidden;background:radial-gradient(1000px 600px at 78% 90%,#22313c 0%,#0B1018 70%);z-index:2147483000';
      c.innerHTML = '<img id="tr-hero" src="/assets/brand/illustrations/orbital-hero-overlay.svg" style="position:absolute;right:-120px;bottom:-90px;width:1450px;opacity:0;transform:translate(90px,50px) scale(1.07);transition:transform 3s cubic-bezier(.2,.7,.2,1),opacity .6s">'
        + '<div style="position:absolute;left:170px;top:50%;transform:translateY(-52%)"><div id="tr-lock" style="clip-path:inset(0 100% 0 0);transform:translateX(-10px);transition:clip-path .7s cubic-bezier(.2,.8,.2,1),transform .7s cubic-bezier(.2,.8,.2,1)"><img src="/assets/brand/logo/ship-happens-lockup-light.svg" width="860"></div>'
        + '<div id="tr-tag" style="margin-top:30px;font:500 30px \'IBM Plex Mono\',monospace;letter-spacing:.14em;color:#F5EFE4;opacity:0;transition:opacity .35s">THE FIRST RELEASE YOU\'LL HAVE TO SURVIVE.</div>'
        + '<div id="tr-fs" style="margin-top:16px;font:500 26px \'IBM Plex Mono\',monospace;letter-spacing:.2em;color:#A6C99B;opacity:0;transition:opacity .35s">SELF-HOSTED FLAGSMITH</div></div>';
      document.documentElement.append(c);
    });
    await reveal(page, Hh, take, { cursor: false, badge: false });
    await page.evaluate(() => { const h = document.getElementById('tr-hero'); h.style.opacity = 1; h.style.transform = 'none'; const l = document.getElementById('tr-lock'); l.style.clipPath = 'inset(0 0 0 0)'; l.style.transform = 'none'; setTimeout(() => (document.getElementById('tr-tag').style.opacity = 1), 650); setTimeout(() => (document.getElementById('tr-fs').style.opacity = 1), 1000); });
    await Hh.at(2.9);
    await page.evaluate(() => { const c = document.getElementById('tr-title'); c.style.transition = 'opacity .2s'; c.style.opacity = 0; setTimeout(() => c.remove(), 220); window.__tr.cursor = true; });
    await page.mouse.move(1100, 300); Hh.x = 1100; Hh.y = 300;
    await Hh.at(3.0); await Hh.glide('.mission-card[data-id="oxygen-crisis"]', 800);
    await Hh.at(4.4); await Hh.click('.mission-card[data-id="oxygen-crisis"]', 150);
    await Hh.at(5.8);
  },

  // Two real inspectors, side by side (each panel is the app's own rendered inspector, enlarged).
  async '04-compare'(page, Hh, take) {
    await openMission(page); await sleep(2500);
    const nameF = (await page.locator(FAIL).first().locator('.name').innerText()).toUpperCase();
    const nameO = (await page.locator(OK).first().locator('.name').innerText()).toUpperCase();
    await reveal(page, Hh, take);
    await Hh.at(0.3); await Hh.click(FAIL, 500);
    await Hh.at(1.3); await Hh.tr('cmp', 'l', '#inspector', `${nameF} · FAILING`, '#F05C50');
    await Hh.at(2.7); await Hh.click(OK, 600);
    await Hh.at(3.9); await Hh.tr('cmp', 'r', '#inspector', `${nameO} · STABLE`, '#A6C99B');
    await Hh.at(9.9);
  },

  async '05-cause'(page, Hh, take) {
    await openMission(page); await sleep(2500);
    await page.evaluate(() => { document.querySelector('.coach')?.remove(); document.querySelector('.col-console').scrollIntoView({ block: 'start' }); });
    await reveal(page, Hh, take);
    await page.evaluate(() => window.__tr.outline('#features .feature:first-child .switch', { tone: 'warn', pad: 6 }));
    await Hh.at(4.6);
    await page.evaluate(() => { document.querySelector('#segments').scrollIntoView({ block: 'center', behavior: 'instant' }); });
    await sleep(200);
    await page.evaluate(() => { window.__tr.zoom(1.3, '#segments .segment:first-child', 1); setTimeout(() => window.__tr.zoom(1.35, '#segments .segment:first-child', 6000), 60); setTimeout(() => window.__tr.outline('#segments .segment:first-child code', { tone: 'warn', underline: true, pad: 2 }), 320); });
    await Hh.at(12.4);
  },

  async '06-propose'(page, Hh, take) {
    await openMission(page); await sleep(2000);
    await page.evaluate(() => document.querySelector('#features .feature:first-child').scrollIntoView({ block: 'center', behavior: 'instant' }));
    await reveal(page, Hh, take);
    await Hh.at(0.3); await Hh.glide(GLOBAL_OFF, 800);
    await Hh.at(1.7); await Hh.glide('select[data-sel="oxygen_filter_v2"]', 500);
    await Hh.at(2.5); await Hh.glide(OVR_OFF, 700);
    await Hh.at(4.2); await Hh.click(OVR_OFF, 150); await page.waitForSelector('.impact'); await dlgZoom(page, '#dlgApprove', 1.25, -20);
    await Hh.at(6.9);
  },

  async '07-blast'(page, Hh, take) {
    await openMission(page); await sleep(2000);
    await page.click(OVR_OFF); await page.waitForSelector('.impact'); await sleep(500);
    await reveal(page, Hh, take, { cursor: false });
    await dlgZoom(page, '#dlgApprove', 1.25, -20);
    await Hh.at(1.2); await page.evaluate(() => window.__tr.outline('.impact .rescue', { tone: 'ok', pad: 6 }));
    await Hh.at(3.4); await page.evaluate(() => window.__tr.outline('.impact .collateral', { tone: 'ok', pad: 6 }));
    await Hh.at(5.4); await page.evaluate(() => window.__tr.outline('.impact > div:nth-child(3)', { tone: 'cream', pad: 6 }));
    await Hh.at(8.9);
  },

  // Ends just after the approval click; the result is shown by the recovery shots.
  async '08-approve'(page, Hh, take) {
    await openMission(page); await sleep(2000);
    await page.click(OVR_OFF); await page.waitForSelector('.impact'); await sleep(500);
    await reveal(page, Hh, take); await dlgZoom(page, '#dlgApprove', 1.25, -20);
    await Hh.at(1.0); await page.evaluate(() => window.__tr.outline('#apDiff', { tone: 'warn', pad: 6 }));
    await Hh.at(3.4); await Hh.glide('#apYes', 1000);
    await Hh.at(6.4); await page.evaluate(() => window.__tr.press()); await sleep(150); await page.click('#apYes');
    await page.waitForSelector('#dlgDebrief[open]'); await sleep(300); await page.evaluate(() => document.querySelector('#dlgDebrief').close());
    await Hh.at(8.4);
  },

  async '09a-before'(page, Hh, take) {
    await openMission(page); await sleep(7000);
    const aff = (await page.locator('#affected').innerText()).trim();
    take = { ...take, head: [{ a: 0.15, b: 2, text: `${aff} CREW AT RISK`, tone: 'bad', pos: 'tr' }] };
    await page.evaluate(() => { document.querySelector('.coach')?.remove(); window.__tr.ensure(); });
    await reveal(page, Hh, take, { cursor: false });
    await Hh.tr('zoom', 2.3, '#affected', 200, '#game', 'tr');
    await Hh.at(2.4);
  },

  async '09b-applied'(page, Hh, take) {
    await openMission(page); await sleep(6000);
    await page.click(OVR_OFF); await page.waitForSelector('.impact'); await sleep(300);
    await reveal(page, Hh, take);
    // approval really takes ~1.4 s (several Flagsmith Admin API calls): the dialog shows "Working…" until the debrief opens
    await Hh.at(0.15); await page.evaluate(() => window.__tr.press()); await sleep(100); await page.click('#apYes');
    await page.waitForSelector('#dlgDebrief[open]'); await page.evaluate(() => document.querySelector('#dlgDebrief').close());
    await page.evaluate(() => { window.__tr.zoom(1.9, '#log > div:first-child', 260, '#game', 'tr'); });
    await sleep(380); await page.evaluate(() => window.__tr.outline('#log > div:first-child', { tone: 'ok', pad: 6 }));
    await Hh.at(4.0);
  },

  async '09c-after'(page, Hh, take) {
    await openMission(page); await sleep(8000);
    await fixViaApi(); await page.waitForSelector('#dlgDebrief[open]'); await page.evaluate(() => document.querySelector('#dlgDebrief').close());
    await sleep(1100);
    const aff = (await page.locator('#affected').innerText()).trim();
    take = { ...take, head: [{ a: 0.2, b: 3, text: `${aff} CREW AT RISK`, tone: 'ok', pos: 'tr' }] };
    await reveal(page, Hh, take, { cursor: false });
    await Hh.tr('zoom', 2.3, '#affected', 200, '#game', 'tr');
    await Hh.at(1.5); await Hh.tr('zoom', 1.7, '#vessel', 250, '#game');
    await Hh.at(3.4);
  },

  async '09d-grade'(page, Hh, take) {
    await openMission(page); await sleep(7000);
    await fixViaApi(); await page.waitForSelector('#dlgDebrief[open]'); await sleep(900);
    await reveal(page, Hh, take, { cursor: false }); await dlgZoom(page, '#dlgDebrief', 1.35);
    await Hh.at(3.8);
  },

  async '09e-evidence'(page, Hh, take) {
    await openMission(page); await sleep(2000);
    await fixViaApi(); await page.waitForSelector('#dlgDebrief[open]'); await page.evaluate(() => document.querySelector('#dlgDebrief').close()); await sleep(600);
    await reveal(page, Hh, take);
    await Hh.at(0.2); await Hh.click('.crew-card.saved', 500);
    await sleep(300); await page.evaluate(() => { window.__tr.zoom(1.3, '#inspector', 220, '#game', 'tr'); setTimeout(() => window.__tr.outline('#inspector .eval-row:first-of-type .reason', { tone: 'ok', pad: 6 }), 350); });
    await Hh.at(3.8);
  },

  async '10-dashboard'(page, Hh, take) {
    await api('POST', '/missions/oxygen-crisis/reset', {}); await api('POST', '/missions/oxygen-crisis/start', {}); await fixViaApi();
    const key = await envKey('oxygen-crisis');
    await flagsmithLogin(page);
    await page.goto(`${FS}/project/1/environment/${key}/features`); await sleep(3500);
    await page.click('text=oxygen_filter_v2 >> nth=0'); await sleep(1200);
    await page.locator('text="Segment Overrides" >> visible=true').first().click(); await sleep(1200);
    await reveal(page, Hh, take, { cursor: false });
    await Hh.at(1.6);
    await page.evaluate(() => { const el = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent.trim() === 'legacy-suits'); if (el) window.__tr.spot(el.closest('div[class]') || el, { tone: 'warn', pad: 12 }); });
    await Hh.at(11.4);
  },

  async '11a-missions'(page, Hh, take) {
    await page.goto(BRIDGE + '/'); await page.waitForSelector('.mission-card[data-id="checkout-meltdown"]'); await sleep(2200);
    await page.mouse.move(1000, 300); Hh.x = 1000; Hh.y = 300;
    await reveal(page, Hh, take);
    await Hh.at(0.2); await Hh.glide('.mission-card[data-id="oxygen-crisis"]', 600); await Hh.at(1.0); await Hh.glide('.mission-card[data-id="checkout-meltdown"]', 600);
    await Hh.at(2.4);
  },

  async '11b-checkout'(page, Hh, take) {
    await openMission(page, 'checkout-meltdown'); await sleep(2500);
    await page.evaluate(() => document.querySelector('.coach')?.remove());
    await reveal(page, Hh, take, { cursor: false });
    await Hh.at(0.4); await page.evaluate(() => window.__tr.outline('#affected', { tone: 'bad', pad: 8 }));
    await Hh.at(3.4);
  },

  async '11c-json'(page, Hh, take) {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'missions', 'checkout-meltdown.json'), 'utf8'));
    const j = (o) => JSON.stringify(o).replace(/":/g, '": ').replace(/,"/g, ', "');
    const sg = m.segments[0], fl = m.failures[0];
    // an excerpt of the real mission file, re-indented so it fits on screen (values are taken from the parsed file)
    const excerpt = [`"segments": [{`, `  "name": ${j(sg.name)},`, `  "conditions": [${j(sg.conditions[0])}]`, `}],`, `"failures": [{`,
      `  "feature": ${j(fl.feature)}, "whenEnabled": ${fl.whenEnabled},`, `  "identity": ${j(fl.identity)},`, `  "effect": ${j(fl.effect)}`, `}]`].join('\n');
    await page.setContent(`<!doctype html><meta charset=utf-8><body style="margin:0;background:#0B1018"><pre id="p" style="position:absolute;left:120px;top:270px;margin:0;font:500 32px/1.55 'IBM Plex Mono',monospace;color:#F5EFE4;white-space:pre"></pre>`);
    await page.evaluate((txt) => { document.getElementById('p').textContent = txt; }, excerpt);
    await reveal(page, Hh, take, { cursor: false });
    await Hh.at(1.0); await page.evaluate(() => window.__tr.outline('#p', { tone: 'ok', pad: 18 }));
    await Hh.at(4.4);
  },

  async '12-experiment'(page, Hh, take) {
    const key = await envKey('oxygen-crisis');
    await flagsmithLogin(page);
    await page.goto(`${FS}/project/1/environment/${key}/features`); await sleep(3500);
    await page.click('text=briefing_style >> nth=0'); await sleep(1500);
    await reveal(page, Hh, take, { cursor: false });
    await Hh.at(2.9);
    await page.keyboard.press('Escape'); await sleep(400);
    await page.click('text=Experiments >> nth=0'); await sleep(1300);
    await page.click('text=Coach overlay vs no overlay'); await sleep(2200);
    await page.evaluate(() => { document.body.style.zoom = '1.28'; const h = [...document.querySelectorAll('h2,h3,h4,h5')].find((e) => e.textContent.trim() === 'Results'); if (h) h.scrollIntoView({ block: 'start', behavior: 'instant' }); window.scrollBy(0, -190); });
    await Hh.at(11.4);
  },

  // Real output of the skill's demo run, shown as five labelled steps.
  async '13-cli'(page, Hh, take) {
    const cap = fs.readFileSync(path.join(ROOT, 'docs', 'trailer', 'cli-capture.txt'), 'utf8').split('\n').map((l) => l.replace(/\s*\(~?\d+ tokens, proxy\)/, '').replace(/ \| CLI output chars: \d+/, '').replace(/ in environment \S+ \(\S+\)/, ''));
    const idx = (re) => cap.map((l, i) => (re.test(l) ? i : -1)).filter((i) => i >= 0);
    const pair = (i) => [cap[i], cap[i + 1]];
    const evals = idx(/^\$ flagsmith eval oxygen_filter_v2 --identity crew_04/);
    const steps = [
      ['1', 'EVALUATE', pair(evals[0])],
      ['2', 'READ THE RULE', pair(idx(/^\$ flagsmith segment get legacy-suits/)[0])],
      ['3', 'PROPOSE, THEN WAIT FOR APPROVAL', [cap.find((l) => /^flagsmith flag update .* --yes/.test(l)).replace(/ +# rollback.*/, '')]],
      ['4', 'APPLY', pair(idx(/^\$ flagsmith flag update/)[0])],
      ['5', 'VERIFY', pair(evals[evals.length - 1])],
    ];
    const summary = cap.find((l) => /^CLI calls/.test(l));
    await page.setContent(`<!doctype html><meta charset=utf-8><body style="margin:0;background:#0B1018"><div id="t" style="position:absolute;left:120px;top:210px;right:120px;font:500 25px/1.4 'IBM Plex Mono',monospace;color:#F5EFE4"></div>`);
    await reveal(page, Hh, take, { cursor: false });
    await page.evaluate(async ([S, sum]) => {
      const t = document.getElementById('t'); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      let prev = null;
      for (const [n, title, lines] of S) {
        if (prev) prev.style.opacity = 0.45;
        const b = document.createElement('div'); b.style.cssText = 'margin:0 0 12px;padding:8px 16px 8px 70px;border-left:5px solid #F47A59;position:relative;border-radius:4px;background:rgba(244,122,89,.08)';
        b.innerHTML = `<span style="position:absolute;left:16px;top:8px;width:36px;height:36px;border-radius:50%;background:#F47A59;color:#1a0d08;display:grid;place-items:center;font:700 22px 'Space Grotesk',sans-serif">${n}</span><div style="font:700 20px 'Space Grotesk',sans-serif;letter-spacing:.16em;color:#F47A59;margin-bottom:2px">${title}</div>`;
        t.append(b); prev = b;
        for (const line of lines) {
          const d = document.createElement('div'); b.append(d);
          d.style.color = line.startsWith('$') || line.startsWith('flagsmith') ? '#F5EFE4' : '#E8AC58';
          if (line.startsWith('$') || line.startsWith('flagsmith')) { for (const ch of line) { d.textContent += ch; await sleep(8); } await sleep(110); } else { d.textContent = line; await sleep(60); }
        }
        await sleep(160);
      }
      if (prev) prev.style.opacity = 1;
      const f = document.createElement('div'); f.textContent = sum; f.style.cssText = 'margin-top:10px;font:600 28px "IBM Plex Mono",monospace;color:#A6C99B'; t.append(f);
    }, [steps, summary]);
    await Hh.at(11.4);
  },

  async '14-end'(page, Hh, take) {
    await openMission(page); await sleep(2000);
    await page.evaluate(() => document.querySelector('.coach')?.remove());
    await reveal(page, Hh, take, { cursor: false, badge: false });
    await Hh.at(0.35);
    await page.evaluate(() => {
      const c = document.createElement('div');
      c.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;background:#0B1018;opacity:0;transition:opacity .27s linear;z-index:2147483000';
      c.innerHTML = '<div style="text-align:center"><img src="/assets/brand/logo/ship-happens-lockup-light.svg" width="760"><div style="margin-top:30px;font:700 56px \'Space Grotesk\',sans-serif;letter-spacing:.04em;color:#F5EFE4">BREAK IT HERE. NOT IN PRODUCTION.</div><div style="margin-top:34px;font:500 50px \'IBM Plex Mono\',monospace;color:#F5EFE4">github.com/Akshtale/Ship-Happens</div><div style="margin-top:22px;font:500 26px \'IBM Plex Mono\',monospace;letter-spacing:.14em;color:#A6C99B">OPEN SOURCE · SELF-HOSTED FLAGSMITH · TRAINING ONLY</div></div>';
      document.documentElement.append(c); requestAnimationFrame(() => requestAnimationFrame(() => (c.style.opacity = 1)));
    });
    await Hh.at(6.9);
  },
};

/* ------------------------------------------------------------------ main ------------------------------------------------------------------ */
(async () => {
  const only = process.argv.slice(2);
  fs.mkdirSync(CLIPS, { recursive: true });
  const browser = await chromium.launch();
  for (const take of BEATS) {
    if (only.length && !only.includes(take.id)) continue;
    const t = Date.now();
    await api('POST', '/missions/oxygen-crisis/reset', {}).catch(() => {}); await api('POST', '/missions/checkout-meltdown/reset', {}).catch(() => {});
    const { ctx, page } = await newTake(browser, take.id);
    const Hh = makeHelpers(page);
    try { await TAKES[take.id](page, Hh, take); } catch (e) { console.error('TAKE FAILED', take.id, e.message.split('\n')[0]); await ctx.close(); process.exit(1); }
    const video = page.video(); await ctx.close(); const webm = await video.path();
    const t0 = detectT0(webm);
    encode(webm, t0, take.dur, path.join(CLIPS, take.id + '.mp4'));
    console.log(`${take.id}: t0=${t0.toFixed(2)}s dur=${take.dur}s (${((Date.now() - t) / 1000).toFixed(0)}s wall)`);
  }
  await browser.close();
  if (BEATS.every((b) => fs.existsSync(path.join(CLIPS, b.id + '.mp4')))) {
    const list = BEATS.map((b) => `file '${path.join(CLIPS, b.id + '.mp4')}'`).join('\n');
    fs.writeFileSync(path.join(OUT, 'list.txt'), list);
    cp.execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(OUT, 'list.txt'), '-c', 'copy', path.join(OUT, 'ship-happens-trailer.mp4')]);
    const d = cp.execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(OUT, 'ship-happens-trailer.mp4')]).toString().trim();
    console.log('master duration', d, 's');
  }
})().catch((e) => { console.error(e); process.exit(1); });
