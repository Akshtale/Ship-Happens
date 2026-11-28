'use strict';
// Subtitle cue builder shared by the capture script (burned-in captions) and the SRT writer, so they can never disagree.
function wrapLines(text, max = 34) {
  const words = text.split(/\s+/); const lines = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
  if (cur) lines.push(cur);
  return lines;
}
function makeCues(vo, dur, pad = 0.3) {
  if (!vo) return [];
  const sentences = vo.split(/(?<=[.?!])\s+/);
  const chunks = [];
  for (const s of sentences) { const lines = wrapLines(s); for (let i = 0; i < lines.length; i += 2) chunks.push(lines.slice(i, i + 2).join('\n')); }
  const total = chunks.reduce((a, c) => a + c.length, 0); let t = pad; const span = dur - 2 * pad;
  // each cue ends 60 ms early so consecutive cues never overlap on screen
  return chunks.map((text) => { const len = (text.length / total) * span; const cue = { a: +t.toFixed(2), b: +(t + len - 0.06).toFixed(2), text }; t += len; return cue; });
}
module.exports = { wrapLines, makeCues };
