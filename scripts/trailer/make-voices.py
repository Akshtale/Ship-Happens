#!/usr/bin/env python3
"""Generate ONE audio file per dialogue line (docs/trailer/audio/voice/<line-id>.wav, 48 kHz mono).

I could not run this where the trailer was built (the sandbox cannot reach Hugging Face or ElevenLabs), so it is UNTESTED here.
It follows each service's documented API. Run it on your own machine, listen, and re-record any line with --only <id>.

Local, free (Kokoro, Apache-2.0 weights):
    pip install kokoro soundfile      # also needs the espeak-ng system package (apt/brew install espeak-ng)
    python3 scripts/trailer/make-voices.py --engine kokoro

ElevenLabs (use voices your plan lets you publish):
    export ELEVENLABS_API_KEY=...  ELEVEN_VOICE_CONTROL=<voice id>  ELEVEN_VOICE_COMPUTER=<voice id>  ELEVEN_VOICE_ENGINEER=<voice id>
    python3 scripts/trailer/make-voices.py --engine elevenlabs

Direction for the three characters (see beats.js):
    control  MISSION CONTROL - serious, calm, a little concerned, never shouting (the mixer adds the radio filter)
    computer SHIP COMPUTER   - smooth, deadpan, politely catastrophic (the mixer adds a slight synthetic sheen)
    engineer THE ENGINEER    - natural, grounded, dry; explains the real Flagsmith behaviour; NOT a movie-trailer voice
Do not clone a recognisable person's voice without their permission.
"""
import argparse, json, os, subprocess, sys, tempfile, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'docs', 'trailer', 'audio', 'voice')
KOKORO_VOICES = {'control': 'bm_george', 'computer': 'af_nicole', 'engineer': 'am_michael'}   # audition others: am_adam, bm_lewis, af_sky...
KOKORO_SPEED = {'control': 0.95, 'computer': 0.92, 'engineer': 1.0}


def to_48k(src, dst):
    subprocess.check_call(['ffmpeg', '-y', '-v', 'error', '-i', src, '-ac', '1', '-ar', '48000', dst])


def kokoro(lines):
    import numpy as np, soundfile as sf
    from kokoro import KPipeline
    pipes = {}
    for ln in lines:
        v = KOKORO_VOICES[ln['who']]; lang = v[0]  # 'a' American, 'b' British
        pipes.setdefault(lang, KPipeline(lang_code=lang))
        audio = np.concatenate([a for _, _, a in pipes[lang](ln['text'], voice=v, speed=KOKORO_SPEED[ln['who']])])
        with tempfile.NamedTemporaryFile(suffix='.wav') as t:
            sf.write(t.name, audio, 24000); to_48k(t.name, os.path.join(OUT, ln['id'] + '.wav'))
        print('ok', ln['id'])


def elevenlabs(lines):
    key = os.environ['ELEVENLABS_API_KEY']
    ids = {w: os.environ['ELEVEN_VOICE_' + w.upper()] for w in ('control', 'computer', 'engineer')}
    for ln in lines:
        body = json.dumps({'text': ln['text'], 'model_id': 'eleven_multilingual_v2', 'voice_settings': {'stability': 0.55, 'similarity_boost': 0.75, 'style': 0.15}}).encode()
        req = urllib.request.Request(f"https://api.elevenlabs.io/v1/text-to-speech/{ids[ln['who']]}?output_format=mp3_44100_128", body, {'xi-api-key': key, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg'})
        with tempfile.NamedTemporaryFile(suffix='.mp3') as t:
            t.write(urllib.request.urlopen(req).read()); t.flush(); to_48k(t.name, os.path.join(OUT, ln['id'] + '.wav'))
        print('ok', ln['id'])


if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--engine', required=True, choices=['kokoro', 'elevenlabs']); ap.add_argument('--only', nargs='*', help='re-record just these line ids')
    a = ap.parse_args(); os.makedirs(OUT, exist_ok=True)
    lines = json.loads(subprocess.check_output(['node', os.path.join(HERE, 'lines.js')]))['lines']
    if a.only: lines = [l for l in lines if l['id'] in a.only]
    {'kokoro': kokoro, 'elevenlabs': elevenlabs}[a.engine](lines)
    print(f'{len(lines)} line(s) written to {os.path.relpath(OUT)}. Next: node scripts/trailer/mix-audio.js')
