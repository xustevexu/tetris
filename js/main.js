// main.js — game state machine, loop, scoring, HUD wiring, overlays,
// controller test screen. Entry point: loads modules, starts the RAF loop.
import { COLS, ROWS, SHAPES, COLORS, SPAWN_X, SPAWN_Y, BagRandomizer, getKicks } from './pieces.js';
import {
  createGrid, collides, pieceCells, lockPiece as writePiece,
  findFullRows, removeRows, isGridEmpty, detectTSpin, gravityInterval,
} from './board.js';
import { Input } from './input.js';
import { AudioEngine } from './audio.js';
import { Renderer } from './render.js';

const DAS_DELAY = 0.16;   // s before auto-shift repeats
const ARR = 0.045;        // s between auto-shift repeats
const LOCK_DELAY = 0.5;   // s a grounded piece waits before locking
const MAX_LOCK_RESETS = 15;
const CLEAR_TIME = 0.32;  // s line-clear flash
const QUEUE_SIZE = 5;

const STATE = { MENU: 'menu', PLAYING: 'playing', PAUSED: 'paused', GAMEOVER: 'gameover', TESTING: 'testing' };

// Guideline-ish scoring tables.
const LINE_BASE = [0, 100, 300, 500, 800];          // single..tetris, x level
const TSPIN_BASE = [400, 800, 1200, 1600];          // no-line, single, double, triple
const TSPIN_MINI_BASE = [100, 200, 1200, 1200];     // mini: no-line, single, 2+ treated as double
const PC_BONUS = [0, 800, 1200, 1800, 2000];        // perfect clear, x level
const CLEAR_LABEL = ['', 'SINGLE', 'DOUBLE', 'TRIPLE', 'TETRIS'];
const CLEAR_COLOR = ['', '#9ad1ff', '#9ad1ff', '#ffd166', '#ff5d5d'];

class Game {
  constructor() {
    this.CLEAR_TIME = CLEAR_TIME;
    this.reset();
  }

  reset() {
    this.grid = createGrid();
    this.bag = new BagRandomizer();
    this.queue = [];
    while (this.queue.length < QUEUE_SIZE) this.queue.push(this.bag.next());
    this.current = null;
    this.hold = null;
    this.holdUsed = false;
    this.score = 0;
    this.lines = 0;
    this.level = 1;
    this.combo = -1;
    this.b2bActive = false;
    this.clearing = null;   // row indices being animated
    this.clearTimer = 0;
    this.gravTimer = 0;
    this.softTimer = 0;
    this.lockTimer = 0;
    this.lockResets = 0;
    this.dasDir = 0;
    this.dasTimer = 0;
    this.dasSteps = 0;
    this.gameOverFlag = false;
  }

  wouldCollide(cells, x, y) { return collides(this.grid, cells, x, y); }

  spawnPiece(type) {
    this.current = { type, rot: 0, x: SPAWN_X[type], y: SPAWN_Y, lastMoveWasRotation: false };
    this.gravTimer = 0;
    this.softTimer = 0;
    this.lockTimer = 0;
    this.lockResets = 0;
    if (collides(this.grid, SHAPES[type][0], this.current.x, this.current.y)) {
      return false; // block out
    }
    return true;
  }

  spawnNext() {
    const type = this.queue.shift();
    this.queue.push(this.bag.next());
    this.holdUsed = false;
    if (!this.spawnPiece(type)) this.onGameOver('blockout');
  }

  tryMove(dir, firstStep) {
    const p = this.current;
    if (!p) return false;
    const cells = SHAPES[p.type][p.rot];
    if (!collides(this.grid, cells, p.x + dir, p.y)) {
      p.x += dir;
      p.lastMoveWasRotation = false;
      this._resetLockOnAction();
      if (firstStep) this.hooks.onMove?.();
      return true;
    }
    return false;
  }

  tryRotate(dir) {
    const p = this.current;
    if (!p) return;
    if (p.type === 'O') { this.hooks.onRotate?.(); return; } // O is rotation-invariant
    const to = (p.rot + dir + 4) % 4;
    for (const [dx, dy] of getKicks(p.type, p.rot, dir)) {
      if (!collides(this.grid, SHAPES[p.type][to], p.x + dx, p.y + dy)) {
        p.rot = to;
        p.x += dx;
        p.y += dy;
        p.lastMoveWasRotation = true;
        this._resetLockOnAction();
        this.hooks.onRotate?.();
        return;
      }
    }
    // All five tests failed: rotation does not happen, flag untouched.
  }

  _resetLockOnAction() {
    if (this.lockResets < MAX_LOCK_RESETS) {
      this.lockTimer = 0;
      this.lockResets++;
    }
  }

  _fallOneRow() {
    const p = this.current;
    const cells = SHAPES[p.type][p.rot];
    if (!collides(this.grid, cells, p.x, p.y + 1)) {
      p.y++;
      // Note: gravity/soft drops do NOT clear the T-spin rotation flag — only
      // lateral movement does (Guideline-style "last directional move" rule).
      this.lockTimer = 0;
      return true;
    }
    return false;
  }

  hardDrop() {
    const p = this.current;
    if (!p) return;
    let dist = 0;
    while (!collides(this.grid, SHAPES[p.type][p.rot], p.x, p.y + 1)) { p.y++; dist++; }
    this.score += 2 * dist;
    this.hooks.onHardDrop?.(dist);
    this._lock();
  }

  doHold() {
    const p = this.current;
    if (!p || this.holdUsed) return;
    const prev = this.hold;
    this.hold = p.type;
    this.holdUsed = true;
    this.hooks.onHold?.();
    if (prev) {
      if (!this.spawnPiece(prev)) this.onGameOver('blockout');
    } else {
      const type = this.queue.shift();
      this.queue.push(this.bag.next());
      if (!this.spawnPiece(type)) this.onGameOver('blockout');
    }
  }

  _lock() {
    const p = this.current;
    const cells = pieceCells(p.type, p.rot, p.x, p.y);
    const lockOut = writePiece(this.grid, cells, COLORS[p.type]);
    this.current = null;
    if (lockOut) { this.onGameOver('lockout'); return; }

    const tspin = detectTSpin(this.grid, { ...p, lastMoveWasRotation: p.lastMoveWasRotation });
    const full = findFullRows(this.grid);
    const level = this.level;

    if (full.length > 0) {
      const n = full.length;
      let base, label, color, qualifying;
      if (tspin === 'full') {
        base = TSPIN_BASE[Math.min(n, 3)];
        label = n > 0 ? `T-SPIN ${CLEAR_LABEL[n]}` : 'T-SPIN';
        color = '#c77dff';
        qualifying = true;
      } else if (tspin === 'mini') {
        base = TSPIN_MINI_BASE[Math.min(n, 3)];
        label = n > 0 ? `T-SPIN MINI ${CLEAR_LABEL[n]}` : 'T-SPIN MINI';
        color = '#c77dff';
        qualifying = true;
      } else {
        base = LINE_BASE[n];
        label = CLEAR_LABEL[n];
        color = CLEAR_COLOR[n];
        qualifying = n === 4;
      }
      let mult = 1;
      if (qualifying && this.b2bActive) { mult = 1.5; label += ' B2B'; }
      if (qualifying) this.b2bActive = true; else this.b2bActive = false;

      this.combo++;
      const comboBonus = this.combo > 0 ? 50 * this.combo * level : 0;
      this.score += Math.floor(base * level * mult) + comboBonus;

      this.clearing = full;
      this.clearTimer = 0;
      this.hooks.onClear?.({ n, tspin, label, color, combo: this.combo, mult });
    } else {
      // No lines: T-spin without a clear still scores (Guideline).
      if (tspin === 'full') { this.score += 400 * level; this.hooks.onPopup?.('T-SPIN', '#c77dff'); }
      else if (tspin === 'mini') { this.score += 100 * level; }
      this.combo = -1;
      this.spawnNext();
    }
  }

  finishClear() {
    const rows = this.clearing;
    removeRows(this.grid, rows);
    this.clearing = null;

    this.lines += rows.length;
    const newLevel = Math.min(20, Math.floor(this.lines / 10) + 1);
    if (newLevel > this.level) {
      this.level = newLevel;
      this.hooks.onLevelUp?.(newLevel);
    }
    if (isGridEmpty(this.grid)) {
      const bonus = PC_BONUS[Math.min(rows.length, 4)] * this.level;
      this.score += bonus;
      this.hooks.onPerfectClear?.(bonus);
    }
    this.spawnNext();
  }

  onGameOver(reason) {
    this.gameOverFlag = true;
    this.current = null;
    this.hooks.onGameOver?.(reason);
  }

  update(dt, actions) {
    // Line-clear animation runs on its own clock.
    if (this.clearing) {
      this.clearTimer += dt;
      if (this.clearTimer >= CLEAR_TIME) this.finishClear();
      return;
    }
    const p = this.current;
    if (!p) return;

    // ---- one-shot actions ----
    if (actions.hardDrop) { this.hardDrop(); return; }
    if (actions.rotateCW) this.tryRotate(1);
    if (actions.rotateCCW) this.tryRotate(-1);
    if (actions.hold) this.doHold();
    // touch drag moves: discrete steps, one per cell of finger travel
    if (actions.moveLeft) this.tryMove(-1, true);
    if (actions.moveRight) this.tryMove(1, true);
    if (!this.current) return; // hold/hard-drop may have ended the piece

    // ---- horizontal movement with DAS ----
    const dir = actions.moveDir;
    if (dir !== this.dasDir) {
      this.dasDir = dir;
      this.dasTimer = 0;
      this.dasSteps = 0;
      if (dir !== 0) this.tryMove(dir, true);
    } else if (dir !== 0) {
      this.dasTimer += dt;
      if (this.dasTimer >= DAS_DELAY) {
        const target = 1 + Math.floor((this.dasTimer - DAS_DELAY) / ARR);
        while (this.dasSteps < target) {
          this.dasSteps++;
          if (!this.tryMove(dir, false)) break;
        }
      }
    }
    if (!this.current) return;

    // ---- soft drop ----
    if (actions.softDrop) {
      const interval = Math.max(gravityInterval(this.level) / 20, 0.02);
      this.softTimer += dt;
      while (this.softTimer >= interval) {
        this.softTimer -= interval;
        if (!this._fallOneRow()) break;
        this.score += 1;
      }
    } else {
      this.softTimer = 0;
    }

    // ---- gravity ----
    this.gravTimer += dt;
    const gi = gravityInterval(this.level);
    let guard = 0;
    while (this.gravTimer >= gi && guard++ < ROWS) {
      this.gravTimer -= gi;
      if (!this._fallOneRow()) { this.gravTimer = 0; break; }
    }

    // ---- lock delay ----
    const cells = SHAPES[p.type][p.rot];
    if (collides(this.grid, cells, p.x, p.y + 1)) {
      this.lockTimer += dt;
      if (this.lockTimer >= LOCK_DELAY) this._lock();
    }
  }
}

// ---------------------------------------------------------------- bootstrap

const input = new Input();
const audio = new AudioEngine();

// Show the touch UI on touch devices, or on demand with ?touch=1.
const forceTouch = new URLSearchParams(location.search).has('touch');
const coarsePointer = window.matchMedia ? window.matchMedia('(pointer: coarse)').matches : false;
if (forceTouch || coarsePointer || navigator.maxTouchPoints > 0) {
  document.body.classList.add('touch');
  const startLine = document.querySelector('#overlay-menu .start-line');
  if (startLine) startLine.innerHTML = 'TAP TO START';
}

// ---- touch UI: the whole screen is the controller ----
// Gestures: drag/swipe left-right = move (1 cell per step), swipe up = rotate,
// swipe down = hard drop. Tap the hold panel = swap the held piece. Tap
// elsewhere = confirm (starts / resumes / restarts). The ☰ button opens the
// menu (restart, sound, main menu, controller test) — the only on-screen button.
const TOUCH_STEP_PX = 30;    // horizontal px of finger travel per 1-cell move
const TOUCH_SWIPE_PX = 48;   // vertical px that counts as an up/down swipe
const TOUCH_TAP_PX = 12;     // total travel below this = tap
const TOUCH_TAP_MS = 260;    // press time below this = tap

function bindTouchUI() {
  const menuBtn = document.getElementById('touch-menu');
  const menuOverlay = document.getElementById('touch-menu-overlay');
  const primaryBtn = document.getElementById('tm-primary');
  const muteBtn = document.getElementById('tm-mute');

  const openMenu = () => {
    if (state === STATE.PLAYING) pauseGame();   // opening the menu pauses play
    primaryBtn.textContent =
      state === STATE.MENU ? 'Start game' :
      state === STATE.GAMEOVER ? 'Play again' :
      state === STATE.TESTING ? 'Back to menu' : 'Resume';
    muteBtn.textContent = 'Sound: ' + (audio.muted ? 'off' : 'on');
    menuOverlay.classList.add('open');
  };
  const closeMenu = () => menuOverlay.classList.remove('open');

  menuBtn.addEventListener('click', () => {
    if (menuOverlay.classList.contains('open')) closeMenu();
    else openMenu();
  });
  // tapping the dimmed backdrop dismisses the menu
  menuOverlay.addEventListener('pointerdown', (e) => {
    if (e.target === menuOverlay) closeMenu();
  });

  for (const btn of menuOverlay.querySelectorAll('.tm-btn')) {
    btn.addEventListener('click', () => {
      const act = btn.dataset.act;
      if (act !== 'mute') closeMenu();  // mute stays open so the label flip is visible
      if (act === 'primary') {
        if (state === STATE.MENU || state === STATE.GAMEOVER) startGame();
        else if (state === STATE.TESTING) setState(STATE.MENU);
        else resumeGame();
      } else if (act === 'restart') startGame();
      else if (act === 'mute') {
        const m = audio.toggleMute();
        muteBtn.textContent = 'Sound: ' + (m ? 'off' : 'on');
        const ms = document.getElementById('mute-state');
        if (ms) ms.textContent = m ? 'off' : 'on';
      } else if (act === 'menu') setState(STATE.MENU);
      else if (act === 'test') setState(STATE.TESTING);
    });
  }

  if (!document.body.classList.contains('touch')) return; // gestures are touch-only

  // hold panel = tap target for swapping the held piece
  const holdPanel = document.querySelector('.hold-panel');
  if (holdPanel) {
    holdPanel.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      input.touchEdges.push('hold');
      audio.ensure();
    });
  }

  // gesture layer: window-wide, ignoring buttons / open menu / hold panel
  const g = { id: null, x0: 0, y0: 0, t0: 0, stepX: 0, vert: false, moved: 0 };
  const ignored = (t) => t.closest && t.closest('button, #touch-menu-overlay, .hold-panel');

  window.addEventListener('pointerdown', (e) => {
    if (g.id !== null || ignored(e.target)) return;
    g.id = e.pointerId;
    g.x0 = e.clientX; g.y0 = e.clientY;
    g.t0 = performance.now();
    g.stepX = e.clientX; g.vert = false; g.moved = 0;
    audio.ensure();
  });

  window.addEventListener('pointermove', (e) => {
    if (e.pointerId !== g.id) return;
    const dx = e.clientX - g.x0;
    const dy = e.clientY - g.y0;
    g.moved = Math.max(g.moved, Math.hypot(dx, dy));
    if (g.vert) return;
    // a clear vertical swipe wins the gesture
    if (Math.abs(dy) >= TOUCH_SWIPE_PX && Math.abs(dy) > Math.abs(dx) * 1.2) {
      g.vert = true;
      input.touchEdges.push(dy < 0 ? 'rotateCW' : 'hardDrop');
      return;
    }
    // horizontal drag: one move edge per cell-width of finger travel
    let d = e.clientX - g.stepX;
    while (Math.abs(d) >= TOUCH_STEP_PX) {
      const dir = d > 0 ? 1 : -1;
      input.touchEdges.push(dir > 0 ? 'moveRight' : 'moveLeft');
      g.stepX += dir * TOUCH_STEP_PX;
      d = e.clientX - g.stepX;
    }
  });

  const endGesture = (e) => {
    if (e.pointerId !== g.id) return;
    const dt = performance.now() - g.t0;
    if (!g.vert && g.moved < TOUCH_TAP_PX && dt < TOUCH_TAP_MS) {
      closeMenu();  // a tap outside the menu also dismisses it
      input.touchEdges.push('confirm');
    }
    g.id = null;
  };
  window.addEventListener('pointerup', endGesture);
  window.addEventListener('pointercancel', (e) => {
    if (e.pointerId === g.id) g.id = null;
  });
}
bindTouchUI();

const $ = (id) => document.getElementById(id);
const boardCanvas = $('board');
const game = new Game();
const renderer = new Renderer(boardCanvas, $('hold-canvas'), $('next-canvas'));

let state = STATE.MENU;
let highScore = parseInt(localStorage.getItem('tetris_highscore') || '0', 10);

// ---- hooks: game events -> sound, popups, rumble, HUD ----
game.hooks = {
  onMove: () => audio.play('move', { vol: 0.5 }),
  onRotate: () => audio.play('rotate'),
  onHardDrop: () => {
    // Soft synthesized knock (tools/music/make_soft_drop.py): the file itself
    // peaks at -6.9 dB, so it plays near full volume without ever blasting.
    audio.play('hardDrop', { vol: 0.9 });
    input.vibrate(70, 0.35, 0.25);
  },
  onHold: () => audio.play('hold'),
  onPopup: (text, color) => renderer.popup(text, { color }),
  onClear: ({ n, tspin, label, color, combo }) => {
    if (n === 4) { audio.play('tetris'); renderer.shake(7, 0.3); input.vibrate(260, 0.85, 0.6); }
    else if (tspin !== 'none') { audio.play('tspin'); audio.play('lineClear', { vol: 0.8 }); renderer.shake(3, 0.15); input.vibrate(140, 0.5, 0.4); }
    else {
      audio.play('lineClear', { rate: 1 + Math.min(combo, 8) * 0.06 });
      if (n >= 2) { renderer.shake(2.5, 0.12); input.vibrate(90, 0.35, 0.3); }
    }
    renderer.popup(label, { color, size: n === 4 ? 26 : 20 });
    if (combo > 0) renderer.popup(`COMBO ×${combo}`, { color: '#ffd166', size: 16, y: boardCanvas.height / 2 + 10 });
  },
  onLevelUp: (lv) => { audio.play('levelUp'); renderer.popup(`LEVEL ${lv}`, { color: '#7ae582', size: 22 }); },
  onPerfectClear: (bonus) => {
    audio.play('perfectClear');
    renderer.popup(`PERFECT CLEAR +${bonus}`, { color: '#ffffff', size: 24 });
    input.vibrate(400, 1, 0.7);
  },
  onGameOver: () => {
    audio.stopMusic();
    audio.play('gameOver');
    input.vibrate(500, 1, 0.8);
    if (game.score > highScore) {
      highScore = game.score;
      localStorage.setItem('tetris_highscore', String(highScore));
      $('new-high').classList.add('visible');
    } else {
      $('new-high').classList.remove('visible');
    }
    $('final-score').textContent = game.score.toLocaleString();
    $('final-lines').textContent = game.lines;
    $('final-level').textContent = game.level;
    setState(STATE.GAMEOVER);
  },
};

// ---- overlays / state ----
const overlays = {
  [STATE.MENU]: $('overlay-menu'),
  [STATE.PAUSED]: $('overlay-pause'),
  [STATE.GAMEOVER]: $('overlay-gameover'),
  [STATE.TESTING]: $('overlay-test'),
};

function setState(s) {
  state = s;
  for (const [key, el] of Object.entries(overlays)) el.classList.toggle('visible', key === s);
  $('menu-high').textContent = highScore.toLocaleString();
}

function startGame() {
  game.reset();
  game.spawnNext();
  setState(STATE.PLAYING);
  audio.startMusic();
}

function pauseGame() {
  if (state !== STATE.PLAYING) return;
  setState(STATE.PAUSED);
  audio.suspendForPause();
}

function resumeGame() {
  if (state !== STATE.PAUSED) return;
  setState(STATE.PLAYING);
  audio.resumeFromPause();
}

// ---- meta actions (state-dependent) ----
function handleMeta(a) {
  if (a.mute) {
    const muted = audio.toggleMute();
    $('mute-state').textContent = muted ? 'off' : 'on';
  }
  switch (state) {
    case STATE.MENU:
      // Enter or A begin the game. Pause is NOT a start button — the
      // touch ⏸ must not launch the game from the menu.
      if (a.confirm || a.hardDrop) startGame();
      else if (a.test) setState(STATE.TESTING);
      break;
    case STATE.PLAYING:
      if (a.pause) pauseGame();
      else if (a.restart) startGame();
      break;
    case STATE.PAUSED:
      if (a.pause || a.confirm || a.hardDrop) resumeGame();
      else if (a.restart || a.back) startGame();
      else if (a.test) setState(STATE.TESTING);
      break;
    case STATE.GAMEOVER:
      if (a.confirm || a.hardDrop || a.pause) startGame();
      else if (a.back) setState(STATE.MENU);
      break;
    case STATE.TESTING:
      if (a.pause || a.back || a.confirm || a.test) setState(STATE.MENU);
      else if (a.hardDrop) input.vibrate(300, 0.8, 0.5); // rumble test on A
      break;
  }
}

// ---- HUD ----
const hudCache = {};
function updateHUD() {
  const set = (id, val) => {
    if (hudCache[id] !== val) { hudCache[id] = val; $(id).textContent = val; }
  };
  set('score', game.score.toLocaleString());
  set('highscore', Math.max(highScore, game.score).toLocaleString());
  set('level', String(game.level));
  set('lines', String(game.lines));
  $('b2b-badge').classList.toggle('active', game.b2bActive);
  $('combo-badge').classList.toggle('active', game.combo > 0);
  $('combo-badge').textContent = game.combo > 0 ? `COMBO ×${game.combo}` : 'COMBO';
  const padOn = input.padConnected;
  $('pad-dot').classList.toggle('on', padOn);
  $('pad-label').textContent = padOn ? 'controller ready' : 'no controller';
}

// ---- controller test screen ----
const testChips = [...document.querySelectorAll('#overlay-test .chip[data-btn]')];
const testTrigs = [...document.querySelectorAll('#overlay-test .trig[data-btn]')];
const testKeys = [...document.querySelectorAll('#overlay-test .keycap[data-key]')];

function updateTestScreen() {
  $('pad-info').textContent = input.padConnected
    ? `Connected: ${input.padId}`
    : 'No controller detected — keyboard works here too';
  for (const chip of testChips) {
    const i = parseInt(chip.dataset.btn, 10);
    chip.classList.toggle('on', input.raw.buttons[i] > 0.5);
  }
  for (const trig of testTrigs) {
    const i = parseInt(trig.dataset.btn, 10);
    const v = input.raw.buttons[i];
    trig.querySelector('.trig-fill').style.width = `${Math.round(v * 100)}%`;
    trig.classList.toggle('on', v > 0.5);
  }
  const dot = $('stick-dot');
  dot.style.left = `${50 + input.raw.axes[0] * 45}%`;
  dot.style.top = `${50 + input.raw.axes[1] * 45}%`;
  $('stick-zone').classList.toggle('on', Math.abs(input.raw.axes[0]) > 0.5 || Math.abs(input.raw.axes[1]) > 0.5);
  for (const key of testKeys) {
    key.classList.toggle('on', input.raw.keys.has(key.dataset.key));
  }
}

// ---- main loop ----
let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  const actions = input.poll();
  if (actions.anyInput) audio.ensure();
  // Grace frame: if handleMeta just transitioned us INTO playing (start/resume
  // via A, Enter, Start...), the same frame's gameplay edges must not apply —
  // otherwise starting with the hard-drop button instantly drops piece #1.
  const wasPlaying = state === STATE.PLAYING;
  handleMeta(actions);
  if (state === STATE.PLAYING && wasPlaying) game.update(dt, actions);

  renderer.draw(game, dt);
  updateHUD();
  if (state === STATE.TESTING) updateTestScreen();

  requestAnimationFrame(frame);
}

// Auto-pause when the window loses focus.
window.addEventListener('blur', () => { if (state === STATE.PLAYING) pauseGame(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === STATE.PLAYING) pauseGame();
});

// Unlock audio on the first gesture (browser autoplay policy).
for (const ev of ['keydown', 'pointerdown']) {
  window.addEventListener(ev, () => audio.ensure(), { once: false });
}

$('menu-high').textContent = highScore.toLocaleString();
$('mute-state').textContent = audio.muted ? 'off' : 'on';
audio.loadAll();
setState(STATE.MENU);
requestAnimationFrame(frame);

// Test hooks for automated verification (harmless in normal play).
window.__tetris = {
  game, input, audio, renderer,
  getState: () => state,
  STATE,
  startGame, pauseGame, resumeGame,
};