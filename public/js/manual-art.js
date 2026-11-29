// Drawings and infographic blocks for the Flight Manual. Everything is hand-written SVG and HTML with classes only
// (the app's content security policy allows no inline styles).
import { icon } from './icons.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** A labelled box. Lines after the first are secondary. */
const box = (x, y, w, h, lines, cls = '') => {
  const top = y + h / 2 - ((lines.length - 1) * 14) / 2;
  return `<g class="d-box ${cls}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7"/>${lines
    .map((t, i) => `<text x="${x + w / 2}" y="${top + i * 14}" class="${i ? 'd-sub' : 'd-main'}">${esc(t)}</text>`).join('')}</g>`;
};
/** An arrow along a path, with an optional label. */
const arrow = (d, label = '', lx = 0, ly = 0, cls = '', anchor = 'middle') => `<path class="d-arrow ${cls}" d="${d}" marker-end="url(#mn-tip)"/>${label ? `<text class="d-label ${cls}" x="${lx}" y="${ly}" text-anchor="${anchor}">${esc(label)}</text>` : ''}`;

const figure = (viewW, viewH, body, caption, label, cls = '') => `<figure class="mn-fig ${cls}"><svg viewBox="0 0 ${viewW} ${viewH}" role="img" aria-label="${esc(label || caption)}">${body}</svg><figcaption>${caption}</figcaption></figure>`;

/** The arrowhead every diagram shares; placed once in the manual. */
export const DEFS = '<svg class="mn-defs" aria-hidden="true" width="0" height="0"><defs><marker id="mn-tip" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="d-tip"/></marker></defs></svg>';

/* ---------------- the vessel, as a drawing sheet ---------------- */
const HULL_SIDE = `<path d="M376 100 L322 84 L262 78 L236 78 L226 68 L150 68 L140 80 L112 80 L104 66 L58 66 L48 80 L48 118 L58 130 L104 130 L112 116 L140 116 L150 126 L226 126 L236 118 L262 118 L322 114 Z"/>
  <ellipse cx="196" cy="97" rx="17" ry="66"/><ellipse cx="196" cy="97" rx="9" ry="56"/>
  <path d="M76 66 L50 26 L34 26 L40 66"/><path d="M76 130 L60 154 L46 154 L50 130"/>
  <path d="M112 98 H140 M118 84 V112 M126 84 V112 M134 84 V112"/>
  <path d="M118 126 L96 168 H152 L160 126 Z M106 150 H156 M112 138 H158 M126 128 L112 168 M144 128 L134 168"/>
  <path d="M48 86 H26 M48 98 H20 M48 112 H26"/><path d="M292 80 V50 M286 50 H298 M322 90 H350"/>
  <path class="d-fine" d="M158 80 H190 M205 80 H222 M158 114 H190 M205 114 H222 M246 90 H300 M64 84 H98 M64 112 H98 M330 98 H368"/>`;

export const blueprint = (callouts = true) => `<svg class="mn-blue" viewBox="0 0 420 214" role="img" aria-label="Side elevation of the vessel with its four system stations numbered">
  <g class="bp-grid">${Array.from({ length: 20 }, (_, i) => `<path d="M${i * 22} 0V214"/>`).join('')}${Array.from({ length: 10 }, (_, i) => `<path d="M0 ${i * 22 + 8}H420"/>`).join('')}</g>
  <rect class="bp-frame" x="6" y="6" width="408" height="202"/>
  <path class="bp-axis" d="M14 99 H400"/>
  <g class="bp-hull" transform="translate(10 2)">${HULL_SIDE}</g>
  <g class="bp-dim"><path d="M30 190 H386 M30 184 V196 M386 184 V196"/><text x="208" y="203">VESSEL, SIDE ELEVATION · NOT TO SCALE</text></g>
  ${callouts ? [[328, 101, 360, 40, '1'], [82, 62, 112, 28, '2'], [206, 33, 258, 24, '3'], [138, 152, 196, 168, '4']].map(([x, y, tx, ty, n]) => `<g class="bp-call"><path d="M${x} ${y} L${tx} ${ty}"/><circle class="bp-dot" cx="${x}" cy="${y}" r="3"/><circle cx="${tx}" cy="${ty}" r="11"/><text x="${tx}" y="${ty}">${n}</text></g>`).join('') : ''}
</svg>`;

/* ---------------- control room map ---------------- */
export const controlRoom = () => figure(420, 232, `
  <g class="d-screen"><rect x="4" y="4" width="412" height="224" rx="12"/></g>
  ${box(12, 12, 26, 208, ['A'], 'zone')}
  ${box(44, 12, 364, 28, ['B  time left · affected · status · ask the agent'], 'zone')}
  ${box(44, 46, 364, 24, ['C  next-step guide'], 'zone accent')}
  ${box(44, 76, 94, 144, ['D', 'flags', 'release notes', 'segments'], 'zone')}
  ${box(144, 76, 166, 92, ['E', '3D view and', 'system pins'], 'zone')}
  ${box(144, 174, 166, 46, ['F', 'people: select one'], 'zone')}
  ${box(316, 76, 92, 144, ['G', 'inspect', 'Flagsmith', 'log'], 'zone')}
`, 'A side rail · B header · C guide · D console · E vessel · F people · G details', 'Map of the control room screen with seven lettered areas', 'grow');

/* ---------------- the triage loop ---------------- */
export const triageFlow = () => `<ol class="mn-flow" aria-label="The four stages of triage">${[
  ['inspect', 'Diagnose', 'What does each person get?'], ['segments', 'Target', 'Which rule fits only them?'], ['shield', 'Mitigate', 'Override for that group'], ['pulse', 'Verify', 'Ask Flagsmith again'],
].map(([i, name, text], n) => `<li><span class="mn-hex">${icon(i)}</span><b>${n + 1}. ${name}</b><small>${text}</small></li>`).join('')}</ol>`;

/* ---------------- how Flagsmith decides ---------------- */
export const decision = () => figure(420, 236, `
  ${box(6, 86, 104, 62, ['Identity', 'crew_02', 'firmware = 2'])}
  ${arrow('M110 117 H146', 'traits', 128, 110)}
  <rect class="d-group" x="150" y="14" width="150" height="208" rx="10"/><text class="d-label" x="225" y="30">Flagsmith, first match wins</text>
  ${box(162, 40, 126, 44, ['1 · Identity override', 'this one person'])}
  ${box(162, 96, 126, 44, ['2 · Segment override', 'firmware < 3'], 'hot')}
  ${box(162, 152, 126, 44, ['3 · Environment', 'default'])}
  ${arrow('M225 84 V94', '')}${arrow('M225 140 V150', '')}
  ${arrow('M300 118 H338', '', 0, 0, 'hot')}
  ${box(342, 86, 72, 62, ['Flag: off', 'reason:', 'segment'], 'hot')}
`, 'An identity and its traits go in. The most specific rule that matches decides the flag, and the reason says which.', 'Flagsmith checks an identity override, then segment overrides, then the environment default', 'grow');

/* ---------------- two ways to end the same incident ---------------- */
const people = (x, y, states) => states.map((s, i) => {
  const cx = x + (i % 4) * 34 + 14, cy = y + Math.floor(i / 4) * 36 + 12;
  return `<g class="d-person ${s}"><circle cx="${cx}" cy="${cy}" r="6.5"/><path d="M${cx - 11} ${cy + 21} Q${cx - 11} ${cy + 8} ${cx} ${cy + 8} Q${cx + 11} ${cy + 8} ${cx + 11} ${cy + 21} Z"/></g>`;
}).join('');
// the base cause of The Oxygen Crisis: 12 people, 5 affected. Numbers from scripts/compare-paths.js
const WHO = [0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1];
export const blastRadius = () => figure(420, 168, `
  <text class="d-main" x="102" y="14">Global rollback</text><text class="d-main" x="318" y="14">Segment override</text>
  ${people(34, 26, WHO.map((bad) => (bad ? 'fixed' : 'lost')))}
  ${people(250, 26, WHO.map((bad) => (bad ? 'fixed' : 'kept')))}
  <path class="d-divider" d="M210 6 V150"/>
  <text class="d-stat lost" x="102" y="152">7 lose the feature</text><text class="d-stat kept" x="318" y="152">0 lose the feature</text>
`, '<span class="key fixed"></span>was affected, now safe <span class="key lost"></span>was fine, lost the feature <span class="key kept"></span>keeps it. The base cause of The Oxygen Crisis.', 'A global rollback takes the feature from 7 unaffected people; a segment override takes it from none', 'grow');

/* ---------------- the agent ---------------- */
export const agentLoop = () => figure(420, 262, `
  ${box(8, 8, 118, 50, ['Model', 'or fixed rules'])}
  ${box(294, 8, 118, 50, ['Flagsmith', 'read only'])}
  ${arrow('M126 22 H290', 'list flags · segments · evaluate', 208, 17)}
  ${arrow('M290 46 H130', 'answers', 208, 60)}
  ${arrow('M67 58 V96', 'one proposal', 75, 80, '', 'start')}
  ${box(8, 100, 118, 56, ['Code check', 'all affected,', 'no healthy'], 'hot')}
  ${arrow('M126 114 C190 96 190 74 130 50', 'rejected, with why', 180, 100, 'warn', 'start')}
  ${arrow('M67 156 V196', 'passes', 75, 180, '', 'start')}
  ${box(8, 200, 118, 50, ['You', 'approve or not'], 'human')}
  ${arrow('M126 225 H290', 'one single-use approval', 208, 219)}
  ${box(294, 200, 118, 50, ['Apply', 'one override'])}
  ${arrow('M353 200 V62', 'verify', 361, 134, '', 'start')}
`, 'The investigator has no tool that writes. Only your approval reaches Flagsmith with a change.', 'The model reads from Flagsmith, code checks its proposal, a person approves, one override is applied and verified', 'grow');

/* ---------------- your own project ---------------- */
export const ownPipeline = () => figure(420, 200, `
  ${box(6, 8, 108, 44, ['Your app', 'SDK + flags'])}${box(6, 66, 108, 44, ['Logs · database', 'who is failing'])}
  ${arrow('M60 52 V64', '')}
  ${arrow('M114 88 H150', 'CSV', 132, 81)}
  ${box(154, 62, 108, 52, ['Triage tool', 'on your machine'], 'hot')}
  ${box(306, 62, 108, 52, ['Your Flagsmith', 'cloud or self-hosted'])}
  ${arrow('M262 78 H302', 'read', 282, 72)}${arrow('M306 100 H266', '', 0, 0)}
  ${arrow('M208 114 V146', 'proposal', 216, 134, '', 'start')}
  ${box(154, 150, 108, 44, ['You', 'type env name'], 'human')}
  ${arrow('M262 172 H360 V118', 'one override', 300, 166)}
`, 'Read-only until you confirm. Looking people up stores nothing; the tool checks that first.', 'Data flows from your app and logs to the triage tool, which reads your Flagsmith and writes one override only after you confirm', 'grow');

export const scoreStrip = (label, right, total) => `<div class="mn-score"><b>${esc(label)}</b><span class="cells" role="img" aria-label="${right} of ${total} right">${Array.from({ length: total }, (_, i) => `<i class="${i < right ? 'ok' : 'no'}"></i>`).join('')}</span><em>${right} / ${total}</em></div>`;

export const stat = (value, label) => `<div class="mn-stat"><output>${value}</output><span>${label}</span></div>`;
export const cards = (items, cls = '') => `<ul class="mn-cards ${cls}">${items.map(([i, title, text]) => `<li><span class="mn-ico">${icon(i)}</span><span><b>${title}</b><small>${text}</small></span></li>`).join('')}</ul>`;
