import { esc } from './util.js';

// The brand kit's vessel schematic (assets/brand/illustrations/vessel-schematic.svg), with the four zones driven by
// live system status instead of the baked-in mock colours. System i maps to a zone by position.
const ZONES = [
  { id: 'zone-life-support', x: 388, y: 211, w: 144, h: 92, r: 10 },
  { id: 'zone-core', x: 402, y: 526, w: 116, h: 72, r: 10 },
  { id: 'zone-habitat-a', x: 310, y: 336, w: 129, h: 135, r: 12 },
  { id: 'zone-habitat-b', x: 481, y: 336, w: 129, h: 135, r: 12 },
];

function renderSchematic(systems) {
  const zones = systems.map((s, i) => {
    const z = ZONES[i];
    return `<g id="${z.id}" class="zone ${s.status}"><title>${i + 1}. ${esc(s.label)}: ${esc(s.status)}</title>
      <rect class="z-box" x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="${z.r}"/>
      <text class="z-num" x="${z.x + z.w / 2}" y="${z.y + z.h / 2}">${i + 1}</text></g>`;
  }).join('');
  return `<svg class="ship-svg" viewBox="262 56 396 610" role="img" aria-label="Vessel with ${systems.length} systems: ${systems.map((s, i) => `${i + 1}, ${esc(s.label)} ${esc(s.status)}`).join('; ')}">
    <defs><linearGradient id="shHull" x1="0" x2="1"><stop offset="0" stop-color="#283640"/><stop offset=".55" stop-color="#111820"/><stop offset="1" stop-color="#30414B"/></linearGradient></defs>
    <path class="schematic-hull" d="M460 69L543 122L543 183L642 245L642 455L557 512L557 598L460 651L363 598L363 512L278 455L278 245L377 183L377 122Z"/>
    <g class="schematic-grid"><path d="M377 183H543M278 312H642M363 512H557M460 69V651"/></g>
    ${zones}
  </svg>`;
}

/** Returns { html, layout }. Four systems get the kit's vertical schematic; any other count keeps the wide generated ship. */
export function renderShip(systems, scene = 'space') {
  if (scene === 'space' && systems.length === ZONES.length) return { html: renderSchematic(systems), layout: 'schematic' };
  return { html: renderWide(systems), layout: 'wide' };
}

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
