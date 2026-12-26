// input.js — unified keyboard + Xbox gamepad input.
// Keyboard and gamepad feed the same action signals; edges (one-shot presses)
// are queued per frame, holds are read live. Also exposes raw state for the
// on-screen controller test screen, and handles rumble.

// Standard Gamepad mapping button indices.
export const BTN = {
  A: 0, B: 1, X: 2, Y: 3,
  LB: 4, RB: 5, LT: 6, RT: 7,
  BACK: 8, START: 9, L3: 10, R3: 11,
  DPAD_UP: 12, DPAD_DOWN: 13, DPAD_LEFT: 14, DPAD_RIGHT: 15,
  GUIDE: 16,
};

const MOVE_KEYS_LEFT = new Set(['ArrowLeft', 'KeyA']);
const MOVE_KEYS_RIGHT = new Set(['ArrowRight', 'KeyD']);
const SOFT_KEYS = new Set(['ArrowDown', 'KeyS']);

// Keys we swallow so the page never scrolls / a focused button never re-fires.
const PREVENT = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space',
]);

export class Input {
  constructor() {
    this.heldKeys = new Set();     // keyboard codes currently down
    this.edges = [];               // one-shot actions queued for this frame
    this.padConnected = false;
    this.padId = '';
    this.pressCount = new Array(17).fill(0);  // consecutive-poll debounce counter
    this.armed = new Array(17).fill(true);    // false = must release before firing
    this._rtCount = 0;
    this._rtArmed = true;
    this._padSeen = false;         // re-arm when a pad (dis)appears
    this._rtHeld = false;
    // Virtual (touch) input source — driven by the on-screen button bar.
    this.touchHeld = { left: false, right: false, soft: false };
    this.touchEdges = [];
    // Raw snapshot for the test screen (filled every poll):
    this.raw = {
      padId: '', padConnected: false,
      buttons: new Array(17).fill(0),
      axes: [0, 0, 0, 0],
      keys: new Set(),
    };
    this._bindKeyboard();
    window.addEventListener('gamepadconnected', (e) => {
      this.padId = e.gamepad.id;
      this.padConnected = true;
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.padConnected = false;
      this.padId = '';
      this._padSeen = false;
    });
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (PREVENT.has(e.code)) e.preventDefault();
      if (e.repeat) { this.heldKeys.add(e.code); return; }
      this.heldKeys.add(e.code);
      switch (e.code) {
        case 'KeyX': case 'ArrowUp': case 'KeyW': this.edges.push('rotateCW'); break;
        case 'KeyZ': this.edges.push('rotateCCW'); break;
        case 'Space': this.edges.push('hardDrop'); break;
        case 'KeyC': case 'ShiftLeft': case 'ShiftRight': this.edges.push('hold'); break;
        case 'KeyP': case 'Escape': this.edges.push('pause'); break;
        case 'KeyR': this.edges.push('restart'); break;
        case 'KeyM': this.edges.push('mute'); break;
        case 'Enter': this.edges.push('confirm'); break;
        case 'KeyT': this.edges.push('test'); break;
      }
    });
    window.addEventListener('keyup', (e) => this.heldKeys.delete(e.code));
    // Losing focus must not leave keys "held" forever.
    window.addEventListener('blur', () => this.heldKeys.clear());
  }

  _anyHeld(set) {
    for (const code of set) if (this.heldKeys.has(code)) return true;
    return false;
  }

  _firstPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let standard = null;
    for (const p of pads) {
      if (!p || !p.connected) continue;
      if (p.mapping === 'standard') return p;
      if (!standard) standard = p;
    }
    return standard;
  }

  _btnValue(pad, i) {
    const b = pad.buttons[i];
    if (!b) return 0;
    if (typeof b === 'object') return b.pressed ? Math.max(b.value, 0.5) : 0;
    return b ? 1 : 0; // very old browsers report plain booleans
  }

  _btnPressed(pad, i) { return this._btnValue(pad, i) > 0.5; }

  // Reads gamepad + keyboard and returns this frame's actions:
  // { moveDir, softDrop, rotateCW, rotateCCW, hardDrop, hold,
  //   pause, confirm, back, restart, mute, test }
  poll() {
    let moveDir = 0;
    let softDrop = false;
    const edges = this.edges;
    this.edges = [];

    // ---- keyboard holds ----
    if (this._anyHeld(MOVE_KEYS_LEFT)) moveDir = -1;
    if (this._anyHeld(MOVE_KEYS_RIGHT)) moveDir = moveDir === 0 ? 1 : moveDir;
    if (this._anyHeld(SOFT_KEYS)) softDrop = true;

    // ---- touch holds ----
    if (this.touchHeld.left) moveDir = -1;
    if (this.touchHeld.right) moveDir = moveDir === 0 ? 1 : moveDir;
    if (this.touchHeld.soft) softDrop = true;
    for (const e of this.touchEdges) edges.push(e);
    this.touchEdges.length = 0;

    // ---- gamepad ----
    this.raw.padConnected = false;
    const pad = this._firstPad();
    if (pad) {
      this.raw.padConnected = true;
      this.raw.padId = pad.id;
      this.padConnected = true;
      this.padId = pad.id;

      const ax = (i) => (pad.axes.length > i ? pad.axes[i] : 0);
      for (let i = 0; i < 17; i++) this.raw.buttons[i] = this._btnValue(pad, i);
      for (let i = 0; i < 4; i++) this.raw.axes[i] = ax(i);

      // Holds: left stick / D-pad move, stick-down / D-pad-down / LB / LT soft drop.
      const stickX = ax(0);
      if (stickX < -0.5 || this._btnPressed(pad, BTN.DPAD_LEFT)) moveDir = -1;
      else if (stickX > 0.5 || this._btnPressed(pad, BTN.DPAD_RIGHT)) moveDir = moveDir === 0 ? 1 : moveDir;

      const stickY = ax(1);
      // Soft drop: stick down, D-pad down, or left trigger. (LB is hold-only —
      // one button must never do two jobs.)
      if (stickY > 0.5 || this._btnPressed(pad, BTN.DPAD_DOWN) ||
          this._btnValue(pad, BTN.LT) > 0.4) {
        softDrop = true;
      }

      // Edge detection: a button already held when the pad is first seen must
      // be released once before it can fire (fixes stuck/phantom inputs from
      // sleeping pads); after that, edges fire on the 2nd consecutive pressed
      // poll (~33 ms) so 1-frame glitches never register.
      if (!this._padSeen) {
        this._padSeen = true;
        for (let i = 0; i < 17; i++) {
          this.pressCount[i] = 0;
          this.armed[i] = !this._btnPressed(pad, i);
        }
        const rt0 = this._btnValue(pad, BTN.RT) > 0.5 || ax(3) > 0.5;
        this._rtCount = 0;
        this._rtArmed = !rt0;
        this._rtHeld = rt0;
      }
      const rise = (i) => {
        const now = this._btnPressed(pad, i);
        if (!this.armed[i]) {
          if (!now) this.armed[i] = true;
          return false;
        }
        this.pressCount[i] = now ? this.pressCount[i] + 1 : 0;
        return this.pressCount[i] === 2;
      };
      if (rise(BTN.A) || rise(BTN.RB)) edges.push('hardDrop');
      if (rise(BTN.B) || rise(BTN.DPAD_UP)) edges.push('rotateCW');
      if (rise(BTN.Y)) edges.push('rotateCCW');
      if (rise(BTN.X) || rise(BTN.LB)) edges.push('hold');
      if (rise(BTN.START)) edges.push('pause');
      if (rise(BTN.BACK)) edges.push('back');
      // Right trigger as a hard-drop alias (analog button or mirrored axis 3).
      const rtNow = this._btnValue(pad, BTN.RT) > 0.5 || ax(3) > 0.5;
      if (!this._rtArmed) {
        if (!rtNow) this._rtArmed = true;
      } else {
        this._rtCount = rtNow ? this._rtCount + 1 : 0;
        if (this._rtCount === 2) edges.push('hardDrop');
      }
    } else {
      this._padSeen = false;
      this._rtHeld = false;
      this.raw.buttons.fill(0);
      this.raw.axes = [0, 0, 0, 0];
    }

    this.raw.keys = new Set(this.heldKeys);

    // Any input at all counts as a user gesture for audio unlock.
    const result = {
      moveDir, softDrop,
      rotateCW: false, rotateCCW: false, hardDrop: false, hold: false,
      moveLeft: false, moveRight: false,
      pause: false, confirm: false, back: false, restart: false, mute: false, test: false,
      anyInput: edges.length > 0 || moveDir !== 0 || softDrop || this.heldKeys.size > 0,
    };
    for (const e of edges) if (e in result) result[e] = true;
    return result;
  }

  // Dual-rumble; silently no-ops on browsers/pads without vibration support.
  vibrate(durationMs, strong = 0.5, weak = 0.5) {
    try {
      const pad = this._firstPad();
      const act = pad && pad.vibrationActuator;
      if (!act || !act.playEffect) return;
      act.playEffect('dual-rumble', {
        startDelay: 0,
        duration: durationMs,
        weakMagnitude: weak,
        strongMagnitude: strong,
      });
    } catch (_) { /* Firefox & friends: no vibration — fine. */ }
  }
}