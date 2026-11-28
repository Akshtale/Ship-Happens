#!/usr/bin/env node
'use strict';
// Writes the conformed voiceover, SRT and cue sheet from beats.js (same source the footage was cut from).
const fs = require('fs'); const path = require('path');
const BEATS = require('./beats'); const { makeCues } = require('./cues');
const OUT = path.join(__dirname, '..', '..', 'docs', 'trailer');
const tc = (s) => { const m = Math.floor(s / 60), r = s - m * 60; return `${String(m).padStart(2, '0')}:${String(Math.floor(r)).padStart(2, '0')}`; };
const srt = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${r.toFixed(3).padStart(6, '0').replace('.', ',')}`; };

let t = 0; const rows = [];
for (const b of BEATS) { rows.push({ ...b, start: t, end: t + b.dur }); t += b.dur; }

// ---- SRT ----
let n = 1; const out = [];
for (const r of rows) for (const c of makeCues(r.vo, r.dur)) out.push(`${n++}\n${srt(r.start + c.a)} --> ${srt(r.start + c.b)}\n${c.text}\n`);
fs.writeFileSync(path.join(OUT, 'ship-happens-trailer.srt'), out.join('\n'));

// ---- voiceover (grouped by beat) ----
const byBeat = []; for (const r of rows) { const l = byBeat[byBeat.length - 1]; if (l && l.beat === r.beat) { l.vo += ' ' + r.vo; l.end = r.end; } else byBeat.push({ beat: r.beat, start: r.start, end: r.end, vo: r.vo }); }
const vo = ['SHIP HAPPENS — 2:20 EDIT VOICEOVER (conformed to the real footage)', '',
  'Two lines differ from the supplied script because the original wording overstated what the app does:',
  '  - 0:14  "Same ship. Different evaluation."  ->  "Same flag. Different traits. Different outcome."',
  '          (Before the fix, Flagsmith evaluates the flag identically for both crew members: ON / STATIC. Only the traits differ.)',
  '  - 0:49  "The result comes from Flagsmith evaluations."  ->  "Then Flagsmith\'s own evaluations decide the real outcome."',
  '          (The preview is a local estimate from the segment rule, labelled as an estimate in the app. Flagsmith decides after applying.)',
  '', ...byBeat.map((b) => `${tc(b.start)}–${tc(b.end)}  ${b.vo}`), '',
  'READ: Calm, dry, precise. Slight urgency only in first 15 seconds. Do not sound like a movie trailer narrator.', ''].join('\n');
fs.writeFileSync(path.join(OUT, 'VOICEOVER.txt'), vo);

// ---- cue sheet ----
const md = ['# Trailer cue sheet (picture-locked cut)', '',
  `Total: ${tc(t)} (${t}s) · 1920×1080 · 30 fps · silent: voice, music and SFX are added in the edit.`, '',
  '| Time | Take | Beat | Voice | SFX / audio cue (from the brief) | What is on screen / truth note |', '|---|---|---|---|---|---|',
  ...rows.map((r) => `| ${tc(r.start)}–${tc(r.end)} | \`${r.id}\` | ${r.beat} | ${r.vo.replace(/\|/g, '/')} | ${r.sfx || '—'} | ${r.truth} |`), ''].join('\n');
fs.writeFileSync(path.join(OUT, 'CUE_SHEET.md'), md);
console.log('wrote SRT, VOICEOVER.txt, CUE_SHEET.md; total', t, 's;', out.length, 'subtitle cues');
