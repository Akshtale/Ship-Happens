"""Makes every sound that is not a voice, from nothing but arithmetic, so nothing is sampled from anyone: a radio
tick, a hull alarm, impacts, a mechanical latch, soft pings, a resolving chord and a quiet score. Then mixes them with
the narration (with its radio and computer treatments), ducking the score under speech.

    python sound.py <work-dir>      -> mix.wav (48 kHz stereo) and narration.srt
"""
import json
import os
import sys

import numpy as np
import soundfile as sf

RATE = 48000
rng = np.random.default_rng(7)  # the same sounds every time


def t_of(seconds):
    return np.arange(int(seconds * RATE)) / RATE


def env(n, attack, release):
    out = np.ones(n)
    a, r = int(attack * RATE), int(release * RATE)
    if a:
        out[:a] = np.linspace(0, 1, a)
    if r:
        out[-r:] *= np.linspace(1, 0, r) ** 1.6
    return out


def band(signal, low, high):
    """A clean band-pass by zeroing the spectrum outside the band, with soft edges."""
    spectrum = np.fft.rfft(signal)
    freq = np.fft.rfftfreq(len(signal), 1 / RATE)
    gain = np.clip((freq - low * 0.8) / (low * 0.2 + 1), 0, 1) * np.clip((high * 1.2 - freq) / (high * 0.2 + 1), 0, 1)
    return np.fft.irfft(spectrum * gain, len(signal))


def sine(freq, seconds, phase=0.0):
    return np.sin(2 * np.pi * freq * t_of(seconds) + phase)


def noise(seconds):
    return rng.uniform(-1, 1, int(seconds * RATE))


# ---------------- effects ----------------
def comms_tick():
    burst = band(noise(0.16), 900, 3600) * env(int(0.16 * RATE), 0.002, 0.13) * 0.5
    beep = sine(1480, 0.07) * env(int(0.07 * RATE), 0.004, 0.04) * 0.35
    burst[: len(beep)] += beep
    return burst


def alarm(seconds=3.6):
    out = np.zeros(int(seconds * RATE))
    for start in np.arange(0, seconds - 0.45, 0.9):
        tone = (sine(392, 0.42) + 0.5 * sine(587, 0.42)) * env(int(0.42 * RATE), 0.03, 0.25) * 0.16
        i = int(start * RATE)
        out[i:i + len(tone)] += tone
    return out


def impact():
    t = t_of(0.9)
    drop = np.sin(2 * np.pi * (90 * t - 38 * t ** 2)) * np.exp(-t * 5)
    return drop * 0.75 + band(noise(0.9), 60, 900) * np.exp(-t * 14) * 0.4


def latch():
    out = np.zeros(int(0.34 * RATE))
    for at, freq, gain in ((0.0, 2400, 0.5), (0.085, 1500, 0.75)):
        t = t_of(0.12)
        click = band(noise(0.12), 700, 5200) * np.exp(-t * 55) + np.sin(2 * np.pi * freq * t) * np.exp(-t * 60) * 0.5
        i = int(at * RATE)
        out[i:i + len(click)] += click * gain
    t = t_of(0.2)
    out[int(0.1 * RATE):int(0.1 * RATE) + len(t)] += np.sin(2 * np.pi * 120 * t) * np.exp(-t * 22) * 0.6
    return out * 0.8


def ping(freq=1320):
    t = t_of(0.8)
    return (np.sin(2 * np.pi * freq * t) + 0.35 * np.sin(2 * np.pi * freq * 2.01 * t)) * np.exp(-t * 6.5) * 0.22


def sweep(seconds=0.7):
    t = t_of(seconds)
    air = band(noise(seconds), 300, 2600)
    return air * np.sin(np.pi * t / seconds) ** 2 * 0.2


def chord(notes, seconds, gain=0.16, attack=0.25):
    out = sum(sine(f, seconds) + 0.28 * sine(f * 2, seconds, 1.1) + 0.12 * sine(f * 1.005, seconds, 0.4) for f in notes)
    return out / len(notes) * env(int(seconds * RATE), attack, seconds * 0.6) * gain


def resolve():
    out = chord([220.0, 277.18, 329.63, 440.0, 659.25], 3.2, 0.34, 0.05)
    bell = ping(880)
    out[: len(bell)] += bell
    return out


# ---------------- the score: a low pad that changes slowly, with a soft heartbeat while the problem is open ----------------
def score(total, scenes):
    n = int(total * RATE)
    out = np.zeros(n)
    t = np.arange(n) / RATE
    start = {s["id"]: s["start"] for s in scenes}
    lift = start.get("recover", total) + 3.0
    for lo, hi, notes in (
        (start.get("logo", 0), lift, [(55.0, 0.5), (82.41, 0.3), (130.81, 0.2), (164.81, 0.12)]),
        (lift, start.get("agent", total), [(65.41, 0.5), (98.0, 0.3), (164.81, 0.2), (196.0, 0.14), (246.94, 0.08)]),
        (start.get("agent", total), total, [(58.27, 0.5), (87.31, 0.3), (146.83, 0.2), (174.61, 0.13), (220.0, 0.08)]),
    ):
        i, j = int(lo * RATE), min(n, int((hi + 1.2) * RATE))
        if j <= i:
            continue
        part = sum(g * np.sin(2 * np.pi * f * t[i:j]) * (0.8 + 0.2 * np.sin(2 * np.pi * (0.07 + f / 4000) * t[i:j])) for f, g in notes)
        out[i:j] += part * env(j - i, 1.4, 1.4)
    beat = 60 / 84
    for at in np.arange(start.get("app", 0), start.get("end", total), beat):
        tt = t_of(0.28)
        strong = 1.0 if at < lift else 0.45
        thump = np.sin(2 * np.pi * (62 * tt - 40 * tt ** 2)) * np.exp(-tt * 16) * 0.75 * strong
        i = int(at * RATE)
        out[i:i + len(thump)] += thump[: n - i]
    tick = band(noise(0.03), 5000, 9000) * env(int(0.03 * RATE), 0.001, 0.025) * 0.12
    for at in np.arange(start.get("app", 0) + beat / 2, start.get("end", total), beat):
        i = int(at * RATE)
        out[i:i + len(tick)] += tick[: n - i]
    return out * 0.16


# effects placed against scenes: (scene, seconds into it or negative from its end, sound, gain)
CUES = [
    ("cold", 0.0, comms_tick, 1.0), ("cold", 0.5, alarm, 1.0),
    ("fork", 0.0, impact, 0.85), ("fork", 3.4, impact, 0.55), ("fork", 5.2, ping, 0.9),
    ("logo", 0.0, sweep, 1.0), ("logo", 0.45, lambda: chord([110.0, 164.81, 220.0, 329.63], 3.6, 0.3), 1.0),
    ("app", 0.0, sweep, 0.8),
    ("compare", 1.4, ping, 0.55), ("compare", 4.0, lambda: ping(990), 0.55),
    ("segment", 1.6, lambda: ping(1180), 0.6), ("segment", 3.0, latch, 0.35),
    ("propose", 1.5, latch, 0.3),
    ("recover", 1.9, latch, 1.0), ("recover", 3.0, resolve, 1.0),
    ("flagsmith", 0.0, lambda: ping(1320), 0.4),
    ("checkout", 0.0, sweep, 1.0), ("checkout", 0.4, impact, 0.35),
    ("agent", 0.0, lambda: ping(760), 0.4), ("agent", 6.0, lambda: ping(1180), 0.4),
    ("cli", 0.0, latch, 0.3), ("experiment", 0.0, lambda: ping(990), 0.35),
    ("skill", 0.2, latch, 0.28), ("skill", 1.4, latch, 0.28), ("skill", 2.6, latch, 0.28), ("skill", 3.8, latch, 0.45),
    # the finale: a chime for each of the twelve crew, climbing, then the logo lands
    ("end", 0.0, sweep, 1.0),
    *[("end", 0.55 + i * 0.2, (lambda f: lambda: ping(f))(f), 0.5) for i, f in enumerate([523, 587, 659, 698, 784, 880, 988, 1047, 1175, 1319, 1397, 1568])],
    ("end", 1.9, lambda: sweep(1.5), 1.4),
    ("end", 3.4, impact, 1.0), ("end", 3.4, resolve, 1.0),
    ("end", 3.5, lambda: chord([110.0, 220.0, 277.18, 329.63, 554.37, 659.25], 5.4, 0.3, 0.04), 1.0),
    ("end", 4.1, lambda: ping(1760), 0.5), ("end", 4.35, lambda: ping(2093), 0.35),
]


def treat(voice, effect):
    if effect == "radio":  # a narrow radio band, a little drive, and static under the words
        voice = np.tanh(band(voice, 380, 3100) * 3.2) * 0.55
        return voice + band(rng.uniform(-1, 1, len(voice)), 1200, 3400)[: len(voice)] * 0.012
    if effect == "computer":  # a short doubling, like a cabin speaker
        out = voice.copy()
        for delay, gain in ((0.011, 0.32), (0.023, 0.18)):
            d = int(delay * RATE)
            out[d:] += voice[:-d] * gain
        return band(out, 130, 7600)
    return voice


def moving_average(x, width):
    """The mean of a window centred on each sample, from running sums, so long windows cost nothing extra."""
    total = np.concatenate([[0.0], np.cumsum(x)])
    i = np.arange(len(x))
    return (total[np.minimum(i + width // 2, len(x))] - total[np.maximum(i - width // 2, 0)]) / width


def resample(x, source):
    if source == RATE:
        return x
    n = int(len(x) * RATE / source)
    return np.interp(np.arange(n) * source / RATE, np.arange(len(x)), x)


def stamp(s):
    ms = int(round(s * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def captions(lines):
    """Short caption blocks, timed inside each spoken line by the share of its letters."""
    blocks = []
    for line in lines:
        words, chunk, chunks = line["text"].split(), [], []
        for word in words:
            chunk.append(word)
            if len(" ".join(chunk)) > 58 or (word[-1] in ".!?" and len(" ".join(chunk)) > 26):
                chunks.append(" ".join(chunk))
                chunk = []
        if chunk:
            chunks.append(" ".join(chunk))
        letters = sum(len(c) for c in chunks)
        at = line["start"]
        for c in chunks:
            length = line["seconds"] * len(c) / letters
            shown = c.replace("legacy suits", "legacy-suits").replace("A B experiment", "A/B experiment").replace("command line tool", "command-line tool").replace("incident response simulator", "incident-response simulator")
            blocks.append((at, at + length, shown))
            at += length
    return "".join(f"{i}\n{stamp(a)} --> {stamp(b)}\n{text}\n\n" for i, (a, b, text) in enumerate(blocks, 1))


def main(work):
    timeline = json.load(open(os.path.join(work, "timeline.json"), encoding="utf-8"))
    total = timeline["total"]
    n = int(total * RATE) + RATE
    voice, fx = np.zeros(n), np.zeros(n)

    def place(track, sound, at, gain=1.0):
        i = max(0, int(at * RATE))
        part = sound[: n - i] * gain
        track[i:i + len(part)] += part

    for line in timeline["lines"]:
        data, rate = sf.read(os.path.join(work, "voice", line["file"]))
        data = resample(data if data.ndim == 1 else data.mean(axis=1), rate)
        data = treat(data, line["effect"])
        data = data / (np.sqrt(np.mean(data ** 2)) + 1e-9) * 0.115  # the three voices sit at one level
        place(voice, data, line["start"])
    start = {s["id"]: s for s in timeline["scenes"]}
    for scene, at, make, gain in CUES:
        s = start[scene]
        place(fx, make(), s["start"] + (at if at >= 0 else s["length"] + at), gain)

    music = np.zeros(n)
    bed = score(total, timeline["scenes"])
    music[: len(bed)] = bed
    # duck the score (and, more gently, the effects) while anyone is speaking
    speaking = np.clip(moving_average((np.abs(voice) > 0.012).astype(float), int(0.22 * RATE)) * 4, 0, 1)
    speaking = moving_average(speaking, int(0.18 * RATE))
    music *= 1 - 0.62 * speaking
    fx *= 1 - 0.35 * speaking
    # silence the score around the moment of approval, so the latch is heard
    quiet_from, quiet_to = start["recover"]["start"] + 0.9, start["recover"]["start"] + 3.0
    i, j = int(quiet_from * RATE), int(quiet_to * RATE)
    music[i:j] *= np.linspace(1, 0.05, j - i)
    music[j:j + RATE] *= np.linspace(0.05, 1, RATE)

    left = voice + fx + music
    right = voice + np.roll(fx, int(0.006 * RATE)) * 0.96 + np.roll(music, int(0.013 * RATE))
    stereo = np.stack([left, right], axis=1)[: int(total * RATE)]
    stereo = np.tanh(stereo * 1.15) / np.tanh(1.15)  # soft limit
    stereo *= 0.89 / max(0.89, np.max(np.abs(stereo)))
    stereo[-int(0.4 * RATE):] *= np.linspace(1, 0, int(0.4 * RATE))[:, None]
    sf.write(os.path.join(work, "mix.wav"), stereo, RATE, subtype="PCM_24")
    open(os.path.join(work, "narration.srt"), "w", encoding="utf-8").write(captions(timeline["lines"]))
    print(f"mix.wav {len(stereo) / RATE:.2f} s, peak {np.max(np.abs(stereo)):.2f}")


if __name__ == "__main__":
    main(sys.argv[1])
