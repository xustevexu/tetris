#!/usr/bin/env python3
"""Analyze SFX onsets: 10 ms RMS envelope, first bin >= 20% of peak (lessons.md #81).
Prints leading-silence ms per file so we can trim latency before the transient."""
import sys, wave, glob
import numpy as np

for path in sorted(glob.glob(sys.argv[1])):
    with wave.open(path, 'rb') as w:
        n = w.getnframes()
        sr = w.getframerate()
        ch = w.getnchannels()
        data = np.frombuffer(w.readframes(n), dtype='<i2').astype(np.float32) / 32768.0
    if ch == 2:
        data = data.reshape(-1, 2).mean(axis=1)
    peak = np.max(np.abs(data))
    bin_sz = int(sr * 0.010)
    nb = len(data) // bin_sz
    env = np.array([np.sqrt(np.mean(data[i*bin_sz:(i+1)*bin_sz] ** 2)) for i in range(nb)])
    thr = 0.20 * peak
    above = np.where(env >= thr)[0]
    onset_ms = above[0] * 10 if len(above) else -1
    # also: last bin above 5% of peak (end of meaningful audio)
    thr5 = 0.05 * peak
    above5 = np.where(env >= thr5)[0]
    end_ms = (above5[-1] + 1) * 10 if len(above5) else -1
    name = path.split('\\')[-1]
    print(f'{name}: dur={len(data)/sr:.2f}s peak={peak:.3f} onset={onset_ms}ms audio_ends={end_ms}ms '
          f'tail_silence={(len(data)/sr*1000 - end_ms):.0f}ms')