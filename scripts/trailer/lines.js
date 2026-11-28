#!/usr/bin/env node
'use strict';
// Flattens beats.js into global timings: takes, voice lines and SFX cues. `node lines.js` prints JSON for the Python tools.
const BEATS = require('./beats');
const WPS = 2.6; // estimated speaking rate for a calm read (words / second), used only until real audio exists

function build() {
  let t = 0; const takes = []; const lines = []; const sfx = [];
  for (const b of BEATS) {
    takes.push({ id: b.id, beat: b.beat, start: +t.toFixed(3), dur: b.dur });
    for (const v of b.voice) {
      const words = v.text.split(/\s+/).length;
      lines.push({ id: v.id, who: v.who, text: v.text, start: +(t + v.at).toFixed(3), estDur: +Math.max(0.8, words / WPS).toFixed(2), take: b.id });
    }
    for (const s of b.sfx || []) sfx.push({ name: s.name, at: +(t + s.at).toFixed(3), gain: s.gain ?? 1, take: b.id });
    t += b.dur;
  }
  return { total: +t.toFixed(3), takes, lines, sfx };
}
module.exports = { build, WPS };
if (require.main === module) process.stdout.write(JSON.stringify(build(), null, 1));
