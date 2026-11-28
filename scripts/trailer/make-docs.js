#!/usr/bin/env node
'use strict';
// Writes the voiceover script (by character) and the take-by-take cue sheet from beats.js: the same source the footage was cut from.
const fs = require('fs'); const path = require('path');
const { build } = require('./lines'); const BEATS = require('./beats');
const OUT = path.join(__dirname, '..', '..', 'docs', 'trailer');
const D = build();
const tc = (s) => { const m = Math.floor(s / 60), r = s - m * 60; return `${String(m).padStart(2, '0')}:${r.toFixed(1).padStart(4, '0')}`; };
const WHO = { control: 'MISSION CONTROL', computer: 'SHIP COMPUTER', engineer: 'THE ENGINEER' };

const vo = ['SHIP HAPPENS — TRAILER DIALOGUE (v2, ' + tc(D.total) + ')', '',
  'Three characters. Every technical sentence is something the app actually does; the jokes make no product claims.',
  '  MISSION CONTROL — serious, calm, a little concerned, never shouting. (Mixer adds a radio filter.)',
  '  SHIP COMPUTER   — smooth, deadpan, politely catastrophic. (Mixer adds a slight synthetic sheen.)',
  '  THE ENGINEER    — natural, grounded, dry; explains the real Flagsmith behaviour. NOT a movie-trailer voice.', '',
  'Changes from the originally supplied script, because the old wording overstated the app:',
  '  - "Same ship. Different evaluation."  ->  "Same flag. Different traits. Different impact."',
  '      Before the fix Flagsmith evaluates the flag identically for both crew members (ON / STATIC); only their traits differ.',
  '  - "The result comes from Flagsmith evaluations."  ->  "Flagsmith decides the real outcome afterwards."',
  '      The blast-radius preview is a local estimate from the segment rule (labelled as one in the app).', '',
  'Timing below is the CUE, not the length: lines may run past their take. Real lengths come from the recorded audio.', ''];
for (const l of D.lines) vo.push(`${tc(l.start)}  ${WHO[l.who].padEnd(15)} ${l.text}`);
vo.push('', 'Total lines: ' + D.lines.length + '. Generate them with scripts/trailer/make-voices.py, then run scripts/trailer/mix-audio.js.', '');
fs.writeFileSync(path.join(OUT, 'VOICEOVER.txt'), vo.join('\n'));

const rows = D.takes.map((t) => { const b = BEATS.find((x) => x.id === t.id); return `| ${tc(t.start)}–${tc(t.start + t.dur)} | \`${t.id}\` | ${t.beat} | ${b.voice.map((v) => `**${WHO[v.who]}**: ${v.text}`).join('<br>') || '—'} | ${(b.sfx || []).map((s) => `${s.name}@${s.at}`).join(', ') || '—'} | ${b.truth} |`; });
fs.writeFileSync(path.join(OUT, 'CUE_SHEET.md'), ['# Trailer cue sheet (v2)', '',
  `Total ${tc(D.total)} (${D.total}s) · 1920×1080 · 30 fps · ${D.takes.length} takes · ${D.lines.length} dialogue lines · ${D.sfx.length} SFX cues.`, '',
  'Picture is captured from the running app and the real Flagsmith dashboard. Music and SFX are synthesized (original, no licences). Dialogue is generated separately.', '',
  '| Time | Take | Beat | Dialogue | SFX (name@seconds into take) | What is on screen / truth note |', '|---|---|---|---|---|---|', ...rows, ''].join('\n'));
console.log('wrote VOICEOVER.txt and CUE_SHEET.md');
