'use strict';
// What the trailer composites: a dark stage that shows the app's own 3D models on their own, a few illustrations built
// from measured outcomes, a terminal page for real command output, and the editorial labels laid over live captures.
// None of this ships with the app: it is injected only while filming.

const BASE_CSS = `
  .t-ov{position:fixed;inset:0;margin:0;padding:0;border:0;background:none;width:100vw;height:100vh;overflow:visible;pointer-events:none;color:#f7f5ed;font-family:"Google Sans Flex",system-ui,sans-serif}
  .t-ov::backdrop{display:none}
  .t-title{position:absolute;left:50%;transform:translateX(-50%);white-space:nowrap;font:800 54px/1.1 "Bricolage Grotesque",system-ui,sans-serif;letter-spacing:.005em;text-shadow:0 4px 30px rgba(0,0,0,.85);animation:t-in .5s cubic-bezier(.24,1,.4,1) both}
  .t-title.top{top:5.5%} .t-title.mid{top:44%} .t-title.low{bottom:22%}
  .t-title.boxed{padding:12px 28px;background:rgba(10,13,18,.9);border:1px solid rgba(255,255,255,.16);border-radius:16px;font-size:34px}
  .t-ribbon{position:absolute;left:28px;top:24px;padding:8px 16px;border-radius:999px;background:rgba(10,13,18,.9);border:1px solid #e4a324;color:#ffd98a;font:700 14px/1.2 "JetBrains Mono",monospace;letter-spacing:.14em;text-transform:uppercase;animation:t-in .5s both}
  .t-ribbon.right{left:auto;right:28px}
  .t-card{position:absolute;padding:16px 20px;min-width:260px;background:rgba(10,13,18,.94);border:1px solid rgba(255,255,255,.18);border-radius:16px;box-shadow:0 24px 60px rgba(0,0,0,.6);animation:t-in .55s cubic-bezier(.24,1,.4,1) both;font-size:19px}
  .t-card h4{margin:0 0 8px;font:700 13px/1.2 "JetBrains Mono",monospace;letter-spacing:.16em;text-transform:uppercase;color:#2ee6bd}
  .t-card p{margin:5px 0;font-family:"JetBrains Mono",monospace;font-size:18px}
  .t-card .bad{color:#ff8a7d} .t-card .ok{color:#57e3a4} .t-card .warn{color:#ffd98a}
  .t-card .big{font:800 46px/1.05 "Bricolage Grotesque",system-ui,sans-serif;margin:2px 0}
  .t-ring{position:absolute;border:3px solid #e4a324;border-radius:14px;box-shadow:0 0 0 6px rgba(228,163,36,.22),0 0 34px rgba(228,163,36,.5);animation:t-in .45s both}
  @keyframes t-in{from{opacity:0;translate:0 16px}to{opacity:1;translate:0 0}}
`;

/** Runs in every filmed page: window.__ov.add(spec) draws an editorial label above everything, dialogs included. */
function overlayInit(css) {
  let host;
  const root = () => {
    if (host && host.isConnected) return host;
    const style = document.createElement('style'); style.textContent = css; document.documentElement.append(style);
    host = document.createElement('div'); host.className = 't-ov'; host.setAttribute('popover', 'manual'); document.documentElement.append(host);
    return host;
  };
  const front = () => { const h = root(); try { h.hidePopover(); } catch (e) { /* not open */ } h.showPopover(); return h; };
  window.__ov = {
    add({ kind, text, lines, heading, cls = '', style = {}, id }) {
      const el = document.createElement('div');
      el.className = `t-${kind} ${cls}`;
      if (id) el.dataset.id = id;
      if (heading) { const h = document.createElement('h4'); h.textContent = heading; el.append(h); }
      for (const line of lines || []) { const p = document.createElement('p'); const [value, tone] = Array.isArray(line) ? line : [line]; p.textContent = value; if (tone) p.className = tone; el.append(p); }
      if (text) el.append(document.createTextNode(text));
      Object.assign(el.style, style);
      front().append(el);
    },
    ring(selector, pad = 6) {
      const node = document.querySelector(selector);
      if (!node) return false;
      const r = node.getBoundingClientRect();
      this.add({ kind: 'ring', style: { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` } });
      return true;
    },
    clear() { if (host) host.replaceChildren(); },
  };
}

/* ---------------- the isolated stage ---------------- */
const STAGE_CSS = `
  html,body{margin:0;height:100%;background:#05070a;color:#f7f5ed;font-family:"Google Sans Flex",system-ui,sans-serif;overflow:hidden}
  #s{position:fixed;inset:0}
  #s .glow{position:absolute;inset:0;background:radial-gradient(60% 46% at 50% 46%,rgba(72,104,140,.28),transparent 70%)}
  #model{position:absolute;inset:6% 4% 12%;transform-origin:50% 50%}
  #model .viewport3d{width:100%;height:100%}
  #model .viewport3d::before,#model .vp-tag{display:none!important}
  .push{animation:push linear both} @keyframes push{from{transform:scale(1.06) translateX(1.5%)}to{transform:scale(1.34) translateX(-3%)}}
  .pull{animation:pull linear both} @keyframes pull{from{transform:scale(1.42) translate(-7%,2%)}to{transform:scale(1.02)}}
  .pan{animation:pan linear both} @keyframes pan{from{transform:scale(1.3) translateX(15%)}to{transform:scale(1.12) translateX(-12%)}}
  .crew{position:absolute;left:50%;bottom:150px;transform:translateX(-50%);display:flex;gap:18px}
  .crew i{width:34px;height:34px;border-radius:50%;background:#57e3a4;box-shadow:0 0 18px rgba(87,227,164,.5);transition:background .25s,box-shadow .25s,transform .25s}
  .crew i.bad{background:#ff5a4d;box-shadow:0 0 28px rgba(255,90,77,.95);transform:scale(1.28)}
  .big{position:absolute;left:80px;top:90px;font:800 150px/.95 "Bricolage Grotesque",system-ui,sans-serif;letter-spacing:-.02em}
  .big small{display:block;font:700 34px/1.3 "JetBrains Mono",monospace;letter-spacing:.2em;color:#ff8a7d}
  .tag{position:absolute;right:48px;top:42px;padding:10px 18px;border:1px solid #e4a324;border-radius:999px;color:#ffd98a;font:700 17px "JetBrains Mono",monospace;letter-spacing:.2em}
  .fork{position:absolute;inset:0;display:grid;grid-template-columns:1fr 1fr}
  .side{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:34px;padding-bottom:90px}
  .side+.side{border-left:2px dashed rgba(255,255,255,.18)}
  .side h2{margin:0;font:800 52px "Bricolage Grotesque",system-ui,sans-serif}
  .grid{display:grid;grid-template-columns:repeat(4,86px);gap:22px}
  .p{height:86px;border-radius:22px;background:#12324a;border:2px solid #2ee6bd;display:grid;place-items:center;font:800 17px "JetBrains Mono",monospace;color:#2ee6bd;transition:all .45s cubic-bezier(.24,1,.4,1)}
  .p.hurt{border-color:#ff5a4d;color:#ff8a7d;background:#3a1614}
  .p.safe{border-color:#7ab8ff;color:#a9d1ff;background:#12263f}
  .p.lost{border-color:#7b1d17;color:#ff6a5e;background:#1c0b0a;transform:scale(.88)}
  .count{font:800 120px/1 "Bricolage Grotesque",system-ui,sans-serif;opacity:0;transition:opacity .4s,transform .4s;transform:translateY(20px)}
  .count.show{opacity:1;transform:none} .count small{display:block;font:700 22px "JetBrains Mono",monospace;letter-spacing:.14em;text-align:center}
  .red{color:#ff6a5e} .green{color:#57e3a4}
  .foot{position:absolute;left:0;right:0;bottom:150px;text-align:center;font:600 18px "JetBrains Mono",monospace;letter-spacing:.12em;color:#8f9bab}
  .brand{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:40px}
  .brand img.lock{width:1040px;animation:brand 1.1s cubic-bezier(.24,1,.4,1) both}
  @keyframes brand{from{opacity:0;transform:scale(1.14);filter:blur(10px)}to{opacity:1;transform:scale(1);filter:blur(0)}}
  .orbit{position:absolute;width:1500px;height:640px;animation:orbit 7s linear infinite} @keyframes orbit{to{rotate:360deg}}
  .url{font:700 40px "JetBrains Mono",monospace;color:#2ee6bd;animation:brand 1s .35s both}
  .sub{font:700 24px "JetBrains Mono",monospace;letter-spacing:.3em;color:#c9ccd1;animation:brand 1s .6s both}
`;

const STAGE_HTML = `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="/css/tokens.css"><link rel="stylesheet" href="/css/app.css"><style>html,body{background:#05070a!important}${STAGE_CSS}</style></head><body><div id="s"></div></body></html>`;

/* ---------------- terminal page, for real output shown whole (no pretend typing) ---------------- */
const TERM_CSS = `
  html,body{margin:0;height:100%;background:#070a0f;color:#d9e4ef;font-family:"JetBrains Mono",Consolas,monospace;overflow:hidden}
  .win{position:absolute;left:70px;right:70px;top:76px;bottom:150px;border:1px solid #22303f;border-radius:18px;background:#0b1118;box-shadow:0 40px 90px rgba(0,0,0,.6);overflow:hidden}
  .bar{display:flex;gap:9px;align-items:center;padding:13px 20px;border-bottom:1px solid #1c2937;color:#8394a8;font-size:15px}
  .bar i{width:12px;height:12px;border-radius:50%;background:#2c3a4a}
  pre{margin:0;padding:20px 28px;font:500 18px/1.5 "JetBrains Mono",Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
  pre span{display:block;transition:background .3s,color .3s;border-radius:6px;padding:0 8px;margin:0 -8px}
  pre span.cmd{color:#2ee6bd;font-weight:700}
  pre span.hot{background:rgba(228,163,36,.2);color:#ffe3a6}
  pre span.dim{color:#75879b}
`;
const termHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${TERM_CSS}</style></head><body><div class="win"><div class="bar"><i></i><i></i><i></i><b id="name"></b></div><pre id="out"></pre></div></body></html>`;

module.exports = { BASE_CSS, overlayInit, STAGE_HTML, termHtml };
