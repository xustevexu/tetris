# TETRIS

Complete browser Tetris — Guideline rules, SRS rotation, Xbox gamepad **and
touch** controls. Zero dependencies, fully offline. All music and sound effects
were made locally with our own tools (no downloads, no purchases).

## Run it

Double-click **launch.bat** (starts a local server and opens your browser),
or manually:

```
node server.mjs      # then open http://127.0.0.1:8741/
```

A local server is required — ES modules don't load from `file://`.

**Live (install on your phone):** <https://xustevexu.github.io/tetris/>

## Controls

| Action | Keyboard | Xbox controller |
|---|---|---|
| Move | ← → (or A/D) | D-pad / left stick |
| Soft drop | ↓ (or S) | D-pad ↓ / stick ↓ / LT |
| Rotate CW | ↑ / X / W | B (or D-pad ↑) |
| Rotate CCW | Z | Y |
| Hard drop | Space | A (or RB / RT) |
| Hold | C / Shift | X / LB (tap) |
| Pause | P / Esc | Start |
| Restart | R | Back (from pause / game over) |
| Sound on/off | M | — |
| Controller test | T (from menu/pause) | — |

Rumble plays on line clears, hard drops and game over (if your pad supports it).
The game auto-pauses when the window loses focus.

### Touch

On phones/tablets the whole screen is the controller (add `?touch=1` to the URL
to force it on any device). No on-screen buttons except one ☰ menu:

- **drag / swipe left-right** — move
- **swipe up** — rotate
- **swipe down** — hard drop
- **tap the HOLD panel** — swap the held piece
- **tap anywhere** — start / resume / restart
- **☰ top-right** — menu: restart, sound, main menu, controller test

Everything fits on one screen — the board resizes to the free space.

## Features

- Guideline scoring: singles/doubles/triples/tetris, **T-spins** (3-corner rule,
  mini + full), combos, back-to-back (×1.5), perfect-clear bonuses, soft/hard
  drop points
- SRS rotation with the canonical wall-kick tables (tetris.wiki), 7-bag
  randomizer, ghost piece, hold, 5-piece preview
- Lock delay with move-reset cap (15), Guideline gravity curve, levels 1–20
- Line-clear flash, score popups, screen shake on tetris, danger glow near the
  top, high score saved locally
- **Controller test screen** (press T): every pad button, stick, trigger and
  key lights up live — also doubles as a rumble test and calibration screen
- **PWA**: installable, works with the network completely off

## Audio

- `assets/audio/music_korobeiniki.ogg` — original electronic arrangement of
  the public-domain Russian folk melody "Korobeiniki", synthesized note-for-note
  by `tools/music/make_music.py` (Python, no samples, no GPU)
- `assets/audio/sfx_*.ogg` — sound effects generated with the local
  Stable Audio SFX tool (see each file's `.json` note for its prompt). The
  in-game hard-drop sound is the soft synthesized `sfx_drop_soft.ogg`
  (`tools/music/make_soft_drop.py`) — the generator only makes aggressive
  impacts, so the soft tier is synthesized instead
- Missing files fall back to built-in Web Audio synth blips — the game is never
  silent, even before the audio files exist

## Play on your phone (install as an app)

The game is a PWA. Once it's reachable at an `https://` address (e.g. GitHub
Pages), open it in Chrome on Android and choose **Install app / Add to home
screen**. It then launches fullscreen like a native app and keeps working with
**no network at all** — a service worker caches every file on first visit.

## Files

```
index.html            page + overlays (menu / pause / game over / controller test)
css/style.css         dark neon-arcade theme
js/pieces.js          tetromino shapes, SRS states + kick tables, 7-bag
js/board.js           grid, collision, line clears, T-spin detection, gravity
js/input.js           keyboard + Gamepad API + touch (edges, holds, rumble)
js/audio.js           Web Audio engine (files + synth fallback, music loop)
js/render.js          canvas rendering (blocks, ghost, effects, previews)
js/main.js            game loop, state machine, scoring, HUD, test screen
server.mjs            local static server
sw.js                 offline service worker (code: network-first, assets: cache-first)
manifest.webmanifest  PWA manifest (icons, standalone display)
tools/music/          music synthesis + soft-drop SFX scripts
tools/icons/          PWA app-icon generator (Pillow)
```