#!/usr/bin/env python3
"""
make_music.py — "Korobeiniki" (Tetris Theme A), original electronic arrangement,
synthesized from scratch with numpy. No samples, no MIDI files, no GPU.

Melody: traditional Russian folk song "Korobeiniki" (public domain, 1861).
The 24-bar tune (A section 8 bars, descending B section with the Bb3/G#4
bridge, A repeat) and its E7-Am cadences were cross-checked against several
published public-domain transcriptions. Everything else — arrangement,
synthesis, drums — is original, made 2026-12-25 for Studio Life's Puzzle Studios.

Structure (80 bars @ 130 BPM, ~2:28, loops cleanly):
  bars 0-3    intro   (arp build, snare roll)
  bars 4-27   pass 1  (melody + bass + drums)
  bars 28-51  pass 2  (+ arp, open hats)
  bars 52-75  pass 3  (+ sparkle octave, 16th hats)
  bars 76-79  outro   (Am decay, A4-A4 quote -> loops back to intro)

Usage: python make_music.py OUTPUT.wav [BPM]
"""
import sys
import math
import wave
import numpy as np

SR = 44100
rng = np.random.default_rng(42)

# ---------------------------------------------------------------- note tools
STEP = {'C': 0, 'C#': 1, 'DB': 1, 'D': 2, 'D#': 3, 'EB': 3, 'E': 4, 'F': 5,
        'F#': 6, 'GB': 6, 'G': 7, 'G#': 8, 'AB': 8, 'A': 9, 'A#': 10,
        'BB': 10, 'B': 11}

def freq(name):
    """'E5' -> 659.26, 'Bb3' -> 233.08, 'G#4' -> 415.30, 'R' -> 0 (rest)."""
    if name == 'R':
        return 0.0
    acc = 0
    i = 1
    if len(name) > 2 and name[1] in '#b':
        acc = 1 if name[1] == '#' else -1
        i = 2
    octv = int(name[i:])
    semi = STEP[name[0].upper()] + acc
    return 440.0 * 2.0 ** ((semi - 9) / 12.0 + (octv - 4))

# ------------------------------------------------------------- oscillators
# Band-limited additive waveforms (raw square/saw alias horribly — lessons.md).

def _harmonics(f0, cap=500.0):
    return max(1, min(48, int((SR / 2 - cap) // f0)))

def pulse(f, n, duty=0.35, detune_c=0.0, harm=24):
    f0 = f * 2.0 ** (detune_c / 1200.0)
    if f0 <= 0:
        return np.zeros(n)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for k in range(1, min(harm, _harmonics(f0)) + 1):
        a = (2.0 / (k * math.pi)) * math.sin(math.pi * k * duty)
        if abs(a) < 1e-3:
            continue
        out += a * np.sin(2 * math.pi * k * f0 * t)
    m = np.max(np.abs(out))
    return out / m if m > 1e-9 else out

def tri(f, n, harm=18):
    if f <= 0:
        return np.zeros(n)
    t = np.arange(n) / SR
    out = np.zeros(n)
    sign = 1
    for k in range(1, min(harm, _harmonics(f)) + 1, 2):
        out += (8.0 / (math.pi * math.pi)) * sign / (k * k) * np.sin(2 * math.pi * k * f * t)
        sign = -sign
    m = np.max(np.abs(out))
    return out / m if m > 1e-9 else out

def saw(f, n, harm=18):
    if f <= 0:
        return np.zeros(n)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for k in range(1, min(harm, _harmonics(f)) + 1):
        out += np.sin(2 * math.pi * k * f * t) / k
    m = np.max(np.abs(out))
    return out / m if m > 1e-9 else out

def sine(f, n):
    t = np.arange(n) / SR
    return np.sin(2 * math.pi * f * t)

# --------------------------------------------------------------- envelopes
def env_lead(n_gate, n_total, atk=0.007, rel=0.045, sustain=0.62):
    e = np.zeros(n_total)
    a = max(1, min(int(atk * SR), n_gate))
    r = max(1, min(int(rel * SR), n_total - n_gate))
    e[:a] = np.linspace(0, 1, a)
    e[a:n_gate] = np.linspace(1, sustain, n_gate - a)
    e[n_gate:n_gate + r] = np.linspace(sustain, 0, r)
    return e

def env_pluck(n_total, tau=0.09, atk=0.003):
    e = np.zeros(n_total)
    a = max(1, int(atk * SR))
    e[:a] = np.linspace(0, 1, a)
    e[a:] = np.exp(-np.arange(n_total - a) / SR / tau)
    r = min(int(0.015 * SR), n_total)
    e[-r:] *= np.linspace(1, 0, r)
    return e

# ------------------------------------------------------------------- drums
def kick_sig():
    n = int(0.30 * SR)
    t = np.arange(n) / SR
    f = 46 + (155 - 46) * np.exp(-t / 0.028)
    sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.10)
    cn = int(0.004 * SR)
    click = (rng.random(cn) * 2 - 1) * np.exp(-np.arange(cn) / (0.001 * SR))
    sig[:cn] += click * 0.5
    return sig

def snare_sig():
    n = int(0.16 * SR)
    t = np.arange(n) / SR
    noise = (rng.random(n) * 2 - 1) * np.exp(-t / 0.045)
    body = np.sin(2 * math.pi * 185 * t) * np.exp(-t / 0.03) * 0.7
    return noise * 0.8 + body

def hat_sig(open_=False):
    dur = 0.16 if open_ else 0.04
    n = int(dur * SR)
    t = np.arange(n) / SR
    x = rng.random(n) * 2 - 1
    hp = np.diff(x, prepend=0.0)
    return hp * np.exp(-t / (0.05 if open_ else 0.012))

def crash_sig():
    n = int(1.3 * SR)
    t = np.arange(n) / SR
    x = rng.random(n) * 2 - 1
    hp = np.diff(x, prepend=0.0)
    return hp * np.exp(-t / 0.38)

# ------------------------------------------------------------------ buses
class Bus:
    def __init__(self, total):
        self.L = np.zeros(total)
        self.R = np.zeros(total)

    def add(self, sig, start_s, gain=1.0, pan=0.5):
        i = int(start_s * SR)
        if i < 0 or i >= len(self.L):
            return
        n = min(len(sig), len(self.L) - i)
        th = pan * math.pi / 2
        self.L[i:i + n] += sig[:n] * gain * math.cos(th)
        self.R[i:i + n] += sig[:n] * gain * math.sin(th)

# ------------------------------------------------------------------ song
BPM = float(sys.argv[2]) if len(sys.argv) > 2 else 130.0
BEAT = 60.0 / BPM
BAR = 4 * BEAT
TOTAL_BARS = 80
TOTAL = int(TOTAL_BARS * BAR * SR) + SR  # +1 s tail for decays

music = Bus(TOTAL)
drums = Bus(TOTAL)
kick_times = []

# Melody: 24-bar form. A (bars 1-8), B (9-16), A repeat (17-24).
FORM_MELODY = [
    # --- A section ---
    [('E5', 1), ('B4', .5), ('C5', .5), ('D5', 1), ('C5', .5), ('B4', .5)],
    [('A4', 1), ('A4', .5), ('C5', .5), ('E5', 1), ('D5', .5), ('C5', .5)],
    [('B4', 1), ('B4', .5), ('C5', .5), ('D5', 1), ('E5', 1)],
    [('C5', 1), ('A4', 1), ('A4', 1), ('R', 1)],
    [('R', .5), ('D5', 1), ('F5', .5), ('A5', 1), ('G5', .5), ('F5', .5)],
    [('E5', 1.5), ('C5', .5), ('E5', 1), ('D5', .5), ('C5', .5)],
    [('B4', 1), ('B4', .5), ('C5', .5), ('D5', 1), ('E5', 1)],
    [('C5', 1), ('A4', 1), ('A4', 1), ('R', 1)],
    # --- B section (descending bridge) ---
    [('E4', 2), ('C4', 2)],
    [('F4', 2), ('D4', 2)],
    [('E4', 2), ('C4', 2)],
    [('Bb3', 2), ('Bb3', 2)],
    [('E4', 2), ('C4', 2)],
    [('D4', 2), ('B3', 2)],
    [('E3', 1), ('G3', 1), ('A4', 1), ('A4', 1)],
    [('G#4', 4)],
    # --- A section repeat ---
    [('E5', 1), ('B4', .5), ('C5', .5), ('D5', 1), ('C5', .5), ('B4', .5)],
    [('A4', 1), ('A4', .5), ('C5', .5), ('E5', 1), ('D5', .5), ('C5', .5)],
    [('B4', 1), ('B4', .5), ('C5', .5), ('D5', 1), ('E5', 1)],
    [('C5', 1), ('A4', 1), ('A4', 1), ('R', 1)],
    [('R', .5), ('D5', 1), ('F5', .5), ('A5', 1), ('G5', .5), ('F5', .5)],
    [('E5', 1.5), ('C5', .5), ('E5', 1), ('D5', .5), ('C5', .5)],
    [('B4', 1), ('B4', .5), ('C5', .5), ('D5', 1), ('E5', 1)],
    [('C5', 1), ('A4', 1), ('A4', 1), ('R', 1)],
]

FORM_CHORDS = ['E7', 'Am', 'E7', 'Am', 'Dm', 'Am', 'E7', 'Am',
               'Am', 'E7', 'Am', 'E7', 'Am', 'E7', 'Am', 'E7',
               'E7', 'Am', 'E7', 'Am', 'Dm', 'Am', 'E7', 'Am']

CHORD_TONES = {
    'Am': [220.00, 261.63, 329.63, 440.00],          # A3 C4 E4 A4
    'E7': [164.81, 207.65, 246.94, 293.66],          # E3 G#3 B3 D4
    'Dm': [146.83, 174.61, 220.00, 293.66],          # D3 F3 A3 D4
}
CHORD_ROOT = {'Am': 110.00, 'E7': 82.41, 'Dm': 73.42}  # A2 E2 D2

KICK = kick_sig()
SNARE = snare_sig()
HAT_C = hat_sig(False)
HAT_O = hat_sig(True)
CRASH = crash_sig()

def lead_note(f, beats, soft):
    dur = beats * BEAT
    gate = dur * (0.94 if beats >= 2 else 0.88)
    n_tot = int((gate + 0.05) * SR)
    if soft:
        sig = 0.62 * tri(f, n_tot) + 0.38 * pulse(f, n_tot, 0.35)
    else:
        sig = 0.5 * pulse(f, n_tot, 0.35, +7) + 0.5 * pulse(f, n_tot, 0.35, -7)
    return sig * env_lead(int(gate * SR), n_tot)

def bass_note(f, beats, whole=False):
    dur = beats * BEAT
    n_tot = int((dur + 0.06) * SR)
    sig = 0.75 * saw(f, n_tot) + 0.55 * sine(f, n_tot)
    tau = 0.5 if whole else 0.16
    return sig * env_pluck(n_tot, tau=tau)

def arp_note(f, sparkle=False):
    n_tot = int(0.145 * SR)
    sig = pulse(f, n_tot, 0.18 if sparkle else 0.22)
    return sig * env_pluck(n_tot, tau=0.05 if sparkle else 0.06)

def add_kick(t, gain=0.85):
    drums.add(KICK, t, gain)
    kick_times.append(t)

# ---------------------------------------------------------------- arrange
for b in range(TOTAL_BARS):
    t0 = b * BAR

    # ============ INTRO (bars 0-3) ============
    if b < 4:
        ch = ['Am', 'Am', 'E7', 'E7'][b]
        tones = CHORD_TONES[ch]
        for s in range(16):                       # 16th arp bed
            music.add(arp_note(tones[s % 4]), t0 + s * BAR / 16, 0.10,
                      0.35 if s % 2 else 0.65)
        if b >= 1:                                # hats enter
            for s in range(8):
                drums.add(HAT_C, t0 + s * BAR / 8, 0.07, 0.62)
        if b >= 2:                                # kick enters
            for beat in range(4):
                add_kick(t0 + beat * BEAT, 0.75)
        if b == 3:                                # snare roll into the drop
            for i in range(8):
                drums.add(SNARE, t0 + 2 * BEAT + i * BEAT / 4, 0.12 + 0.035 * i)
        continue

    # ============ OUTRO (bars 76-79) ============
    if b >= 76:
        ob = b - 76
        tones = CHORD_TONES['Am']
        arp_gain = [0.12, 0.10, 0.06, 0.028][ob]
        for s in range(16):
            music.add(arp_note(tones[s % 4]), t0 + s * BAR / 16, arp_gain,
                      0.35 if s % 2 else 0.65)
        if ob == 0:
            drums.add(CRASH, t0, 0.28)
            add_kick(t0, 0.8)
            music.add(bass_note(CHORD_ROOT['Am'], 4, whole=True), t0, 0.30)
        if ob == 1:
            # the iconic ending quote: A4 A4
            music.add(lead_note(freq('A4'), 1, soft=True), t0, 0.32)
            music.add(lead_note(freq('A4'), 1, soft=True), t0 + 2 * BEAT, 0.32)
        continue

    # ============ PASSES (bars 4-75) ============
    fb = (b - 4) % 24                 # form bar 0..23
    ch = FORM_CHORDS[fb]
    mel = FORM_MELODY[fb]
    soft = 8 <= fb < 16               # B section: softer timbre
    pass_no = 1 if b < 28 else (2 if b < 52 else 3)

    # --- melody ---
    m_gain = [0, 0.40, 0.41, 0.43][pass_no]
    if soft:
        m_gain -= 0.09
    pos = 0.0
    for nm, bts in mel:
        f = freq(nm)
        if f > 0:
            music.add(lead_note(f, bts, soft), t0 + pos * BEAT, m_gain, 0.48)
        pos += bts

    # --- bass (8th-note drive; whole note on the G#4 bar) ---
    if fb == 15:
        music.add(bass_note(CHORD_ROOT[ch], 4, whole=True), t0, 0.30)
    else:
        root = CHORD_ROOT[ch]
        for s in range(8):
            music.add(bass_note(root, 0.5), t0 + s * BEAT / 2,
                      0.32 if s % 2 == 0 else 0.25)

    # --- arp layer (grows with the passes) ---
    arp_gain = [0, 0.07, 0.13, 0.14][pass_no]
    tones = CHORD_TONES[ch]
    for s in range(16):
        music.add(arp_note(tones[s % 4]), t0 + s * BAR / 16, arp_gain,
                  0.30 if s % 2 else 0.70)
    if pass_no == 3:                   # sparkle: octave up, very quiet
        for s in range(16):
            music.add(arp_note(tones[s % 4] * 2, sparkle=True),
                      t0 + s * BAR / 16, 0.05, 0.75 if s % 2 else 0.25)

    # --- drums ---
    for beat in range(4):
        add_kick(t0 + beat * BEAT)
    is_fill = fb in (7, 15, 23)
    for beat in (1, 3):
        if is_fill and beat == 3:
            continue                   # fill replaces the beat-4 snare
        drums.add(SNARE, t0 + beat * BEAT, 0.40)
    if is_fill:                        # 16th snare roll over beats 3-4
        for i in range(8):
            drums.add(SNARE, t0 + 2 * BEAT + i * BEAT / 4, 0.16 + 0.03 * i)
    # hats: offbeat 8ths; pass 2+ swaps the last one for an open hat
    for beat in range(4):
        if beat == 3 and pass_no >= 2:
            drums.add(HAT_O, t0 + (beat + 0.5) * BEAT, 0.15, 0.60)
        else:
            drums.add(HAT_C, t0 + (beat + 0.5) * BEAT, 0.13, 0.60)
    if pass_no == 3:                   # 16th hats for the peak
        for s in range(16):
            if s % 2 == 1:
                continue               # offbeat 8ths already placed
            drums.add(HAT_C, t0 + s * BAR / 16, 0.05, 0.55)

    # --- crash on pass starts ---
    if b in (4, 28, 52):
        drums.add(CRASH, t0, 0.22)

# ------------------------------------------------------------------ mix
# Sidechain-style duck of the music bus under every kick.
duck = np.ones(TOTAL)
for tk in kick_times:
    i = int(tk * SR)
    if i >= TOTAL:
        continue
    n = min(int(0.24 * SR), TOTAL - i)
    t = np.arange(n) / SR
    d = 1.0 - 0.30 * np.exp(-t / 0.055)
    duck[i:i + n] = np.minimum(duck[i:i + n], d)

L = music.L * duck + drums.L
R = music.R * duck + drums.R

# Soft clip + normalize
L = np.tanh(1.15 * L)
R = np.tanh(1.15 * R)
peak = max(np.max(np.abs(L)), np.max(np.abs(R)), 1e-9)
L *= 0.89 / peak
R *= 0.89 / peak

# Tiny fades to avoid clicks at the edges
fade = int(0.01 * SR)
L[:fade] *= np.linspace(0, 1, fade)
R[:fade] *= np.linspace(0, 1, fade)
tail = int(0.25 * SR)
L[-tail:] *= np.linspace(1, 0, tail)
R[-tail:] *= np.linspace(1, 0, tail)

# ------------------------------------------------------------------- write
out = sys.argv[1] if len(sys.argv) > 1 else 'korobeiniki.wav'
pcm = (np.clip(np.stack([L, R], axis=1), -1, 1) * 32767).astype('<i2')
with wave.open(out, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())

dur = pcm.shape[0] / SR
print(f'wrote {out}: {dur:.1f}s, {BPM:.0f} BPM, {TOTAL_BARS} bars, peak {peak:.3f}')