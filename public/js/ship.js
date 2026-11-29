import { esc } from './util.js';

// The flat fallback for browsers without WebGL (and for scenarios whose system count no 3D model fits).
export const renderShip = (systems) => ({ html: renderWide(systems), layout: 'wide' });

/** Side-profile vessel for missions with a different number of systems. Each module reflects a system's live status. */
function renderWide(systems) {
  const n = systems.length;
  const W = 720, H = 230, mw = Math.min(150, (560 - (n - 1) * 16) / n), gap = 16;
  const total = n * mw + (n - 1) * gap;
  const x0 = 90 + (560 - total) / 2;

  const modules = systems.map((s, i) => {
    const x = x0 + i * (mw + gap);
    const cx = x + mw / 2;
    return `<g class="module ${s.status}">
      <rect class="room" x="${x}" y="66" width="${mw}" height="100" rx="3"/>
      <g class="windows"><rect x="${x + 10}" y="74" width="${(mw - 36) / 3}" height="8"/><rect x="${x + 14 + (mw - 36) / 3}" y="74" width="${(mw - 36) / 3}" height="8"/><rect x="${x + 18 + 2 * (mw - 36) / 3}" y="74" width="${(mw - 36) / 3}" height="8"/></g>
      <circle class="light" cx="${x + mw - 12}" cy="${66 + 14}" r="3.5"/>
      <text class="room-name" x="${cx}" y="116">${esc(s.label)}</text>
      <text class="room-stat" x="${cx}" y="142">${esc(s.status)}</text>
      ${i < n - 1 ? `<path class="conduit conduit-in" d="M${x + mw} 116 H${x + mw + gap}"/>` : ''}
    </g>`;
  }).join('');

  return `<svg class="ship-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Vessel with ${n} systems: ${systems.map((s) => `${esc(s.label)} ${esc(s.status)}`).join(', ')}">
    <defs><linearGradient id="hullGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14232b"/><stop offset="1" stop-color="#0a1216"/></linearGradient></defs>
    <path class="hull" d="M34 115 Q42 38 130 32 H600 Q690 38 700 115 Q690 192 600 198 H130 Q42 192 34 115Z"/>
    <path class="hull-line" d="M60 115 H80 M640 115 H690"/>
    <path class="hull-line" d="M120 50 H610 M120 180 H610"/>
    ${modules}
  </svg>`;
}
