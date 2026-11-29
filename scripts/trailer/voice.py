"""Speaks every line of script.json with Kokoro (an Apache-2.0 speech model that runs on this machine) and writes the
timeline: how long each scene is, and when each line starts. Scenes are as long as their narration needs.

    python voice.py <models-dir> <work-dir>
"""
import json
import os
import sys

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

HERE = os.path.dirname(os.path.abspath(__file__))
LEAD, GAP, TAIL = 0.35, 0.45, 0.45  # silence before a scene's first line, between lines, and after the last


def trim(samples, rate):
    """Cut the quiet before and after a spoken line, keeping a few milliseconds."""
    loud = np.where(np.abs(samples) > 0.008)[0]
    if not len(loud):
        return samples
    pad = int(rate * 0.04)
    return samples[max(0, loud[0] - pad): loud[-1] + pad]


def main(models, work):
    os.makedirs(os.path.join(work, "voice"), exist_ok=True)
    script = json.load(open(os.path.join(HERE, "script.json"), encoding="utf-8"))
    engine = Kokoro(os.path.join(models, "kokoro-v1.0.onnx"), os.path.join(models, "voices-v1.0.bin"))
    clock, scenes, lines = 0.0, [], []
    for scene in script["scenes"]:
        at, spoken = LEAD, []
        for index, (speaker, text) in enumerate(scene["lines"]):
            voice = script["voices"][speaker]
            samples, rate = engine.create(text, voice=voice["voice"], speed=voice["speed"], lang=voice["lang"])
            samples = trim(samples, rate)
            name = f"{scene['id']}-{index}.wav"
            sf.write(os.path.join(work, "voice", name), samples, rate)
            seconds = len(samples) / rate
            spoken.append({"file": name, "speaker": speaker, "text": text, "at": at, "seconds": seconds, "effect": voice["effect"]})
            at += seconds + GAP
        length = round(max(scene["min"], at - GAP + TAIL) * 30) / 30  # whole frames
        for line in spoken:
            lines.append({**line, "scene": scene["id"], "start": round(clock + line["at"], 3)})
        scenes.append({"id": scene["id"], "start": round(clock, 3), "length": length})
        clock += length
    json.dump({"total": round(clock, 3), "scenes": scenes, "lines": lines}, open(os.path.join(work, "timeline.json"), "w", encoding="utf-8"), indent=1)
    for scene in scenes:
        print(f"{scene['start']:7.2f}  {scene['length']:5.2f}  {scene['id']}")
    print(f"total {clock:.2f} s ({int(clock // 60)}:{clock % 60:05.2f})")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
