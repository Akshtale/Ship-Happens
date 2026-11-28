#!/usr/bin/env python3
"""Original, synthesized sound design for the trailer: no samples, no third-party audio, no licences to track.

Writes (48 kHz stereo WAV):
  docs/trailer/audio/sfx/{ping,tick,click,latch,chord,chime,static,bass}.wav   the six motifs + radio static + bass hit
  docs/trailer/audio/music-bed.wav                                              minimal analog pulse, shaped to the edit

The music follows the brief: off for the emergency, enters on the "feature flag" reveal, builds through the investigation,
drops to near silence at the approval, resolves warmly at the recovery, thins out for the proof shots, one short motif at the end.
"""
import json, os, subprocess, wave
import numpy as np

SR = 48000
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'docs', 'trailer', 'audio')
os.makedirs(os.path.join(OUT, 'sfx'), exist_ok=True)
D = json.loads(subprocess.check_output(['node', os.path.join(HERE, 'lines.js')]))
T = {t['id']: t['start'] for t in D['takes']}
rng = np.random.default_rng(7)  # fixed seed: the same files every run


def wav(path, x, peak=0.85):
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1: x = np.stack([x, x], 1)
    m = np.max(np.abs(x)) or 1.0
    x = x / m * peak
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())


def tt(d): return np.arange(int(SR * d)) / SR
def dec(t, tau): return np.exp(-t / tau)
def sine(f, t): return np.sin(2 * np.pi * f * t)


def bandpass_noise(d, lo, hi):
    n = rng.standard_normal(int(SR * d)); F = np.fft.rfft(n); fr = np.fft.rfftfreq(len(n), 1 / SR)
    F[(fr < lo) | (fr > hi)] = 0
    return np.fft.irfft(F, len(n))


def place(buf, x, at):
    i = int(at * SR); buf[i:i + len(x)] += x[:max(0, len(buf) - i)]


# ------------------------------------------------------------------ SFX motifs ------------------------------------------------------------------
def sfx():
    t = tt(0.7); ping = np.zeros(len(t))
    for at, f in ((0.0, 740), (0.24, 988)):
        tt_ = tt(0.4); place(ping, (sine(f, tt_) + 0.35 * sine(2 * f, tt_)) * dec(tt_, 0.11), at)
    wav(f'{OUT}/sfx/ping.wav', ping)

    t = tt(0.08); wav(f'{OUT}/sfx/tick.wav', sine(2400, t) * dec(t, 0.008) + 0.25 * rng.standard_normal(len(t)) * dec(t, 0.004))

    t = tt(0.2); wav(f'{OUT}/sfx/click.wav', sine(150, t) * dec(t, 0.03) + 0.5 * sine(1400, t) * dec(t, 0.01) + 0.15 * rng.standard_normal(len(t)) * dec(t, 0.006))

    lat = np.zeros(int(SR * 0.8)); t = tt(0.25)
    place(lat, sine(88, t) * dec(t, 0.05), 0.0)
    place(lat, bandpass_noise(0.12, 1500, 6000)[:int(SR * 0.12)] * dec(tt(0.12), 0.02), 0.07)
    t = tt(0.5); place(lat, (0.5 * sine(1900, t) + 0.3 * sine(2740, t)) * dec(t, 0.12), 0.1)
    wav(f'{OUT}/sfx/latch.wav', lat)

    t = tt(2.6); ch = np.zeros(len(t))
    for f, g in ((220, 0.7), (277.18, 0.55), (329.63, 0.55), (493.88, 0.3), (440, 0.4)):
        ch += g * sine(f, t) * (1 - np.exp(-t / 0.18)) * dec(t, 1.3)
    wav(f'{OUT}/sfx/chord.wav', ch)

    t = tt(2.8); bell = sum(g * sine(f, t) * dec(t, tau) for f, g, tau in ((1318.5, 1, 1.0), (1318.5 * 2.76, 0.4, 0.5), (1318.5 * 5.4, 0.15, 0.25)))
    wav(f'{OUT}/sfx/chime.wav', bell)

    t = tt(0.75); n = bandpass_noise(0.75, 300, 3000); am = 0.6 + 0.4 * np.sin(2 * np.pi * 23 * t)
    wav(f'{OUT}/sfx/static.wav', n * am * np.minimum(1, t / 0.03) * dec(t, 0.5), peak=0.45)

    t = tt(1.8); wav(f'{OUT}/sfx/bass.wav', (sine(55, t) + 0.3 * sine(110, t)) * (1 - np.exp(-t / 0.08)) * dec(t, 0.8))


# ------------------------------------------------------------------ music bed ------------------------------------------------------------------
def kf(points, t):
    xs, ys = zip(*sorted(points)); return np.interp(t, xs, ys)


def music():
    total = D['total'] + 3.0
    n = int(SR * total); t = np.arange(n) / SR
    beat = 0.6  # 100 BPM
    on = T['02-twist'] + 4.8
    ap, ap_end = T['08-approve'], T['08-approve'] + 6.6

    sub_g = kf([(0, 0), (on, 0), (on + 0.4, 0.7), (ap - 0.3, 0.75), (ap + 0.5, 0.22), (ap_end - 0.2, 0.22), (ap_end, 0), (T['09a-before'], 0),
                (T['09c-after'], 0.55), (T['10-dashboard'], 0.32), (T['14-end'], 0.32), (T['14-end'] + 2.5, 0), (total, 0)], t)
    pad_g = kf([(0, 0), (T['03-title'], 0), (T['03-title'] + 1.5, 0.5), (T['06-propose'], 0.62), (ap, 0.22), (ap_end, 0), (T['09a-before'], 0),
                (T['09c-after'], 0.85), (T['09d-grade'], 0.65), (T['10-dashboard'], 0.45), (T['13-cli'] + 5, 0.45), (T['14-end'] + 1, 0.75), (T['14-end'] + 5.0, 0), (total, 0)], t)
    hat_g = kf([(0, 0), (T['04-compare'] + 0.5, 0), (T['04-compare'] + 2.5, 0.5), (T['06-propose'], 0.85), (ap - 0.5, 0.85), (ap, 0), (total, 0)], t)
    arp_g = kf([(0, 0), (T['05-cause'], 0), (T['05-cause'] + 3, 0.6), (T['06-propose'], 0.75), (ap - 0.5, 0.75), (ap, 0), (total, 0)], t)

    sub = np.zeros(n); hat = np.zeros(n); arp = np.zeros(n); pad = np.zeros(n)
    # sub pulse: one plucked sine per beat
    k = tt(0.55)
    for b in np.arange(on, total - 0.6, beat):
        place(sub, sine(55, k) * dec(k, 0.16), b)
    # hats on the off-beats, very quiet
    h = bandpass_noise(0.05, 6500, 14000)[:int(SR * 0.05)] * dec(tt(0.05), 0.012)
    for b in np.arange(T['04-compare'], ap, beat):
        place(hat, h, b + beat / 2)
    # A-minor pentatonic arpeggio, 8th notes
    notes = [220.0, 261.63, 293.66, 329.63, 392.0, 329.63, 293.66, 261.63]
    kk = tt(0.3)
    for i, b in enumerate(np.arange(T['05-cause'], ap, beat / 2)):
        f = notes[i % len(notes)]; place(arp, (sine(f, kk) + 0.3 * sine(2 * f, kk)) * dec(kk, 0.09), b)
    # slow pad: Am - F - C - G, 2.4 s each, band-limited saws (6 harmonics) with a slow swell
    chords = [(110.0, 130.81, 164.81), (87.31, 110.0, 130.81), (130.81, 164.81, 196.0), (98.0, 123.47, 146.83)]
    seg = 2.4; st = tt(seg + 0.9)
    for i, start in enumerate(np.arange(T['03-title'], total - 1, seg)):
        c = chords[i % 4]; x = np.zeros(len(st))
        for f in c:
            for det in (-0.4, 0.4):
                for hh in range(1, 7): x += sine(f * hh * (1 + det / 1200), st) / hh
        place(pad, x * np.minimum(1, st / 0.7) * np.minimum(1, (seg + 0.9 - st) / 0.8) * 0.06, start)
    mono = sub * sub_g * 0.55 + hat * hat_g * 0.16 + arp * arp_g * 0.12 + pad * pad_g
    # light stereo spread from a short, different delay on the right channel
    right = mono + 0.0; d = int(0.011 * SR); right[d:] = 0.7 * mono[d:] + 0.3 * mono[:-d]
    wav(f'{OUT}/music-bed.wav', np.stack([mono, right], 1), peak=0.6)


sfx(); music()
print('wrote', OUT)
