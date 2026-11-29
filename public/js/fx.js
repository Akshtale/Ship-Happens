// Presentation-only interactions: theme switching, the glass sheen, button ripples, reveals. No game state lives here.
import { store, reducedMotion } from './util.js';

const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';

function syncToggles() {
  const theme = document.documentElement.dataset.theme;
  for (const b of document.querySelectorAll('[data-set-theme]')) b.setAttribute('aria-pressed', String(b.dataset.setTheme === theme));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#e9ecf4' : '#090c11');
}

export function setTheme(theme, origin = document.body) {
  const root = document.documentElement;
  if (root.dataset.theme === theme) return;
  const apply = () => { root.dataset.theme = theme; syncToggles(); window.dispatchEvent(new Event('themechange')); };
  store.set('sh_theme', theme);
  if (!document.startViewTransition || reducedMotion()) return apply();
  const box = origin.getBoundingClientRect();
  const x = box.left + box.width / 2, y = box.top + box.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(apply).ready.then(() => {
    root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] }, { duration: 650, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', pseudoElement: '::view-transition-new(root)' });
  }).catch(() => { /* the theme is already applied */ });
}

export function startFx() {
  for (const box of document.querySelectorAll('.theme-toggle')) {
    box.innerHTML = `<button type="button" data-set-theme="dark" aria-label="Dark theme" title="Dark theme">${MOON}</button><button type="button" data-set-theme="light" aria-label="Light theme" title="Light theme">${SUN}</button>`;
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-set-theme]'); if (b) setTheme(b.dataset.setTheme, b); });
  }
  syncToggles();

  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest?.('.glass'); if (!card) return;
    const box = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - box.left}px`);
    card.style.setProperty('--my', `${e.clientY - box.top}px`);
  }, { passive: true });

  document.addEventListener('pointerdown', (e) => {
    const button = e.target.closest?.('.btn:not(:disabled)'); if (!button || reducedMotion()) return;
    const box = button.getBoundingClientRect();
    const ripple = document.createElement('span');
    ripple.className = 'ripple';
    ripple.style.setProperty('left', `${e.clientX - box.left}px`);
    ripple.style.setProperty('top', `${e.clientY - box.top}px`);
    button.append(ripple);
    setTimeout(() => ripple.remove(), 650);
  });
}
