// The application shell: a collapsible side rail and two collapsible side panels. Choices are remembered per browser.
import { $, store } from './util.js';

const wide = () => matchMedia('(min-width: 1081px)').matches;
const DEFAULTS = { rail: 'collapsed', left: 'open', right: 'open' };

function sync() {
  const app = $('#app');
  for (const b of document.querySelectorAll('[data-panel]')) b.setAttribute('aria-pressed', String(app.dataset[b.dataset.panel] === 'open'));
  const expanded = app.dataset.rail === 'expanded';
  const toggle = $('#btnRail');
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.title = expanded ? 'Collapse sidebar' : 'Expand sidebar';
}

export function setPanel(side, open) {
  const value = (open ?? $('#app').dataset[side] !== 'open') ? 'open' : 'closed';
  $('#app').dataset[side] = value;
  store.set('sh_panel_' + side, value);
  sync();
}

/** Make sure the panel that holds `tab` can be seen (used by the guide's "Show me"). */
export function revealPanel(tab) {
  if (!wide()) return;
  if (tab === 'console') setPanel('left', true);
  if (tab === 'inspect') setPanel('right', true);
}

export function startShell() {
  const app = $('#app');
  const saved = { rail: store.get('sh_rail'), left: store.get('sh_panel_left'), right: store.get('sh_panel_right') };
  for (const [key, fallback] of Object.entries(DEFAULTS)) app.dataset[key] = saved[key] || fallback;
  sync();
  $('#btnRail').addEventListener('click', () => {
    app.dataset.rail = app.dataset.rail === 'expanded' ? 'collapsed' : 'expanded';
    store.set('sh_rail', app.dataset.rail);
    sync();
  });
  document.addEventListener('click', (e) => {
    const button = e.target.closest('[data-panel]');
    if (button) setPanel(button.dataset.panel);
  });
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || app.dataset.view !== 'game' || document.querySelector('dialog[open]') || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === '[') setPanel('left');
    if (e.key === ']') setPanel('right');
  });
}
