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
 * Draw the placed tiles. Each image already includes its transparent margin, so it
 * is pasted at its cell origin; a tile turned `rot` quarter turns counter-clockwise
 * is rotated about the centre of the (rotated) image rectangle.
 */
export async function drawShip(
  canvas: HTMLCanvasElement,
  data: TilesetData,
  ship: Ship,
  base: string,
  debug = false,
): Promise<void> {
  const { cellPx: cell, marginPx: margin } = data;
  canvas.width = ship.width * cell + 2 * margin;
  canvas.height = ship.height * cell + 2 * margin;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const loaded = await Promise.all(ship.placements.map((p) => loadImage(base, data.tiles[p.tile]!.img)));
  ship.placements.forEach((p, idx) => {
    const t = data.tiles[p.tile]!;
    const img = loaded[idx]!;
    const w = t.cw * cell + 2 * margin;
    const h = t.ch * cell + 2 * margin;
    ctx.save();
    ctx.translate(p.x * cell + w / 2, p.y * cell + h / 2);
    ctx.rotate((-t.rot * Math.PI) / 2);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    ctx.restore();
  });

  if (debug) {
    ctx.strokeStyle = "rgba(255,0,0,.8)";
    ctx.lineWidth = 2;
    for (let y = 0; y <= ship.height; y++) line(ctx, margin, margin + y * cell, margin + ship.width * cell, margin + y * cell);
    for (let x = 0; x <= ship.width; x++) line(ctx, margin + x * cell, margin, margin + x * cell, margin + ship.height * cell);
  }
}

function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}
