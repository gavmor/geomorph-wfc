import type { Ship } from "./ship";
import type { TilesetData } from "./tileset";

const images = new Map<number, Promise<HTMLImageElement>>();

export function loadImage(base: string, n: number): Promise<HTMLImageElement> {
  let p = images.get(n);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`cannot load tile image ${n}`));
      img.src = `${base}tiles/${n}.webp`;
    });
    images.set(n, p);
  }
  return p;
}

/** What can be drawn: a finished ship, or a solver frame with undecided cells. */
export interface Board {
  width: number;
  height: number;
  /** chunk index per cell; -1 = undecided */
  cells: Int32Array;
  /** options left per undecided cell, for shading */
  remaining?: Uint16Array;
}

/**
 * Each image already includes its transparent margin, so a tile is pasted at its
 * origin cell and turned `rot` quarter turns counter-clockwise about the centre
 * of the rotated image. A decided cell draws its tile clipped to the cell plus
 * one margin (where neighbouring tiles' wall halves meet), so a half-solved board
 * shows exactly what the finished one will.
 */
export async function drawBoard(
  canvas: HTMLCanvasElement,
  data: TilesetData,
  board: Board,
  base: string,
  debug = false,
  isCurrent: () => boolean = () => true,
): Promise<void> {
  const { cellPx: cell, marginPx: margin } = data;
  const { width: w, height: h } = board;
  const needed = new Set<number>();
  for (const k of board.cells) if (k >= 0 && data.chunks[k]![0] >= 0) needed.add(data.tiles[data.chunks[k]![0]]!.img);
  const loaded = new Map<number, HTMLImageElement>();
  await Promise.all([...needed].map(async (n) => loaded.set(n, await loadImage(base, n))));
  if (!isCurrent()) return;

  if (canvas.width !== w * cell + 2 * margin || canvas.height !== h * cell + 2 * margin) {
    canvas.width = w * cell + 2 * margin;
    canvas.height = h * cell + 2 * margin;
  }
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const total = data.chunks.length;
  ctx.font = `${Math.round(cell / 6)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (board.cells[y * w + x]! >= 0 || !board.remaining) continue;
      const left = board.remaining[y * w + x]!;
      const certainty = 1 - Math.log(Math.max(left, 1)) / Math.log(total);
      ctx.fillStyle = `rgba(70,120,220,${0.06 + 0.4 * certainty})`;
      ctx.fillRect(margin + x * cell, margin + y * cell, cell, cell);
      ctx.fillStyle = "rgba(0,0,0,.55)";
      ctx.fillText(String(left), margin + x * cell + cell / 2, margin + y * cell + cell / 2);
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = board.cells[y * w + x]!;
      if (k < 0) continue;
      const [tileIndex, ci, cj] = data.chunks[k]!;
      if (tileIndex < 0) continue;
      const t = data.tiles[tileIndex]!;
      const img = loaded.get(t.img)!;
      const tw = t.cw * cell + 2 * margin;
      const th = t.ch * cell + 2 * margin;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x * cell, y * cell, cell + 2 * margin, cell + 2 * margin);
      ctx.clip();
      ctx.translate((x - ci) * cell + tw / 2, (y - cj) * cell + th / 2);
      ctx.rotate((-t.rot * Math.PI) / 2);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      ctx.restore();
    }
  }

  if (debug) {
    ctx.strokeStyle = "rgba(255,0,0,.8)";
    ctx.lineWidth = 2;
    for (let y = 0; y <= h; y++) line(ctx, margin, margin + y * cell, margin + w * cell, margin + y * cell);
    for (let x = 0; x <= w; x++) line(ctx, margin + x * cell, margin, margin + x * cell, margin + h * cell);
  }
}

export const drawShip = (canvas: HTMLCanvasElement, data: TilesetData, ship: Ship, base: string, debug = false) =>
  drawBoard(canvas, data, ship, base, debug);

function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}
