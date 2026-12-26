#!/usr/bin/env python3
"""
make_soft_drop.py — soft, rounded "piece lands" thud for Tetris.

The Stable Audio SFX model only produces aggressive impacts (quiet prompts
collapse into saturated noise), so this sound is synthesized directly:
  - low sine body, pitch dropping 150 -> 85 Hz, ~70 ms decay   (the thump)
  - quiet triangle "tock" at ~220 Hz, 30 ms decay              (wooden knock)
  - 4 ms lowpassed noise tick at very low level                (contact feel)
  - 4 ms raised-cosine attack, peak normalized to 0.45         (quiet file,
    so even volume 1.0 in-game stays gentle)

Public-domain-free: original sound design, 2026-12-26, Studio Life's Puzzle Studios.
Usage: python make_soft_drop.py OUTPUT.wav
"""
import sys
import math
import wave
import numpy as np

SR = 44100
rng = np.random.default_rng(7)

DUR = 0.40
n = int(DUR * SR)
t = np.arange(n) / SR

# --- body: sine with fast pitch drop ---
f = 85 + (150 - 85) * np.exp(-t / 0.035)
phase = 2 * np.pi * np.cumsum(f) / SR
body = np.sin(phase) * np.exp(-t / 0.070)

# --- wooden knock: triangle-ish (odd harmonics), quieter, shorter ---
f2 = 180 + (220 - 180) * np.exp(-t / 0.03)
ph2 = 2 * np.pi * np.cumsum(f2) / SR
tock = np.zeros(n)
for k in range(1, 6, 2):
    tock += ((-1) ** ((k - 1) // 2)) / (k * k) * np.sin(k * ph2)
tock = tock / np.max(np.abs(tock)) * np.exp(-t / 0.030)

# --- contact tick: noise, one-pole lowpassed ~1.2 kHz, 4 ms decay ---
noise = rng.random(n) * 2 - 1
lp = np.zeros(n)
a = math.exp(-2 * math.pi * 1200 / SR)
acc = 0.0
for i in range(n):                      # one-pole filter
    acc = a * acc + (1 - a) * noise[i]
    lp[i] = acc
tick = lp * np.exp(-t / 0.004)
tick *= 0.35

# --- mix + attack + normalize ---
sig = body + 0.30 * tock + 0.10 * tick
atk = int(0.004 * SR)
sig[:atk] *= 0.5 - 0.5 * np.cos(np.linspace(0, math.pi, atk))
sig /= np.max(np.abs(sig))
sig *= 0.45                             # quiet file: half-scale peak

# 20 ms fade-out tail so the OGG never clicks
tail = int(0.020 * SR)
sig[-tail:] *= np.linspace(1, 0, tail)

out = sys.argv[1] if len(sys.argv) > 1 else 'sfx_drop_soft.wav'
pcm = np.stack([sig, sig], axis=1)
pcm = (np.clip(pcm, -1, 1) * 32767).astype('<i2')
with wave.open(out, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
print(f'wrote {out}: {DUR:.2f}s, peak {np.max(np.abs(sig)):.2f}')