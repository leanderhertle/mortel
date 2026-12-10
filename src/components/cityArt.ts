export const TW = 64;
export const TH = 32;


export function hash(s: string | number) {
  let h = 2166136261;
  const str = String(s);
  for (let k = 0; k < str.length; k++) {
    h ^= str.charCodeAt(k);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}
export function rng(seed: number) {
  let a = Math.floor(seed * 4294967296) || 1;
  return () => {
    a ^= a << 13;
    a ^= a >>> 17;
    a ^= a << 5;
    return (a >>> 0) / 4294967296;
  };
}


const NIGHT = [22, 26, 44];
const shadeCache = new Map<string, string>();
export function rgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function mix(hex: string, f: number, dark: number) {
  const key = hex + f + "|" + dark.toFixed(2);
  let v = shadeCache.get(key);
  if (v) return v;
  const [r, g, b] = rgb(hex);
  const m = (x: number, n: number) => Math.round(x * f * (1 - dark * 0.62) + n * dark * 0.38);
  v = `rgb(${m(r, NIGHT[0])},${m(g, NIGHT[1])},${m(b, NIGHT[2])})`;
  if (shadeCache.size > 4000) shadeCache.clear();
  shadeCache.set(key, v);
  return v;
}


export type Ctx = CanvasRenderingContext2D;
export const P = (i: number, j: number, z = 0): [number, number] => [((i - j) * TW) / 2, ((i + j) * TH) / 2 - z];

export function poly(ctx: Ctx, pts: [number, number][], fill: string, stroke?: string) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
}

/** Quader im Raster: i0..i1, j0..j1, ab Höhe z0, h Pixel hoch. */
export function box(ctx: Ctx, i0: number, j0: number, i1: number, j1: number, z0: number, h: number, col: string, dark: number, top?: string) {
  const z1 = z0 + h;
  poly(ctx, [P(i0, j1, z0), P(i1, j1, z0), P(i1, j1, z1), P(i0, j1, z1)], mix(col, 0.93, dark));
  poly(ctx, [P(i1, j0, z0), P(i1, j1, z0), P(i1, j1, z1), P(i1, j0, z1)], mix(col, 0.74, dark));
  poly(ctx, [P(i0, j0, z1), P(i1, j0, z1), P(i1, j1, z1), P(i0, j1, z1)], mix(top ?? col, 1, dark));
}

