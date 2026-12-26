// board.js — the playfield grid: collision, locking, line detection/clearing, ghost.
import { COLS, ROWS, SHAPES } from './pieces.js';

export function createGrid() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(null));
}

// A cell collides if it is outside the left/right/bottom bounds or overlaps a
// locked cell. Cells above the field (y < 0) are free — pieces spawn and can be
// kicked above the visible area.
export function collides(grid, cells, x, y) {
  for (const [cx, cy] of cells) {
    const gx = x + cx;
    const gy = y + cy;
    if (gx < 0 || gx >= COLS || gy >= ROWS) return true;
    if (gy >= 0 && grid[gy][gx]) return true;
  }
  return false;
}

export function pieceCells(type, rot, x, y) {
  return SHAPES[type][rot].map(([cx, cy]) => [x + cx, y + cy]);
}

// Writes the piece into the grid. Returns true if the piece locked out entirely
// above the visible field (a Guideline game-over condition).
export function lockPiece(grid, cells, color) {
  let anyVisible = false;
  for (const [gx, gy] of cells) {
    if (gy >= 0 && gy < ROWS && gx >= 0 && gx < COLS) {
      grid[gy][gx] = color;
      anyVisible = true;
    }
  }
  return !anyVisible;
}

// Indices of fully occupied rows, top to bottom.
export function findFullRows(grid) {
  const rows = [];
  for (let y = 0; y < ROWS; y++) {
    if (grid[y].every((cell) => cell !== null)) rows.push(y);
  }
  return rows;
}

// Removes the given rows and drops everything above them down. Mutates the grid.
export function removeRows(grid, rows) {
  const rowSet = new Set(rows);
  const kept = grid.filter((_, y) => !rowSet.has(y));
  while (kept.length < ROWS) kept.unshift(new Array(COLS).fill(null));
  for (let y = 0; y < ROWS; y++) grid[y] = kept[y];
}

export function isGridEmpty(grid) {
  return grid.every((row) => row.every((cell) => cell === null));
}

// Lowest y the piece can reach straight down from (x, y) — the ghost position.
export function ghostY(grid, cells, x, y) {
  let gy = y;
  while (!collides(grid, cells, x, gy + 1)) gy++;
  return gy;
}

// T-spin detection (3-corner rule + last-move-was-rotation). The T's center is
// always box cell (1,1) => grid (x+1, y+1). Returns 'none' | 'mini' | 'full'.
export function detectTSpin(grid, piece) {
  if (piece.type !== 'T' || !piece.lastMoveWasRotation) return 'none';
  const cx = piece.x + 1;
  const cy = piece.y + 1;
  const occupied = (x, y) =>
    x < 0 || x >= COLS || y >= ROWS || (y >= 0 && grid[y][x] !== null);
  // Corners: [TL, TR, BL, BR]
  const corners = [
    occupied(cx - 1, cy - 1),
    occupied(cx + 1, cy - 1),
    occupied(cx - 1, cy + 1),
    occupied(cx + 1, cy + 1),
  ];
  if (corners.filter(Boolean).length < 3) return 'none';
  // The two corners the T's point faces ("front" corners) decide full vs mini.
  // rot 0 point up => TL,TR | rot 1 point right => TR,BR | rot 2 down => BL,BR | rot 3 left => TL,BL
  const frontPairs = [[0, 1], [1, 3], [2, 3], [0, 2]];
  const [a, b] = frontPairs[piece.rot];
  return corners[a] && corners[b] ? 'full' : 'mini';
}

// Guideline gravity: seconds per row for a given level (1..20+).
export function gravityInterval(level) {
  const lv = Math.min(level, 20);
  const secs = Math.pow(0.8 - (lv - 1) * 0.007, lv - 1);
  return Math.max(secs, 1 / 60);
}