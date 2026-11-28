// Small shared helpers. No framework, no dependencies.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escape anything that came from the network before it goes into innerHTML. */
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

export async function api(method, path, body) {
  const res = await fetch('/api' + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error((data && data.error) || res.statusText);
  return data;
}

export const fmtTime = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/** Assign innerHTML only when it actually changed. The UI polls every second; rebuilding unchanged panels drops keyboard
 *  focus, restarts CSS animations and resets scroll positions. Returns true when the DOM was touched. */
export function setHtml(el, html) {
  if (el.__html === html) return false;
  el.innerHTML = html; el.__html = html;
  return true;
}

/** The CSP forbids inline style attributes, so dynamic widths travel as data-w and are applied via CSSOM. */
export function applyDynamic(root = document) {
  for (const el of root.querySelectorAll('[data-w]')) el.style.setProperty('--w', el.dataset.w);
}

export const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* storage is optional */ } },
};

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let liveTimer;
export function announce(text) {
  const live = $('#live');
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => { live.textContent = text; }, 50);
}

export function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), 4200);
}
