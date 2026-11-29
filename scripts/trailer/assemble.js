#!/usr/bin/env node
'use strict';
// Joins the filmed scenes, lays the narration and sound on them at a broadcast-friendly loudness, and writes:
//   <work>/out/ship-happens-trailer-clean.mp4      no captions (upload this with narration.srt as the subtitle file)
//   docs/demo/ship-happens-demo.mp4                captions burned in, in a strip below the picture so they hide nothing
//   docs/demo/ship-happens-demo.srt, SCRIPT.md
//
//   node scripts/trailer/assemble.js <work-dir>
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const [workArg] = process.argv.slice(2);
if (!workArg) { console.error('which work directory? node scripts/trailer/assemble.js <work-dir>'); process.exit(1); }
const WORK = path.resolve(workArg);
const OUT = path.join(WORK, 'out');
const DOCS = path.join(__dirname, '..', '..', 'docs', 'demo');
const timeline = JSON.parse(fs.readFileSync(path.join(WORK, 'timeline.json'), 'utf8'));
const ff = (args, options = {}) => cp.spawnSync('ffmpeg', ['-y', '-hide_banner', ...args], { encoding: 'utf8', maxBuffer: 1 << 28, ...options });
const must = (args, options) => { const r = ff(args, options); if (r.status !== 0) throw new Error(r.stderr.slice(-3000)); return r; };

fs.mkdirSync(OUT, { recursive: true });
const list = path.join(OUT, 'clips.txt');
fs.writeFileSync(list, timeline.scenes.map((s) => {
  const file = path.join(WORK, 'clips', `${s.id}.mp4`);
  if (!fs.existsSync(file)) throw new Error(`not filmed yet: ${s.id}`);
  // a clip even a few frames short would pull every later line of narration out of step
  const frames = Number(cp.execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', file]).toString().trim());
  if (frames !== Math.round(s.length * 30)) throw new Error(`${s.id} has ${frames} frames, the narration needs ${Math.round(s.length * 30)}: film it again`);
  return `file '${file.replace(/\\/g, '/')}'`;
}).join('\n'));
const picture = path.join(OUT, 'picture.mp4');
// copying the streams would lose about a frame at every join, so each frame is given its exact time again
must(['-f', 'concat', '-safe', '0', '-i', list, '-vf', 'setpts=N/30/TB', '-r', '30', '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-pix_fmt', 'yuv420p', picture]);
const total = Math.round(timeline.total * 30);
const count = (file) => Number(cp.execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', file]).toString().trim());
if (count(picture) !== total) throw new Error(`the joined picture has ${count(picture)} frames, not ${total}`);

// two-pass loudness: measure, then apply
const TARGET = 'I=-15:TP=-1.5:LRA=11';
const mix = path.join(WORK, 'mix.wav');
const first = must(['-i', mix, '-af', `loudnorm=${TARGET}:print_format=json`, '-f', 'null', '-']);
const seen = JSON.parse(first.stderr.slice(first.stderr.lastIndexOf('{'), first.stderr.lastIndexOf('}') + 1));
const audio = path.join(OUT, 'sound.wav');
must(['-i', mix, '-af', `loudnorm=${TARGET}:measured_I=${seen.input_i}:measured_TP=${seen.input_tp}:measured_LRA=${seen.input_lra}:measured_thresh=${seen.input_thresh}:offset=${seen.target_offset}:linear=true`, '-ar', '48000', audio]);

const AAC = ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000'];
const clean = path.join(OUT, 'ship-happens-trailer-clean.mp4');
must(['-i', picture, '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', ...AAC, '-movflags', '+faststart', '-shortest', clean]);

fs.copyFileSync(path.join(WORK, 'narration.srt'), path.join(OUT, 'narration.srt'));
const style = 'FontName=Arial,FontSize=10,PrimaryColour=&H00EDF5F7,Outline=0,Shadow=0,Alignment=2,MarginV=7';
const captioned = path.join(OUT, 'captioned.mp4');
// run inside the output folder so the subtitle filter needs no Windows path escaping
must(['-i', 'picture.mp4', '-i', 'sound.wav', '-map', '0:v', '-map', '1:a', '-vf', `scale=1760:990:flags=lanczos,pad=1920:1080:80:0:color=0x05070a,subtitles=narration.srt:force_style='${style}'`, '-c:v', 'libx264', '-crf', '22', '-preset', 'slow', '-pix_fmt', 'yuv420p', ...AAC, '-movflags', '+faststart', '-shortest', 'captioned.mp4'], { cwd: OUT });

const probe = (file) => JSON.parse(cp.execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,sample_rate,channels', '-of', 'json', file]).toString());
const info = probe(captioned);
const seconds = Number(info.format.duration);
if (seconds >= 180) throw new Error(`too long: ${seconds.toFixed(1)} s (must be under 3 minutes)`);
if (!info.streams.some((s) => s.codec_type === 'audio')) throw new Error('no audio stream');
if (count(captioned) !== total || Math.abs(seconds - timeline.total) > 0.1) throw new Error(`picture and sound are out of step: ${count(captioned)} frames, ${seconds} s, expected ${timeline.total} s`);
const loudness = must(['-i', captioned, '-af', 'ebur128=peak=true', '-f', 'null', '-']).stderr;
const summary = loudness.slice(loudness.lastIndexOf('Summary:'));
const integrated = Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)[1]);
const peak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)[1]);

fs.copyFileSync(captioned, path.join(DOCS, 'ship-happens-demo.mp4'));
fs.copyFileSync(path.join(WORK, 'narration.srt'), path.join(DOCS, 'ship-happens-demo.srt'));
const stamp = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
fs.writeFileSync(path.join(DOCS, 'SCRIPT.md'), `# Demo video

[ship-happens-demo.mp4](ship-happens-demo.mp4): ${stamp(seconds)}, narrated, captions burned in. Subtitles: [ship-happens-demo.srt](ship-happens-demo.srt).

## How it was made

- **Voices:** synthetic, generated on this machine with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0).
- **Sound and music:** synthesized from scratch by [sound.py](../../scripts/trailer/sound.py). No samples or stock audio.
- **Picture:** filmed from the running app, the self-hosted Flagsmith dashboard and the command-line tool by [capture.js](../../scripts/trailer/capture.js). Flag states, counts and command output come from the filmed run.
- **Edited on top:** labels, cards and highlight rings. The recorder bypasses the page's Content Security Policy to draw them, so the video is not evidence about the policy. The 3D models also appear alone on a dark stage, the two-fix comparison and the finale are animations of outcomes measured live in Flagsmith, and the agent skill scene replays an excerpt of a [recorded run](../agent-run/run-2026-11-29.md).
- **Cut:** time spent waiting for the model, with the real waiting time shown on screen.
- **Simulated:** the crew, the shop's customers, and the 240 experiment players.

To rebuild: see the comments at the top of the three scripts in [scripts/trailer](../../scripts/trailer/).

## Narration

| Time | Voice | Line |
|---|---|---|
${timeline.lines.map((l) => `| ${stamp(l.start)} | ${{ CONTROL: 'Control', COMPUTER: 'Ship computer', ENGINEER: 'Engineer' }[l.speaker]} | ${l.text} |`).join('\n')}
`);
const video = info.streams.find((s) => s.codec_type === 'video');
const sound = info.streams.find((s) => s.codec_type === 'audio');
console.log(`captioned ${stamp(seconds)} (${seconds.toFixed(1)} s) ${video.width}x${video.height} ${video.codec_name} + ${sound.codec_name} ${sound.sample_rate} Hz ${sound.channels} ch, ${integrated} LUFS, true peak ${peak} dBFS, ${(fs.statSync(captioned).size / 1048576).toFixed(1)} MB`);
console.log(`clean     ${clean}`);
