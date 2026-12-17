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

/**
 * Each image already includes its transparent margin, so a tile is pasted at its
 * origin cell and turned `rot` quarter turns counter-clockwise about the centre
 * of the rotated image. Each cell draws its tile clipped to the cell plus one
 * margin (where neighbouring tiles' wall halves meet).
 */
export async function drawShip(
  canvas: HTMLCanvasElement,
  data: TilesetData,
  ship: Pick<Ship, "width" | "height" | "cells">,
  base: string,
  debug = false,
): Promise<void> {
  const { cellPx: cell, marginPx: margin } = data;
  const { width: w, height: h } = ship;
  const needed = new Set<number>();
  for (const k of ship.cells) if (data.chunks[k]![0] >= 0) needed.add(data.tiles[data.chunks[k]![0]]!.img);
  const loaded = new Map<number, HTMLImageElement>();
  await Promise.all([...needed].map(async (n) => loaded.set(n, await loadImage(base, n))));

  if (canvas.width !== w * cell + 2 * margin || canvas.height !== h * cell + 2 * margin) {
    canvas.width = w * cell + 2 * margin;
    canvas.height = h * cell + 2 * margin;
  }
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [tileIndex, ci, cj] = data.chunks[ship.cells[y * w + x]!]!;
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

function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}
