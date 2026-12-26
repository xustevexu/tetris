#!/usr/bin/env python3
"""
make_icons.py — app icons for the Tetris PWA (2x2 tetromino mark on dark bg).
Outputs icon-192.png, icon-512.png and icon-maskable-512.png (extra padding so
Android's circular/squircle masks never clip the mark).
Usage: python make_icons.py OUTPUT_DIR
"""
import sys
import os
from PIL import Image, ImageDraw

BG = (10, 10, 16, 255)
COLORS = [(0, 217, 229), (157, 78, 221), (245, 197, 24), (239, 138, 23)]  # I T O L


def make(size, maskable):
    img = Image.new('RGBA', (size, size), BG)
    d = ImageDraw.Draw(img)
    # content box: maskable keeps the mark inside the central ~66% safe zone
    pad = size * (0.17 if maskable else 0.08)
    box = size - 2 * pad
    gap = box * 0.04
    cell = (box - gap) / 2
    r = cell * 0.16
    x0, y0 = pad, pad
    for i, (cx, cy) in enumerate([(0, 0), (1, 0), (0, 1), (1, 1)]):
        x = x0 + cx * (cell + gap)
        y = y0 + cy * (cell + gap)
        d.rounded_rectangle([x, y, x + cell, y + cell], radius=r, fill=COLORS[i] + (255,))
        # bevel: light top-left / dark bottom-right strips
        b = cell * 0.14
        light = tuple(min(255, c + 90) for c in COLORS[i]) + (255,)
        dark = tuple(max(0, c - 90) for c in COLORS[i]) + (255,)
        d.rectangle([x, y, x + cell, y + b], fill=light)
        d.rectangle([x, y, x + b, y + cell], fill=light)
        d.rectangle([x, y + cell - b, x + cell, y + cell], fill=dark)
        d.rectangle([x + cell - b, y, x + cell, y + cell], fill=dark)
    return img


out = sys.argv[1] if len(sys.argv) > 1 else '.'
os.makedirs(out, exist_ok=True)
for name, size, maskable in [
    ('icon-192.png', 192, False),
    ('icon-512.png', 512, False),
    ('icon-maskable-512.png', 512, True),
]:
    make(size, maskable).save(os.path.join(out, name))
    print('wrote', name)