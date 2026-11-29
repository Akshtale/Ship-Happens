// Original line icons drawn for this app (24px grid, 1.8 stroke, currentColor). Parts carrying an `a-*` class animate
// when the icon's button, link or card is hovered or focused; the animations live in app.css.
const P = (d, cls = '') => `<path d="${d}"${cls ? ` class="${cls}"` : ''}/>`;
const C = (cx, cy, r, cls = '') => `<circle cx="${cx}" cy="${cy}" r="${r}"${cls ? ` class="${cls}"` : ''}/>`;
const R = (x, y, w, h, rx, cls = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"${cls ? ` class="${cls}"` : ''}/>`;
const G = (cls, body) => `<g class="${cls}">${body}</g>`;

const ICONS = {
  bell: G('a-wiggle', P('M6.500 16.500v-5.200a5.500 5.500 0 0 1 11 0v5.200l1.500 1.700H5z') + P('M10 20.200a2.100 2.100 0 0 0 4 0')),
  chip: R(7, 7, 10, 10, 2) + R(10, 10, 4, 4, 1, 'a-pop') + P('M10 3.500v3.500M14 3.500v3.500M10 17v3.500M14 17v3.500M3.500 10H7M3.500 14H7M17 10h3.500M17 14h3.500', 'a-blink'),
  manual: P('M12 6.5C10 4.9 7.4 4.5 4 4.8v13.4c3.4-.3 6 .1 8 1.7 2-1.600 4.600-2 8-1.700V4.8c-3.4-.3-6 .1-8 1.700z') + P('M12 6.500v13.400') + G('a-wave', P('M14.700 9.300c1-.5 2.100-.7 3.300-.7M14.700 12.600c1-.5 2.100-.7 3.300-.7')) + P('M6 8.600c1.2 0 2.300.2 3.300.7M6 11.900c1.2 0 2.300.2 3.300.7'),
  info: C(12, 12, 8.5) + G('a-nudge', P('M12 11v5.5') + C(12, 7.9, 0.6)),
  overview: R(3.5, 3.5, 7, 7, 2, 'a-pop') + R(13.5, 3.5, 7, 7, 2, 'a-pop d1') + R(13.5, 13.5, 7, 7, 2, 'a-pop d2') + R(3.5, 13.5, 7, 7, 2, 'a-pop d3'),
  flag: P('M5 21V4') + G('a-wave', P('M5 4.5c4-2 7 2 11 0l2-.8v9.600l-2 .8c-4 2-7-2-11 0')),
  inspect: G('a-nudge', C(11, 11, 6.5) + P('M16 16l4.5 4.5')) + P('M8.5 11h5', 'a-draw'),
  flask: P('M9 3h6M10 3v6l-5.2 8.600A2.2 2.2 0 0 0 6.700 21h10.600a2.2 2.2 0 0 0 1.900-3.400L14 9V3') + P('M7.500 15h9') + C(10.5, 18, 0.7, 'a-bubble') + C(13.8, 17, 0.9, 'a-bubble d2'),
  server: R(4, 4, 16, 6.5, 2) + R(4, 13.5, 16, 6.5, 2) + C(8, 7.25, 0.8, 'a-blink') + C(8, 16.75, 0.8, 'a-blink d2') + P('M12 7.25h4.500M12 16.75h4.500'),
  code: P('M8.5 8l-4.500 4 4.500 4', 'a-left') + P('M15.500 8l4.500 4-4.500 4', 'a-right') + P('M13.5 5l-3 14'),
  compass: C(12, 12, 8.5) + P('M15.800 8.200l-2.300 5.300-5.300 2.300 2.300-5.300z', 'a-spin'),
  soundOn: P('M4 9.500v5h3.500l4.500 4v-13l-4.500 4z') + P('M15.500 9a4.200 4.200 0 0 1 0 6', 'a-ping') + P('M18 6.500a8 8 0 0 1 0 11', 'a-ping d2'),
  soundOff: P('M4 9.500v5h3.500l4.500 4v-13l-4.500 4z') + G('a-shake', P('M16 9.500l5 5M21 9.500l-5 5')),
  help: C(12, 12, 8.5) + G('a-wiggle', P('M9.600 9.400a2.500 2.500 0 1 1 3.700 2.200c-.9.500-1.300 1-1.300 1.900') + C(12, 16.7, 0.5)),
  bulb: P('M9 17.500h6M10 21h4') + P('M12 3a6 6 0 0 0-3.600 10.800c.6.500.9 1.200 1 1.900h5.200c.1-.7.4-1.4 1-1.9A6 6 0 0 0 12 3z', 'a-glow') + P('M12 9v3', 'a-blink'),
  reset: G('a-turn', P('M5 12a7 7 0 1 0 2.200-5.100') + P('M6.500 3.500v3.800h3.800')),
  rail: R(3.5, 4.5, 17, 15, 3) + P('M9 4.500v15') + P('M16 9.500L13.500 12l2.500 2.500', 'a-flip'),
  panelLeft: R(3.5, 4.5, 17, 15, 3) + P('M9.500 4.500v15') + P('M5.700 8.500h1.600M5.700 11.500h1.600', 'a-pop'),
  panelRight: R(3.5, 4.5, 17, 15, 3) + P('M14.500 4.500v15') + P('M16.700 8.500h1.600M16.700 11.500h1.600', 'a-pop'),
  close: G('a-turn', P('M7 7l10 10M17 7L7 17')),
  play: P('M8 5.500v13l10.500-6.500z', 'a-right'),
  users: C(9, 8.5, 3) + P('M3.500 19c.4-3.300 2.600-5 5.500-5s5.100 1.700 5.500 5') + G('a-nudge', C(16.5, 9.5, 2.3) + P('M16.500 14.200c2.3.1 3.700 1.600 4 4.300')),
  segments: C(9, 12, 5.5, 'a-left') + C(15, 12, 5.5, 'a-right'),
  pulse: P('M3 12.500h4l2.500-6.500 4.500 12 2.500-5.500H21', 'a-draw'),
  shield: P('M12 3l7.500 3v5.500c0 4.600-3.100 7.9-7.5 9.500-4.4-1.600-7.5-4.900-7.500-9.500V6z') + P('M8.800 12l2.300 2.300 4.200-4.600', 'a-draw'),
  log: R(5, 3.5, 14, 17, 2.5) + P('M8.500 8.500h7', 'a-draw') + P('M8.500 12h7', 'a-draw d1') + P('M8.500 15.500h4.500', 'a-draw d2'),
  oxygen: C(12, 12, 8.5) + C(12, 12, 3.6, 'a-breathe') + P('M12 3.500v4.900M12 15.600v4.900M3.500 12h4.900M15.600 12h4.900'),
  cart: G('a-nudge', P('M3 4.500h2.500l2 10.500h10l2-7.500H6.300') + C(9, 19, 1.4) + C(16.5, 19, 1.4)),
  cap: G('a-lift', P('M2.500 9.500L12 5l9.500 4.500L12 14z') + P('M6.500 11.500v4.300c3.2 2.300 7.8 2.3 11 0v-4.300') + P('M21.500 9.500v5')),
  spark: P('M11 4l1.800 5.200L18 11l-5.200 1.800L11 18l-1.800-5.200L4 11l5.200-1.800z', 'a-spin') + P('M18.500 15.500v4M16.500 17.500h4', 'a-blink'),
};

export const icon = (name) => `<svg class="i i-${name}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;

/** Fill every [data-icon] placeholder under `root`. Safe to call again after an icon name changes. */
export function paintIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    if (el.dataset.painted === el.dataset.icon) continue;
    el.dataset.painted = el.dataset.icon;
    el.innerHTML = icon(el.dataset.icon);
  }
}
