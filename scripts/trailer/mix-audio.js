#!/usr/bin/env node
'use strict';
// Mixes the trailer audio and writes the deliverables.
//   node scripts/trailer/mix-audio.js [--voice-dir DIR] [--video build/ship-happens-trailer.mp4]
// Inputs : clean picture master (no captions), synthesized music bed + SFX, and (optional) one WAV per dialogue line.
// Outputs: docs/trailer/build/ship-happens-trailer-clean.mp4      picture + audio, NO burned-in captions (upload with the SRT)
//          docs/trailer/build/ship-happens-trailer-captioned.mp4  same, captions burned in (use only one of the two on YouTube/Loom)
//          docs/trailer/ship-happens-trailer.srt                  cue timing from the ACTUAL line lengths when voice files exist
// Without voice files you still get a picture + music + SFX cut and a clear list of what is missing.
const fs = require('fs'); const path = require('path'); const cp = require('child_process');
const { build } = require('./lines'); const { makeCues } = require('./cues');

const ROOT = path.join(__dirname, '..', '..');
const AUDIO = path.join(ROOT, 'docs', 'trailer', 'audio');
const BUILD = path.join(ROOT, 'docs', 'trailer', 'build');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const VOICE = path.resolve(arg('--voice-dir', path.join(AUDIO, 'voice')));
const VIDEO = path.resolve(arg('--video', path.join(BUILD, 'ship-happens-trailer.mp4')));
const D = build();
const run = (bin, a, o = {}) => cp.spawnSync(bin, a, { encoding: 'utf8', maxBuffer: 1 << 28, ...o });
const dur = (f) => parseFloat(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).stdout);

// ---------- which lines have real audio? ----------
const lines = D.lines.map((l) => { const f = path.join(VOICE, l.id + '.wav'); const have = fs.existsSync(f); return { ...l, file: f, have, dur: have ? dur(f) : l.estDur }; });
const missing = lines.filter((l) => !l.have);
console.log(`voice lines: ${lines.length - missing.length}/${lines.length} present in ${path.relative(ROOT, VOICE)}`);
if (missing.length) console.log('  missing:', missing.map((l) => l.id).join(', '));
const sorted = [...lines].sort((a, b) => a.start - b.start);
const overlaps = [];
for (let i = 0; i < sorted.length - 1; i++) { const over = sorted[i].start + sorted[i].dur - sorted[i + 1].start; if (over > 0.05 && sorted[i].have) { overlaps.push(sorted[i].id); console.log(`  ${missing.length ? 'WARNING' : 'ERROR'} ${sorted[i].id} runs ${over.toFixed(2)}s into ${sorted[i + 1].id}: shorten the line or move its cue in beats.js`); } }
// a final export (every voice present) must not ship overlapping dialogue; partial previews only warn
if (overlaps.length && !missing.length && process.env.ALLOW_OVERLAP !== '1') { console.error('refusing to publish: overlapping dialogue (set ALLOW_OVERLAP=1 only for a deliberate overlap)'); process.exit(1); }
// never leave a stale master from an earlier run next to a new one
for (const f of ['ship-happens-trailer-clean.mp4', 'ship-happens-trailer-captioned.mp4']) { try { fs.unlinkSync(path.join(BUILD, f)); } catch { /* none yet */ } }

// ---------- SRT (actual lengths where known) ----------
const srtT = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${r.toFixed(3).padStart(6, '0').replace('.', ',')}`; };
const cues = [];
for (const l of sorted) for (const c of makeCues(l.text, l.dur, 0.02)) cues.push({ a: l.start + c.a, b: l.start + c.b, text: c.text });
cues.sort((x, y) => x.a - y.a); for (let i = 0; i < cues.length - 1; i++) cues[i].b = Math.min(cues[i].b, cues[i + 1].a - 0.03);
const srt = path.join(ROOT, 'docs', 'trailer', missing.length ? 'ship-happens-trailer.estimated.srt' : 'ship-happens-trailer.srt'); // never confuse estimated timing with the real thing
fs.writeFileSync(srt, cues.map((c, i) => `${i + 1}\n${srtT(c.a)} --> ${srtT(c.b)}\n${c.text}\n`).join('\n'));
console.log(`SRT: ${cues.length} cues -> ${path.relative(ROOT, srt)} (${missing.length ? 'ESTIMATED timing: re-run after the voices exist' : 'timed from the real audio'})`);

if (!fs.existsSync(VIDEO)) { console.error('picture master not found:', VIDEO); process.exit(1); }

// ---------- filter graph ----------
const SFX_GAIN = { ping: 0.5, tick: 0.35, click: 0.5, latch: 0.7, chord: 0.55, chime: 0.5, static: 0.4, bass: 0.8 };
const CHAIN = {
  control: 'highpass=f=320,lowpass=f=3300,acompressor=threshold=0.08:ratio=4:attack=5:release=90,volume=1.25',      // radio
  computer: 'highpass=f=130,lowpass=f=9500,aecho=0.8:0.5:14:0.22,acompressor=threshold=0.1:ratio=3,volume=1.1',    // slight synthetic sheen
  engineer: 'highpass=f=85,acompressor=threshold=0.1:ratio=3:attack=8:release=140,volume=1.2',
};
const inputs = ['-i', VIDEO, '-i', path.join(AUDIO, 'music-bed.wav')]; const g = []; let n = 2;
const sfxLabels = [];
for (const s of D.sfx) { inputs.push('-i', path.join(AUDIO, 'sfx', s.name + '.wav')); const ms = Math.round(s.at * 1000); g.push(`[${n}:a]aresample=48000,volume=${((SFX_GAIN[s.name] ?? 0.5) * s.gain).toFixed(3)},adelay=${ms}|${ms}[sf${n}]`); sfxLabels.push(`[sf${n}]`); n++; }
const voiceLabels = [];
for (const l of lines.filter((x) => x.have)) { inputs.push('-i', l.file); const ms = Math.round(l.start * 1000); g.push(`[${n}:a]aresample=48000,${CHAIN[l.who]},adelay=${ms}|${ms}[vo${n}]`); voiceLabels.push(`[vo${n}]`); n++; }
g.push(`[1:a]aresample=48000,volume=0.9[mus]`);
g.push(`${sfxLabels.join('')}amix=inputs=${sfxLabels.length}:normalize=0:duration=longest[sfxb]`);
let musOut = '[mus]'; const mixIn = ['[sfxb]'];
if (voiceLabels.length) {
  g.push(`${voiceLabels.join('')}amix=inputs=${voiceLabels.length}:normalize=0:duration=longest,apad=whole_dur=${D.total.toFixed(3)},asplit=2[vmix][vkey]`);
  g.push(`[mus][vkey]sidechaincompress=threshold=0.02:ratio=10:attack=15:release=420:makeup=1[musd]`); musOut = '[musd]'; mixIn.push('[vmix]');
}
g.push(`${musOut}${mixIn.join('')}amix=inputs=${1 + mixIn.length}:normalize=0:duration=longest,apad=whole_dur=${D.total.toFixed(3)},atrim=0:${D.total.toFixed(3)}[pre]`);
fs.mkdirSync(BUILD, { recursive: true });
const script = path.join(BUILD, 'mix.filter'); fs.writeFileSync(script, g.join(';\n'));

// ---------- premix, then master to -14 LUFS with true-peak headroom ----------
const pre = path.join(BUILD, 'premix.wav');
let r = run('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex_script', script, '-map', '[pre]', '-ar', '48000', '-ac', '2', pre]);
if (r.status) { console.error(r.stderr); process.exit(1); }
// The mix is peaky (SFX transients over a quiet bed), so linear loudnorm cannot reach -14 LUFS without breaking the peak ceiling.
// Chain: gentle bus compression -> dynamic loudnorm (-14 LUFS, -2 dBTP) -> final limiter, leaving headroom for the AAC encode.
const ln = 'acompressor=threshold=0.14:ratio=2.5:attack=10:release=160:makeup=2,loudnorm=I=-14:TP=-2:LRA=11,alimiter=limit=0.79:level=false,aresample=48000';  // loudnorm works at 192 kHz internally: pin the output to 48 kHz
const aud = path.join(BUILD, 'final-audio.m4a');
r = run('ffmpeg', ['-y', '-v', 'error', '-i', pre, '-af', ln, '-ar', '48000', '-ac', '2', '-c:a', 'aac', '-b:a', '192k', aud]); if (r.status) { console.error(r.stderr); process.exit(1); }

// ---------- mux: clean + captioned ----------
const clean = path.join(BUILD, 'ship-happens-trailer-clean.mp4'); const capt = path.join(BUILD, 'ship-happens-trailer-captioned.mp4');
r = run('ffmpeg', ['-y', '-v', 'error', '-i', VIDEO, '-i', aud, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'copy', '-shortest', '-movflags', '+faststart', clean]); if (r.status) { console.error(r.stderr); process.exit(1); }
const fontsdir = path.join(__dirname, 'fonts', 'ttf');
if (missing.length) console.log('captioned version SKIPPED: captions would be timed to estimates, not to real speech. Add the voices, re-run, and it is built.');
const style = "FontName=Inter,FontSize=56,PrimaryColour=&H00E4EFF5,BackColour=&HC0180B0B,BorderStyle=3,Outline=12,Shadow=0,Alignment=2,MarginV=96";
if (!missing.length) r = run('ffmpeg', ['-y', '-v', 'error', '-i', clean, '-vf', `subtitles=${srt}:fontsdir=${fontsdir}:original_size=1920x1080:force_style='${style}'`, '-c:v', 'libx264', '-crf', '17', '-preset', 'fast', '-c:a', 'copy', '-movflags', '+faststart', capt]);
if (!missing.length && r.status) console.error('captioned version failed:', r.stderr.slice(0, 400));

// ---------- verify ----------
const e = run('ffmpeg', ['-hide_banner', '-i', clean, '-af', 'ebur128=peak=true', '-f', 'null', '-']).stderr;
const I = (e.match(/I:\s+(-?[\d.]+) LUFS/g) || []).pop(); const TP = (e.match(/Peak:\s+(-?[\d.]+) dBFS/g) || []).pop();
console.log(`audio: integrated ${I} · true peak ${TP} (target -14 LUFS, true peak below -1 dBFS; mastered to -2 dBTP so the AAC encode stays under -1)`);
for (const f of [clean, capt]) if (fs.existsSync(f)) console.log(`${path.relative(ROOT, f)}  ${dur(f).toFixed(2)}s  ${(fs.statSync(f).size / 1e6).toFixed(1)} MB`);
