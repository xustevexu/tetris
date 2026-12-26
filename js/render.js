// render.js — all canvas drawing: board, beveled blocks, ghost piece,
// line-clear flash, floating score popups, screen shake, hold/next previews.
import { COLS, ROWS, SHAPES, COLORS } from './pieces.js';

export const CELL = 32;

export class Renderer {
  constructor(boardCanvas, holdCanvas, nextCanvas) {
    this.board = boardCanvas;
    this.bctx = boardCanvas.getContext('2d');
    this.hold = holdCanvas;
    this.hctx = holdCanvas.getContext('2d');
    this.next = nextCanvas;
    this.nctx = nextCanvas.getContext('2d');
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.popups = []; // {text, x, y, vy, life, maxLife, color, size}
  }

  shake(mag, time) {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, time);
  }

  popup(text, { color = '#ffffff', size = 20, x = null, y = null } = {}) {
    this.popups.push({
      text, color, size,
      x: x === null ? (COLS * CELL) / 2 : x,
      y: y === null ? (ROWS * CELL) / 2 - 40 : y,
      vy: -34,
      life: 1.4,
      maxLife: 1.4,
    });
  }

  update(dt) {
    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      if (this.shakeTime <= 0) this.shakeMag = 0;
    }
    for (const p of this.popups) {
      p.life -= dt;
      p.y += p.vy * dt;
      p.vy *= 1 - 1.6 * dt;
    }
    this.popups = this.popups.filter((p) => p.life > 0);
  }

  // One block with a classic bevel: light top/left, dark bottom/right.
  _block(ctx, px, py, size, color, alpha = 1) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(px, py, size, size);
    const b = Math.max(2, Math.round(size * 0.14));
    ctx.fillStyle = 'rgba(255,255,255,0.30)';
    ctx.fillRect(px, py, size, b);
    ctx.fillRect(px, py, b, size);
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.fillRect(px, py + size - b, size, b);
    ctx.fillRect(px + size - b, py, b, size);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, py + 0.5, size - 1, size - 1);
    ctx.globalAlpha = 1;
  }

  draw(game, dt) {
    const ctx = this.bctx;
    const W = COLS * CELL;
    const H = ROWS * CELL;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Screen shake
    if (this.shakeTime > 0) {
      const m = this.shakeMag * Math.min(1, this.shakeTime * 4);
      ctx.translate((Math.random() * 2 - 1) * m, (Math.random() * 2 - 1) * m);
    }

    // Background
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#12121c');
    bg.addColorStop(1, '#0b0b12');
    ctx.fillStyle = bg;
    ctx.fillRect(-8, -8, W + 16, H + 16);

    // Grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < COLS; x++) { ctx.moveTo(x * CELL + 0.5, 0); ctx.lineTo(x * CELL + 0.5, H); }
    for (let y = 1; y < ROWS; y++) { ctx.moveTo(0, y * CELL + 0.5); ctx.lineTo(W, y * CELL + 0.5); }
    ctx.stroke();

    // Danger glow when the stack nears the ceiling
    const danger = this._stackTopRow(game.grid);
    if (danger !== -1 && danger < 5) {
      const pulse = 0.25 + 0.15 * Math.sin(performance.now() / 180);
      const grd = ctx.createLinearGradient(0, 0, 0, CELL * 6);
      grd.addColorStop(0, `rgba(229,72,77,${pulse})`);
      grd.addColorStop(1, 'rgba(229,72,77,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, W, CELL * 6);
    }

    // Locked cells
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const c = game.grid[y][x];
        if (c) this._block(ctx, x * CELL, y * CELL, CELL, c);
      }
    }

    // Line-clear flash
    if (game.clearing) {
      const t = game.clearTimer / game.CLEAR_TIME;
      const alpha = 0.85 * (1 - t) + 0.15 * Math.abs(Math.sin(t * 14));
      ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
      for (const row of game.clearing) {
        ctx.fillRect(0, row * CELL, W, CELL);
      }
    }

    // Ghost + current piece (only while a piece exists and we're not mid-clear)
    if (game.current && !game.clearing) {
      const { type, rot, x, y } = game.current;
      const color = COLORS[type];
      const cells = SHAPES[type][rot];

      // Ghost
      let gy = y;
      while (!game.wouldCollide(cells, x, gy + 1)) gy++;
      if (gy !== y) {
        for (const [cx, cy] of cells) {
          const px = (x + cx) * CELL;
          const py = (gy + cy) * CELL;
          if (gy + cy < 0) continue;
          ctx.globalAlpha = 0.14;
          ctx.fillStyle = color;
          ctx.fillRect(px + 1, py + 1, CELL - 2, CELL - 2);
          ctx.globalAlpha = 0.55;
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.strokeRect(px + 2, py + 2, CELL - 4, CELL - 4);
          ctx.globalAlpha = 1;
        }
      }

      // Active piece
      for (const [cx, cy] of cells) {
        const py = (y + cy) * CELL;
        if (y + cy < 0) continue; // above the field: not drawn
        this._block(ctx, (x + cx) * CELL, py, CELL, color);
      }
    }

    // Popups
    for (const p of this.popups) {
      const a = Math.min(1, p.life / (p.maxLife * 0.4));
      ctx.globalAlpha = a;
      ctx.font = `bold ${p.size}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
      ctx.globalAlpha = 1;
    }

    this.update(dt);
    this._drawHold(game);
    this._drawNext(game);
  }

  _stackTopRow(grid) {
    for (let y = 0; y < ROWS; y++) {
      if (grid[y].some((c) => c !== null)) return y;
    }
    return -1;
  }

  // Center a piece's cells in a given rect using the given cell size.
  _drawPieceIn(ctx, type, cx, cy, cell, alpha = 1) {
    const cells = SHAPES[type][0];
    let minX = 99, maxX = -99, minY = 99, maxY = -99;
    for (const [x, y] of cells) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const w = (maxX - minX + 1) * cell;
    const h = (maxY - minY + 1) * cell;
    const ox = cx - w / 2 - minX * cell;
    const oy = cy - h / 2 - minY * cell;
    for (const [x, y] of cells) {
      this._block(ctx, ox + x * cell, oy + y * cell, cell, COLORS[type], alpha);
    }
  }

  _drawHold(game) {
    const ctx = this.hctx;
    const W = this.hold.width, H = this.hold.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.fillRect(0, 0, W, H);
    if (game.hold) {
      this._drawPieceIn(ctx, game.hold, W / 2, H / 2, 20, game.holdUsed ? 0.35 : 1);
    }
  }

  _drawNext(game) {
    const ctx = this.nctx;
    const W = this.next.width;
    const slotH = this.next.height / 5;
    ctx.clearRect(0, 0, W, this.next.height);
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.fillRect(0, 0, W, this.next.height);
    for (let i = 0; i < Math.min(5, game.queue.length); i++) {
      const type = game.queue[i];
      const alpha = i === 0 ? 1 : 0.75 - i * 0.08;
      this._drawPieceIn(ctx, type, W / 2, slotH * i + slotH / 2, i === 0 ? 19 : 15, alpha);
    }
  }
}