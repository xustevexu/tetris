// pieces.js — tetromino definitions, SRS rotation states, wall-kick tables, 7-bag randomizer.
// Kick data: canonical Tetris Guideline SRS from tetris.wiki "Super Rotation System",
// converted from SRS convention (y up) to screen coordinates (y down): screen_dy = -srs_dy.

export const COLS = 10;
export const ROWS = 20;

export const TYPES = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

// Classic hues, slightly softened for a dark background.
export const COLORS = {
  I: '#00d9e5',
  O: '#f5c518',
  T: '#9d4edd',
  S: '#3fb950',
  Z: '#e5484d',
  J: '#3b6ef5',
  L: '#ef8a17',
};

// Rotation states 0..3 (0 = spawn, +1 = clockwise). Cells are [x, y] inside the
// piece bounding box (3x3 for J/L/S/T/Z, 4x4 for I, 2x2 for O). Verified against
// the SRS spawn-orientation diagram: J/L/T spawn flat-side first; I/S/Z spawn in
// their upper horizontal orientation.
export const SHAPES = {
  I: [
    [[0, 1], [1, 1], [2, 1], [3, 1]],
    [[2, 0], [2, 1], [2, 2], [2, 3]],
    [[0, 2], [1, 2], [2, 2], [3, 2]],
    [[1, 0], [1, 1], [1, 2], [1, 3]],
  ],
  O: [
    [[0, 0], [1, 0], [0, 1], [1, 1]],
    [[0, 0], [1, 0], [0, 1], [1, 1]],
    [[0, 0], [1, 0], [0, 1], [1, 1]],
    [[0, 0], [1, 0], [0, 1], [1, 1]],
  ],
  T: [
    [[1, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [1, 1], [2, 1], [1, 2]],
    [[0, 1], [1, 1], [2, 1], [1, 2]],
    [[1, 0], [0, 1], [1, 1], [1, 2]],
  ],
  S: [
    [[1, 0], [2, 0], [0, 1], [1, 1]],
    [[1, 0], [1, 1], [2, 1], [2, 2]],
    [[1, 1], [2, 1], [0, 2], [1, 2]],
    [[0, 0], [0, 1], [1, 1], [1, 2]],
  ],
  Z: [
    [[0, 0], [1, 0], [1, 1], [2, 1]],
    [[2, 0], [1, 1], [2, 1], [1, 2]],
    [[0, 1], [1, 1], [1, 2], [2, 2]],
    [[1, 0], [0, 1], [1, 1], [0, 2]],
  ],
  J: [
    [[0, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [1, 2]],
    [[0, 1], [1, 1], [2, 1], [2, 2]],
    [[1, 0], [1, 1], [0, 2], [1, 2]],
  ],
  L: [
    [[2, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [1, 1], [1, 2], [2, 2]],
    [[0, 1], [1, 1], [2, 1], [0, 2]],
    [[0, 0], [1, 0], [1, 1], [1, 2]],
  ],
};

// Spawn x for each piece (bounding-box left column). 3-wide pieces round to the
// left per Guideline; I and O spawn centrally.
export const SPAWN_X = { I: 3, O: 4, T: 3, S: 3, Z: 3, J: 3, L: 3 };
export const SPAWN_Y = -1; // pieces enter from just above the visible field

// Wall kicks, indexed [fromState][dirIndex] where dirIndex 0 = CW, 1 = CCW.
// Screen coordinates (y down). O never kicks (it does not rotate).
const KICKS_JLSTZ = [
  // from 0
  [
    [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],   // 0->R (CW)
    [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],      // 0->L (CCW)
  ],
  // from R (1)
  [
    [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],     // R->2 (CW)
    [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],     // R->0 (CCW)
  ],
  // from 2
  [
    [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],   // 2->R (CW)
    [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],      // 2->L (CCW)
  ],
  // from L (3)
  [
    [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],  // L->0 (CW)
    [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],  // L->2 (CCW)
  ],
];

const KICKS_I = [
  // from 0
  [
    [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],    // 0->R
    [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],    // 0->L
  ],
  // from R (1)
  [
    [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],    // R->2
    [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],    // R->0
  ],
  // from 2
  [
    [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],    // 2->L
    [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],    // 2->R
  ],
  // from 3 (L)
  [
    [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],    // L->0
    [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],    // L->2
  ],
];

export function getKicks(type, fromState, dir) {
  if (type === 'O') return [[0, 0]];
  const table = type === 'I' ? KICKS_I : KICKS_JLSTZ;
  return table[fromState][dir === 1 ? 0 : 1];
}

// Fisher-Yates 7-bag randomizer: every 7 pieces contain exactly one of each type.
export class BagRandomizer {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.bag = [];
  }
  next() {
    if (this.bag.length === 0) {
      this.bag = TYPES.slice();
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
    }
    return this.bag.pop();
  }
}