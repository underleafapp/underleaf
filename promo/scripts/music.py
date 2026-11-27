"""Synthesize the teaser's soundtrack: an upbeat ~125 BPM house groove, written
from scratch here so it carries no licensing. Every cut in the video gets a
whoosh, and the end card ("dropping in Jan") lands on the downbeat of bar 13.

    python3 scripts/music.py            # writes public/music.wav

Needs numpy and scipy. Timings come from scenes.json and match src/timing.ts.
"""

import json
import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt

ROOT = Path(__file__).resolve().parent.parent
SR = 44100
FPS = 30

# Beats in src/timing.ts: the hook, then each scene with a 12-frame overlap.
config = json.loads((ROOT / "scenes.json").read_text())
OVERLAP = 12
HOOK = 84
cuts = []
at = HOOK - OVERLAP
for name in config["scenes"]:
    cuts.append(at / FPS)
    at += round(config["scenes"][name] * FPS) - OVERLAP
END = at / FPS  # the end card
LENGTH = END + 84 / FPS

# The groove starts on the first cut, and the end card lands on a downbeat:
# a whole number of bars at as close to 125 BPM as that allows.
T0 = cuts[0]
BEAT = (END - T0) / (round((END - T0) / (4 * 60 / 125)) * 4)
BAR = BEAT * 4

rng = np.random.default_rng(7)
mix = np.zeros(int(SR * LENGTH) + SR, dtype=np.float64)


def add(sig, t, gain=1.0):
    i = int(round(t * SR))
    if i < 0:
        sig = sig[-i:]
        i = 0
    n = min(len(sig), len(mix) - i)
    if n > 0:
        mix[i : i + n] += sig[:n] * gain


def env(n, attack=0.002, decay=0.2, curve=1.0):
    t = np.arange(n) / SR
    a = np.clip(t / max(attack, 1e-4), 0, 1)
    return a * np.exp(-t / decay) ** curve


def filt(sig, kind, freq, order=2):
    sos = butter(order, freq, btype=kind, fs=SR, output="sos")
    return sosfilt(sos, sig)


def noise(seconds):
    return rng.standard_normal(int(SR * seconds))


def note_hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


def saw(freq, seconds, detune=(0.0,)):
    t = np.arange(int(SR * seconds)) / SR
    out = np.zeros_like(t)
    for d in detune:
        f = freq * 2 ** (d / 1200)
        phase = (t * f + rng.random()) % 1.0
        out += 2 * phase - 1
    return out / len(detune)


# ---- instruments ----

def kick(gain=1.0):
    n = int(SR * 0.45)
    t = np.arange(n) / SR
    f = 48 + 110 * np.exp(-t / 0.035)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.22)
    click = filt(noise(0.45), "highpass", 2500) * np.exp(-t / 0.004) * 0.25
    return np.tanh((body + click) * 1.6) * gain


def clap(gain=1.0):
    n = int(SR * 0.3)
    t = np.arange(n) / SR
    burst = np.zeros(n)
    for off in (0.0, 0.009, 0.018):
        burst += np.where(t >= off, np.exp(-(t - off) / 0.012), 0)
    tail = np.exp(-t / 0.12) * 0.6
    return filt(noise(0.3), "bandpass", [900, 4200]) * (burst * 0.5 + tail) * gain


def hat(open_=False, gain=1.0):
    secs = 0.22 if open_ else 0.05
    n = int(SR * secs)
    return filt(noise(secs), "highpass", 7000) * env(n, 0.001, 0.07 if open_ else 0.014) * gain


def pluck(midi, seconds, cutoff=3200, gain=1.0):
    sig = saw(note_hz(midi), seconds, (-9, 0, 8))
    n = len(sig)
    sig = filt(sig, "lowpass", cutoff)
    return sig * env(n, 0.003, seconds * 0.45) * gain


def bass(midi, seconds, gain=1.0):
    t = np.arange(int(SR * seconds)) / SR
    f = note_hz(midi)
    sig = 0.7 * np.sin(2 * np.pi * f * t) + 0.3 * filt(saw(f, seconds), "lowpass", 600)
    e = np.clip(t / 0.004, 0, 1) * np.clip((seconds - t) / 0.02, 0, 1)
    return np.tanh(sig * 1.4) * e * gain


def pad(midis, seconds, cutoff=1800, gain=1.0):
    out = sum(saw(note_hz(m), seconds, (-12, -4, 5, 11)) for m in midis) / len(midis)
    out = filt(out, "lowpass", cutoff)
    t = np.arange(len(out)) / SR
    e = np.clip(t / (seconds * 0.6), 0, 1) * np.clip((seconds - t) / 0.08, 0, 1)
    return out * e * gain


def whoosh(seconds=0.42, gain=1.0):
    n = int(SR * seconds)
    t = np.arange(n) / SR
    sig = filt(noise(seconds), "bandpass", [600, 6000])
    swell = (t / seconds) ** 2.4
    return sig * swell * gain


def crash(gain=1.0):
    n = int(SR * 2.4)
    return filt(noise(2.4), "highpass", 4500) * env(n, 0.002, 0.7) * gain


# ---- the song: F – C – Dm – Bb, one chord per bar ----

PROG = [  # (root for bass, chord tones)
    (41, [65, 69, 72, 77]),  # F
    (36, [64, 67, 72, 76]),  # C
    (38, [62, 65, 69, 74]),  # Dm
    (34, [62, 65, 70, 74]),  # Bb
]

# Intro (the hook): the chord stabs through a closed filter, hats and a
# riser, so the drop lands on the first cut. On the same beat grid, counted
# back from it.
add(pad([65, 69, 72], T0 + 0.05, cutoff=1600), 0.0, 0.42)
add(filt(noise(T0), "highpass", 2500) * np.linspace(0, 1, int(SR * T0)) ** 2.5, 0.0, 0.12)
intro_beats = int(T0 / BEAT) + 1
for k in range(1, intro_beats + 1):
    t = T0 - k * BEAT
    if t < -0.01:
        continue
    t = max(t, 0.0)
    add(hat(open_=True), t + BEAT / 2, 0.22)
    add(hat(), t, 0.16)
    for pos in (0.0, 0.75):
        for m in PROG[3][1]:
            add(pluck(m, BEAT * 0.6, 1300), t + pos * BEAT, 0.24)
# Snare pickup in the last beat before the drop
for s in range(4):
    add(clap(), T0 - BEAT + s * BEAT / 4, 0.2 + 0.08 * s)

bars = int(round((END - T0) / BAR))
for b in range(bars):
    start = T0 + b * BAR
    root, chord = PROG[b % 4]
    lift = 1.0 if b >= 2 else 0.8  # a little lift once the groove is going
    for beat in range(4):
        t = start + beat * BEAT
        add(kick(), t, 0.8)
        if beat in (1, 3):
            add(clap(), t, 0.5)
        add(hat(open_=True), t + BEAT / 2, 0.28 * lift)
        for s in range(4):
            if s != 2:
                add(hat(), t + s * BEAT / 4, (0.1 if s % 2 else 0.14) * lift)
        # Offbeat bass, octave jump on the last beat
        add(bass(root + (12 if beat == 3 else 0), BEAT * 0.42), t + BEAT / 2, 0.42)
    # Chord stabs, syncopated: 1, 1.75(&a), 2.5, 3.5, 4.25
    for pos in (0.0, 0.75, 1.5, 2.5, 3.25):
        cutoff = 2400 + 900 * ((b % 4) / 3)
        for m in chord:
            add(pluck(m, BEAT * 0.6, cutoff), start + pos * BEAT, 0.07 * lift)
    # A bright arpeggio on top from bar 3
    if b >= 2:
        arp = [chord[0] + 12, chord[2] + 12, chord[1] + 12, chord[3] + 12]
        for s in range(8):
            add(pluck(arp[s % 4], BEAT * 0.3, 5200), start + s * BEAT / 2 + BEAT / 4, 0.045)
    # Fill into the end card: snare roll over the last bar
    if b == bars - 1:
        for s in range(8):
            add(clap(), start + 2 * BEAT + s * BEAT / 4, 0.18 + 0.05 * s)

# Whooshes into each later cut and the end card
for t in cuts[1:] + [END]:
    add(whoosh(), t - 0.42, 0.22)

# The end card: one big hit and the tonic ringing out
add(kick(), END, 1.0)
add(crash(), END, 0.5)
add(bass(41, 1.4), END, 0.5)
for m in [65, 69, 72, 77, 81]:
    add(pluck(m, LENGTH - END, 3800), END, 0.09)
add(pad([65, 69, 72, 77], LENGTH - END, 2200), END, 0.14)

# ---- master ----
out = mix[: int(SR * LENGTH)]
out = filt(out, "highpass", 28)
out = np.tanh(out * 1.2) / np.tanh(1.2)
fade = int(SR * 0.6)
out[-fade:] *= np.linspace(1, 0, fade) ** 1.5
out *= 0.89 / np.max(np.abs(out))
pcm = (np.stack([out, out], axis=1) * 32767).astype("<i2")

path = ROOT / "public" / "music.wav"
with wave.open(str(path), "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
print(f"{path} · {60 / BEAT:.1f} BPM · cuts {[round(c, 2) for c in cuts]} · end {END:.2f}s")
