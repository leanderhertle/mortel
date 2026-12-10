import { box, hash, mix, P, poly, rng, type Ctx } from "./cityArt";

/* Häuser im hellen Illustrationsstil: klare Flächen, Licht von links,
 * weiße Fensterrahmen, Hecken, Würfelbäume, weiche lila Schatten. */

const TRIM = "#f4efe6";
const WALL = ["#ece4d8", "#dcc5b0", "#a97a7c", "#8193ad", "#e2a75e", "#c75a4b", "#b98f7a", "#a9b8ad", "#e9d7bd"];
const ROOF = ["#7c4d5f", "#3f6f6b", "#e2654f", "#5b3a48", "#9a5c4e", "#4d6b78"];
const FLAT = ["#9b8a8f", "#8f8580", "#a39a8c", "#857a86"];
const ACCENT_WALL = ["#9a6b5c", "#c08a5a", "#6f7d8c", "#b85c4c", "#5e5560"];
const HEDGE = "#8fc152";
const HEDGE_TOP = "#b6dc6c";

export interface LotLike {
  i: number;
  j: number;
  seed: number;
  tier: number;
  h: number;
}

const pick = <T,>(a: T[], x: number) => a[Math.floor(x * a.length) % a.length];

/* ---------- Grundformen ---------- */

function faceJ(ctx: Ctx, j: number, ia: number, ib: number, za: number, zb: number, col: string) {
  poly(ctx, [P(ia, j, za), P(ib, j, za), P(ib, j, zb), P(ia, j, zb)], col);
}
function faceI(ctx: Ctx, i: number, ja: number, jb: number, za: number, zb: number, col: string) {
  poly(ctx, [P(i, ja, za), P(i, jb, za), P(i, jb, zb), P(i, ja, zb)], col);
}

/** Zählt Fenster; ein Teil davon leuchtet nachts (= erledigte Sachen). */
class Lights {
  n = 0;
  constructor(
    public p: number,
    public seed: number,
  ) {}
  next() {
    return hash(this.seed * 7919 + this.n++) < this.p;
  }
}

function glass(lit: boolean, dark: number, side: "j" | "i") {
  if (dark > 0.35) return lit ? "#f6cf78" : mix("#3a3440", 1, dark * 0.4);
  return mix(lit ? "#86a2b4" : "#5d4c5e", side === "j" ? 1 : 0.85, dark);
}

function winJ(ctx: Ctx, L: Lights, j: number, ia: number, ib: number, za: number, zb: number, dark: number, mullion = true) {
  const e = 0.003;
  faceJ(ctx, j + e, ia - 0.014, ib + 0.014, za - 1.1, zb + 1.1, mix(TRIM, 0.95, dark));
  faceJ(ctx, j + 2 * e, ia, ib, za, zb, glass(L.next(), dark, "j"));
  if (mullion && ib - ia > 0.07) faceJ(ctx, j + 3 * e, (ia + ib) / 2 - 0.005, (ia + ib) / 2 + 0.005, za, zb, mix(TRIM, 0.95, dark));
}
function winI(ctx: Ctx, L: Lights, i: number, ja: number, jb: number, za: number, zb: number, dark: number, mullion = true) {
  const e = 0.003;
  faceI(ctx, i + e, ja - 0.014, jb + 0.014, za - 1.1, zb + 1.1, mix(TRIM, 0.78, dark));
  faceI(ctx, i + 2 * e, ja, jb, za, zb, glass(L.next(), dark, "i"));
  if (mullion && jb - ja > 0.07) faceI(ctx, i + 3 * e, (ja + jb) / 2 - 0.005, (ja + jb) / 2 + 0.005, za, zb, mix(TRIM, 0.78, dark));
}
function doorJ(ctx: Ctx, j: number, ia: number, ib: number, h: number, col: string, dark: number) {
  faceJ(ctx, j + 0.003, ia - 0.012, ib + 0.012, 0, h + 1.2, mix(TRIM, 0.95, dark));
  faceJ(ctx, j + 0.006, ia, ib, 0, h, mix(col, 1, dark));
}
function garageJ(ctx: Ctx, j: number, ia: number, ib: number, h: number, dark: number, col = "#efe8dc") {
  faceJ(ctx, j + 0.003, ia - 0.012, ib + 0.012, 0, h + 1.2, mix(TRIM, 0.95, dark));
  faceJ(ctx, j + 0.006, ia, ib, 0, h, mix(col, 0.92, dark));
  ctx.strokeStyle = mix("#b7ae9f", 1, dark);
  ctx.lineWidth = 0.5;
  for (let z = 1.6; z < h; z += 1.6) {
    const [a, b] = [P(ia, j + 0.008, z), P(ib, j + 0.008, z)];
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
}
function line(ctx: Ctx, a: [number, number], b: [number, number]) {
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
}
function railJ(ctx: Ctx, j: number, ia: number, ib: number, z: number, dark: number) {
  ctx.strokeStyle = mix(TRIM, 0.95, dark);
  ctx.lineWidth = 0.7;
  line(ctx, P(ia, j, z + 4), P(ib, j, z + 4));
  ctx.lineWidth = 0.4;
  for (let i = ia; i <= ib + 1e-6; i += 0.035) line(ctx, P(i, j, z), P(i, j, z + 4));
}
function railI(ctx: Ctx, i: number, ja: number, jb: number, z: number, dark: number) {
  ctx.strokeStyle = mix(TRIM, 0.8, dark);
  ctx.lineWidth = 0.7;
  line(ctx, P(i, ja, z + 4), P(i, jb, z + 4));
  ctx.lineWidth = 0.4;
  for (let j = ja; j <= jb + 1e-6; j += 0.035) line(ctx, P(i, j, z), P(i, j, z + 4));
}

/** Walmdach */
function hipRoof(ctx: Ctx, i0: number, j0: number, i1: number, j1: number, z: number, r: number, col: string, dark: number, o = 0.03) {
  i0 -= o;
  j0 -= o;
  i1 += o;
  j1 += o;
  const wi = i1 - i0;
  const wj = j1 - j0;
  if (wi >= wj) {
    const jm = (j0 + j1) / 2;
    const a = i0 + wj / 2;
    const b = i1 - wj / 2;
    poly(ctx, [P(i0, j0, z), P(i1, j0, z), P(b, jm, z + r), P(a, jm, z + r)], mix(col, 0.86, dark));
    poly(ctx, [P(i0, j0, z), P(i0, j1, z), P(a, jm, z + r)], mix(col, 0.92, dark));
    poly(ctx, [P(i1, j0, z), P(i1, j1, z), P(b, jm, z + r)], mix(col, 0.7, dark));
    poly(ctx, [P(i0, j1, z), P(i1, j1, z), P(b, jm, z + r), P(a, jm, z + r)], mix(col, 1, dark));
  } else {
    const im = (i0 + i1) / 2;
    const a = j0 + wi / 2;
    const b = j1 - wi / 2;
    poly(ctx, [P(i0, j0, z), P(i0, j1, z), P(im, b, z + r), P(im, a, z + r)], mix(col, 0.92, dark));
    poly(ctx, [P(i0, j0, z), P(i1, j0, z), P(im, a, z + r)], mix(col, 0.86, dark));
    poly(ctx, [P(i0, j1, z), P(i1, j1, z), P(im, b, z + r)], mix(col, 1, dark));
    poly(ctx, [P(i1, j0, z), P(i1, j1, z), P(im, b, z + r), P(im, a, z + r)], mix(col, 0.7, dark));
  }
  ctx.strokeStyle = mix("#ffffff", 0.9, dark);
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  const [p1, p2, p3] = [P(i0, j1, z), P(i1, j1, z), P(i1, j0, z)];
  ctx.moveTo(p1[0], p1[1]);
  ctx.lineTo(p2[0], p2[1]);
  ctx.lineTo(p3[0], p3[1]);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** Satteldach, First entlang j, Giebel vorne (j1) sichtbar */
function gableJ(ctx: Ctx, i0: number, j0: number, i1: number, j1: number, z: number, r: number, col: string, wall: string, dark: number, o = 0.035) {
  const im = (i0 + i1) / 2;
  poly(ctx, [P(i0 - o, j0 - o, z), P(i0 - o, j1 + o, z), P(im, j1 + o, z + r), P(im, j0 - o, z + r)], mix(col, 0.9, dark));
  poly(ctx, [P(i0, j1, z), P(i1, j1, z), P(im, j1, z + r)], mix(wall, 0.93, dark));
  poly(ctx, [P(i1 + o, j0 - o, z), P(i1 + o, j1 + o, z), P(im, j1 + o, z + r), P(im, j0 - o, z + r)], mix(col, 0.72, dark));
  ctx.strokeStyle = mix(TRIM, 0.95, dark);
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  const [a, b, c] = [P(i0 - o, j1 + o, z), P(im, j1 + o, z + r), P(i1 + o, j1 + o, z)];
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.lineTo(c[0], c[1]);
  ctx.stroke();
}

/** Satteldach, First entlang i, Giebel rechts (i1) sichtbar */
function gableI(ctx: Ctx, i0: number, j0: number, i1: number, j1: number, z: number, r: number, col: string, wall: string, dark: number, o = 0.035) {
  const jm = (j0 + j1) / 2;
  poly(ctx, [P(i0 - o, j0 - o, z), P(i1 + o, j0 - o, z), P(i1 + o, jm, z + r), P(i0 - o, jm, z + r)], mix(col, 0.86, dark));
  poly(ctx, [P(i1, j0, z), P(i1, j1, z), P(i1, jm, z + r)], mix(wall, 0.74, dark));
  poly(ctx, [P(i0 - o, j1 + o, z), P(i1 + o, j1 + o, z), P(i1 + o, jm, z + r), P(i0 - o, jm, z + r)], mix(col, 1, dark));
  ctx.strokeStyle = mix(TRIM, 0.8, dark);
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  const [a, b, c] = [P(i1 + o, j0 - o, z), P(i1 + o, jm, z + r), P(i1 + o, j1 + o, z)];
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.lineTo(c[0], c[1]);
  ctx.stroke();
}

/** Flachdach mit Attika */
function flatTop(ctx: Ctx, i0: number, j0: number, i1: number, j1: number, z: number, col: string, dark: number) {
  const e = Math.min(0.03, (i1 - i0) / 8);
  poly(ctx, [P(i0, j0, z), P(i1, j0, z), P(i1, j1, z), P(i0, j1, z)], mix(TRIM, 0.92, dark));
  poly(ctx, [P(i0 + e, j0 + e, z), P(i1 - e, j0 + e, z), P(i1 - e, j1 - e, z), P(i0 + e, j1 - e, z)], mix(col, 0.82, dark));
}

export function shadow(ctx: Ctx, i0: number, j0: number, i1: number, j1: number, h: number) {
  const L = Math.min(0.75, h / 45);
  ctx.fillStyle = "rgba(70,48,100,0.22)";
  ctx.beginPath();
  const pts = [P(i0, j0), P(i1, j0), P(i1, j1 + L), P(i0, j1 + L)];
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
  ctx.closePath();
  ctx.fill();
}

export function cubeTree(ctx: Ctx, i: number, j: number, s: number, dark: number) {
  const [x, y] = P(i, j);
  ctx.fillStyle = "rgba(70,48,100,0.2)";
  ctx.beginPath();
  ctx.ellipse(x - 4 * s, y + 2 * s, 7 * s, 3 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = mix("#6b4a35", 1, dark);
  ctx.lineWidth = 1.3 * s;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - 9 * s);
  ctx.stroke();
  const a = 0.075 * s;
  box(ctx, i - a, j - a, i + a, j + a, 7 * s, 8 * s, "#7fb24e", dark, "#a9d466");
  const b = 0.05 * s;
  box(ctx, i - b, j - b, i + b, j + b, 15 * s, 5 * s, "#86ba52", dark, "#b5dc6c");
}

function hedgeJ(ctx: Ctx, j: number, ia: number, ib: number, dark: number) {
  box(ctx, ia, j - 0.045, ib, j, 0, 3.6, HEDGE, dark, HEDGE_TOP);
}
function hedgeI(ctx: Ctx, i: number, ja: number, jb: number, dark: number) {
  box(ctx, i - 0.045, ja, i, jb, 0, 3.6, HEDGE, dark, HEDGE_TOP);
}
function path(ctx: Ctx, ia: number, ib: number, ja: number, jb: number, dark: number) {
  poly(ctx, [P(ia, ja), P(ib, ja), P(ib, jb), P(ia, jb)], mix("#cfc6b6", 1, dark));
}

function isoText(ctx: Ctx, text: string, i: number, j: number, z: number, face: "j" | "i", size: number, col: string) {
  const [x, y] = P(i, j, z);
  ctx.save();
  ctx.translate(x, y);
  ctx.transform(1, face === "j" ? 0.5 : -0.5, 0, 1, 0, 0);
  ctx.fillStyle = col;
  ctx.font = `bold ${size}px Inter, sans-serif`;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/* ---------- Häuser ---------- */

export interface HouseOpts {
  dark: number;
  accent: string;
  win: boolean;
  done: number;
  area: string | null;
}

/** Zeichnet das Gebäude eines Themas. Gibt die Höhe der Oberkante zurück und setzt l.h (Dachkante). */
export function drawHouse(ctx: Ctx, l: LotLike, o: HouseOpts): number {
  const { dark } = o;
  const r = rng(l.seed);
  const v = r();
  const U = (u: number) => l.i + u;
  const V = (u: number) => l.j + u;
  const wall = pick(WALL, (hash(o.area ?? "x") + r()) % 1);
  const roof = o.win ? o.accent : pick(ROOF, r());
  const est = [1, 4, 10, 16, 40, 70][l.tier];
  const L = new Lights(Math.min(1, o.done / est), l.seed);

  switch (l.tier) {
    case 1: {
      // Bungalow
      const [a0, a1, b0, b1, h] = [U(0.2), U(0.8), V(0.3), V(0.76), 12];
      path(ctx, U(0.44), U(0.56), b1, V(0.97), dark);
      shadow(ctx, a0, b0, a1, b1, h + 8);
      box(ctx, a0, b0, a1, b1, 0, h, wall, dark);
      winJ(ctx, L, b1, a0 + 0.05, a0 + 0.18, 3.5, 9, dark);
      doorJ(ctx, b1, U(0.45), U(0.55), 8.5, "#6b4a52", dark);
      winJ(ctx, L, b1, a1 - 0.18, a1 - 0.05, 3.5, 9, dark);
      winI(ctx, L, a1, b0 + 0.1, b0 + 0.24, 3.5, 9, dark);
      if (v < 0.5) hipRoof(ctx, a0, b0, a1, b1, h, 10, roof, dark);
      else gableI(ctx, a0, b0, a1, b1, h, 11, roof, wall, dark);
      hedgeJ(ctx, V(0.95), U(0.08), U(0.4), dark);
      hedgeJ(ctx, V(0.95), U(0.6), U(0.84), dark);
      cubeTree(ctx, U(0.88), V(0.18), 0.85, dark);
      l.h = h;
      return h + 12;
    }
    case 2: {
      // Familienhaus mit Garage
      const [a0, a1, b0, b1, h] = [U(0.1), U(0.58), V(0.18), V(0.78), 23];
      const [c0, c1, d0, hg] = [U(0.58), U(0.9), V(0.38), 11];
      path(ctx, c0 + 0.03, c1 - 0.03, b1, V(0.98), dark);
      shadow(ctx, a0, b0, c1, b1, h + 10);
      box(ctx, a0, b0, a1, b1, 0, h, wall, dark);
      winJ(ctx, L, b1, a0 + 0.05, a0 + 0.16, 3.5, 9.5, dark);
      doorJ(ctx, b1, a0 + 0.24, a0 + 0.33, 9, pick(["#c0463c", "#6b4a52", "#3f6f6b"], v), dark);
      winJ(ctx, L, b1, a0 + 0.05, a0 + 0.16, 14.5, 20, dark);
      winJ(ctx, L, b1, a0 + 0.24, a0 + 0.38, 14.5, 20, dark);
      winI(ctx, L, a1, b0 + 0.08, b0 + 0.2, 14.5, 20, dark);
      winI(ctx, L, a1, b0 + 0.08, b0 + 0.2, 3.5, 9.5, dark);
      // Vordach
      box(ctx, a0 + 0.2, b1, a0 + 0.37, b1 + 0.07, 10, 1.4, TRIM, dark);
      if (v < 0.55) gableJ(ctx, a0, b0, a1, b1, h, 15, roof, wall, dark);
      else hipRoof(ctx, a0, b0, a1, b1, h, 12, roof, dark);
      box(ctx, a0 + 0.08, b0 + 0.08, a0 + 0.15, b0 + 0.15, h + 4, 11, "#c9bfb2", dark);
      // Garage
      box(ctx, c0, d0, c1, b1, 0, hg, pick(WALL, r()), dark);
      garageJ(ctx, b1, c0 + 0.04, c1 - 0.04, 8, dark);
      hipRoof(ctx, c0, d0, c1, b1, hg, 6, roof, dark);
      hedgeI(ctx, U(0.97), V(0.1), V(0.6), dark);
      hedgeJ(ctx, V(0.96), U(0.06), U(0.5), dark);
      cubeTree(ctx, U(0.08), V(0.92), 0.9, dark);
      l.h = h;
      return h + 16;
    }
    case 3: {
      // Moderne Villa, gestapelte Quader
      const alt = pick(ACCENT_WALL, r());
      const flat = pick(FLAT, r());
      const [a0, a1, b0, b1, h1, h2] = [U(0.08), U(0.92), V(0.14), V(0.84), 14, 13];
      const [u0, u1, w0, w1] = [U(0.12), U(0.6), V(0.18), V(0.64)];
      path(ctx, U(0.66), U(0.88), b1, V(0.98), dark);
      shadow(ctx, a0, b0, a1, b1, h1 + h2 + 4);
      box(ctx, a0, b0, a1, b1, 0, h1, v < 0.5 ? wall : TRIM, dark);
      flatTop(ctx, a0, b0, a1, b1, h1, flat, dark);
      winJ(ctx, L, b1, a0 + 0.05, a0 + 0.22, 3, 11, dark);
      winJ(ctx, L, b1, a0 + 0.27, a0 + 0.44, 3, 11, dark);
      doorJ(ctx, b1, a0 + 0.5, a0 + 0.58, 10, "#5b3a48", dark);
      garageJ(ctx, b1, a1 - 0.25, a1 - 0.04, 9, dark, "#5d4c5e");
      winI(ctx, L, a1, b0 + 0.08, b0 + 0.3, 3, 11, dark);
      winI(ctx, L, a1, b0 + 0.38, b0 + 0.6, 3, 11, dark);
      box(ctx, u0, w0, u1, w1, h1, h2, alt, dark);
      flatTop(ctx, u0 - 0.02, w0 - 0.02, u1 + 0.02, w1 + 0.02, h1 + h2, flat, dark);
      winJ(ctx, L, w1, u0 + 0.04, u0 + 0.2, h1 + 3, h1 + 10, dark);
      winJ(ctx, L, w1, u0 + 0.25, u1 - 0.04, h1 + 3, h1 + 10, dark);
      winI(ctx, L, u1, w0 + 0.06, w1 - 0.06, h1 + 3, h1 + 10, dark);
      railJ(ctx, b1, u1 + 0.02, a1, h1, dark);
      railI(ctx, a1, w0, b1, h1, dark);
      // Pergola
      ctx.strokeStyle = mix("#a7714f", 1, dark);
      ctx.lineWidth = 1;
      for (let k = 0; k < 5; k++) line(ctx, P(u1 + 0.03 + k * 0.05, w0 + 0.05, h1 + 9), P(u1 + 0.03 + k * 0.05, w1, h1 + 9));
      hedgeJ(ctx, V(0.97), U(0.04), U(0.6), dark);
      cubeTree(ctx, U(0.95), V(0.1), 0.9, dark);
      l.h = h1 + h2;
      return h1 + h2 + 4;
    }
    case 4: {
      // Mehrfamilienhaus / Bürohaus mit Balkonen
      const h = l.h;
      const col = pick(["#ece4d8", "#d8bba6", "#a97a7c", "#8fa1b8", "#e5c9a0"], (hash(o.area ?? "y") + v) % 1);
      const [a0, a1, b0, b1] = [U(0.1), U(0.9), V(0.12), V(0.86)];
      shadow(ctx, a0, b0, a1, b1, h);
      box(ctx, a0, b0, a1, b1, 0, h, col, dark);
      const floors = Math.max(3, Math.floor((h - 4) / 11));
      const fh = (h - 4) / floors;
      for (let f = 0; f < floors; f++) {
        const za = 2 + f * fh + fh * 0.25;
        const zb = za + fh * 0.55;
        for (let c = 0; c < 3; c++) {
          const ia = a0 + 0.06 + c * 0.25;
          if (f === 0 && c === 1) doorJ(ctx, b1, ia + 0.02, ia + 0.13, fh * 0.75, "#5b3a48", dark);
          else winJ(ctx, L, b1, ia, ia + 0.15, za, zb, dark);
          winI(ctx, L, a1, b0 + 0.06 + c * 0.24, b0 + 0.2 + c * 0.24, za, zb, dark);
        }
        if (f > 0 && v > 0.3) {
          const ia = a0 + 0.04;
          box(ctx, ia, b1, ia + 0.2, b1 + 0.06, 2 + f * fh, 1.2, TRIM, dark);
          railJ(ctx, b1 + 0.06, ia, ia + 0.2, 2 + f * fh + 1.2, dark);
        }
      }
      box(ctx, a0 + 0.3, b1, a0 + 0.5, b1 + 0.08, fh * 0.8, 1.4, TRIM, dark);
      flatTop(ctx, a0, b0, a1, b1, h, pick(FLAT, r()), dark);
      box(ctx, a0 + 0.1, b0 + 0.1, a0 + 0.3, b0 + 0.3, h, 6, "#c9bfb2", dark);
      cubeTree(ctx, U(0.05), V(0.95), 0.9, dark);
      cubeTree(ctx, U(0.95), V(0.08), 0.8, dark);
      return h + 8;
    }
    case 5: {
      // Hochhaus mit Glasfassade
      const h = l.h;
      const [a0, a1, b0, b1, hp] = [U(0.06), U(0.94), V(0.06), V(0.94), 12];
      const [t0, t1, s0, s1] = [U(0.18), U(0.82), V(0.18), V(0.82)];
      shadow(ctx, a0, b0, a1, b1, h);
      box(ctx, a0, b0, a1, b1, 0, hp, "#d9d1c4", dark);
      flatTop(ctx, a0, b0, a1, b1, hp, "#a39a8c", dark);
      faceJ(ctx, b1 + 0.004, a0 + 0.1, a1 - 0.1, 1.5, hp - 2, glass(dark > 0.35, dark, "j"));
      box(ctx, t0, s0, t1, s1, hp, h - hp, "#7d93a8", dark);
      const floors = Math.floor((h - hp) / 7);
      const fh = (h - hp) / floors;
      for (let f = 0; f < floors; f++) {
        const za = hp + f * fh + 1;
        const zb = za + fh - 2;
        for (let c = 0; c < 4; c++) {
          const u = 0.02 + c * 0.155;
          faceJ(ctx, s1 + 0.003, t0 + u, t0 + u + 0.13, za, zb, glass(L.next(), dark, "j"));
          faceI(ctx, t1 + 0.003, s0 + u, s0 + u + 0.13, za, zb, glass(L.next(), dark, "i"));
        }
      }
      flatTop(ctx, t0, s0, t1, s1, h, "#6d7480", dark);
      box(ctx, t0 + 0.15, s0 + 0.15, t1 - 0.15, s1 - 0.15, h, 7, "#c9c3ba", dark);
      hedgeJ(ctx, V(0.99), U(0.06), U(0.4), dark);
      return h + 7;
    }
  }
  // Stufe 0: Baugrube
  const [a0, a1, b0, b1] = [U(0.14), U(0.86), V(0.14), V(0.86)];
  poly(ctx, [P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)], mix("#b99c77", 1, dark));
  box(ctx, a0 + 0.08, b0 + 0.08, a1 - 0.2, b1 - 0.08, 0, 2.5, "#bdb6aa", dark);
  for (let k = 0; k < 3; k++) box(ctx, a1 - 0.16, b0 + 0.1 + k * 0.18, a1 - 0.04, b0 + 0.22 + k * 0.18, 0, 3 + r() * 3, "#c79a5c", dark);
  // Bauzaun
  ctx.strokeStyle = mix("#e2654f", 1, dark * 0.5);
  ctx.lineWidth = 0.8;
  line(ctx, P(a0, b1, 3), P(a1, b1, 3));
  line(ctx, P(a1, b0, 3), P(a1, b1, 3));
  l.h = 3;
  return 8;
}

/* ---------- Sondergebäude ---------- */

export type SpecialKind = "feuerwache" | "polizei" | "post" | "kraftwerk" | "platz";

function puff(ctx: Ctx, x: number, y: number, t: number, col: string, n = 5, size = 1) {
  for (let k = 0; k < n; k++) {
    const ph = (t * 0.45 + k / n) % 1;
    ctx.globalAlpha = (1 - ph) * 0.55;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x + Math.sin(ph * 3 + k) * 5 * size + ph * 8 * size, y - ph * 46 * size, (3 + ph * 7) * size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export function drawSpecialArt(
  ctx: Ctx,
  kind: SpecialKind,
  l: LotLike,
  o: { dark: number; t: number; floors: number; chimneys: number; letters: number; plain?: boolean },
): number {
  const { dark, t } = o;
  const U = (u: number) => l.i + u;
  const V = (u: number) => l.j + u;
  const L = new Lights(0.8, l.seed);
  switch (kind) {
    case "feuerwache": {
      const brick = "#bf4b3f";
      const [a0, a1, b0, b1, h] = [U(0.08), U(0.92), V(0.24), V(0.86), 17];
      poly(ctx, [P(a0 + 0.25, b1), P(a1, b1), P(a1, V(0.99)), P(a0 + 0.25, V(0.99))], mix("#cfc6b6", 1, dark));
      shadow(ctx, a0, b0, a1, b1, 34);
      // Turm hinten links
      box(ctx, a0, V(0.06), a0 + 0.22, V(0.28), 0, 34, brick, dark);
      winJ(ctx, L, V(0.28), a0 + 0.06, a0 + 0.16, 24, 29, dark);
      hipRoof(ctx, a0, V(0.06), a0 + 0.22, V(0.28), 34, 8, "#5b3a48", dark);
      box(ctx, a0, b0, a1, b1, 0, h, brick, dark);
      for (let k = 0; k < 3; k++) {
        const ia = a0 + 0.27 + k * 0.19;
        faceJ(ctx, b1 + 0.003, ia - 0.014, ia + 0.15, 0, 11.5, mix(TRIM, 0.95, dark));
        faceJ(ctx, b1 + 0.006, ia, ia + 0.136, 0, 10.5, mix("#e8463a", 1, dark * 0.8));
        ctx.strokeStyle = mix("#ffffff", 0.9, dark);
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 0.4;
        for (let z = 2; z < 10.5; z += 2) line(ctx, P(ia, b1 + 0.008, z), P(ia + 0.136, b1 + 0.008, z));
        ctx.globalAlpha = 1;
      }
      winJ(ctx, L, b1, a0 + 0.04, a0 + 0.18, 4, 10, dark);
      winI(ctx, L, a1, b0 + 0.1, b0 + 0.25, 4, 10, dark);
      winI(ctx, L, a1, b0 + 0.35, b0 + 0.5, 4, 10, dark);
      faceJ(ctx, b1 + 0.006, a0 + 0.27, a1 - 0.06, 12.5, 16, mix(TRIM, 0.95, dark));
      isoText(ctx, "112", a0 + 0.5, b1 + 0.01, 13.2, "j", 4, mix(brick, 1, dark * 0.5));
      hipRoof(ctx, a0, b0, a1, b1, h, 7, "#5b3a48", dark);
      return 44;
    }
    case "polizei": {
      const h = 12 + o.floors * 10;
      const [a0, a1, b0, b1] = [U(0.1), U(0.9), V(0.12), V(0.86)];
      shadow(ctx, a0, b0, a1, b1, h);
      box(ctx, a0, b0, a1, b1, 0, h, "#7088a8", dark);
      const floors = Math.floor((h - 4) / 10);
      for (let f = 0; f < floors; f++) {
        const za = 3 + f * 10 + 2;
        for (let c = 0; c < 3; c++) {
          if (f === 0 && c === 1) continue;
          winJ(ctx, L, b1, a0 + 0.06 + c * 0.25, a0 + 0.2 + c * 0.25, za, za + 5.5, dark);
          winI(ctx, L, a1, b0 + 0.06 + c * 0.24, b0 + 0.2 + c * 0.24, za, za + 5.5, dark);
        }
      }
      doorJ(ctx, b1, a0 + 0.33, a0 + 0.46, 8, "#2f3e58", dark);
      box(ctx, a0 + 0.28, b1, a0 + 0.52, b1 + 0.08, 9, 1.4, TRIM, dark);
      faceJ(ctx, b1 + 0.006, a0 + 0.08, a1 - 0.08, h - 6.5, h - 1.5, mix("#2f4466", 1, dark * 0.6));
      isoText(ctx, "POLIZEI", a0 + 0.25, b1 + 0.01, h - 2.6, "j", 3.6, "#f4efe6");
      flatTop(ctx, a0, b0, a1, b1, h, "#5d6f8a", dark);
      const [x, y] = P(l.i + 0.5, l.j + 0.5, h);
      const on = Math.sin(t * 6) > 0;
      ctx.fillStyle = on ? "#5aa0ff" : "#33507f";
      ctx.fillRect(x - 2, y - 4, 4, 4);
      cubeTree(ctx, U(0.05), V(0.96), 0.85, dark);
      return h + 6;
    }
    case "post": {
      const [a0, a1, b0, b1, h] = [U(0.12), U(0.88), V(0.2), V(0.8), 16];
      shadow(ctx, a0, b0, a1, b1, h + 10);
      box(ctx, a0, b0, a1, b1, 0, h, "#e8b54f", dark);
      doorJ(ctx, b1, a0 + 0.3, a0 + 0.42, 9, "#5b3a48", dark);
      winJ(ctx, L, b1, a0 + 0.06, a0 + 0.22, 4, 11, dark);
      winJ(ctx, L, b1, a1 - 0.26, a1 - 0.06, 4, 11, dark);
      winI(ctx, L, a1, b0 + 0.1, b0 + 0.28, 4, 11, dark);
      winI(ctx, L, a1, b1 - 0.28, b1 - 0.1, 4, 11, dark);
      isoText(ctx, "POST", a0 + 0.29, b1 + 0.01, 13.5, "j", 3.6, mix("#5b3a48", 1, dark * 0.4));
      hipRoof(ctx, a0, b0, a1, b1, h, 9, "#3f6f6b", dark);
      // Briefkasten + Briefstapel je geholfener Person
      box(ctx, U(0.9), V(0.88), U(0.96), V(0.94), 0, 6, "#e8b54f", dark, "#d29a35");
      const n = Math.min(14, o.letters);
      for (let k = 0; k < n; k++) {
        box(ctx, U(0.16) + (k % 2) * 0.09, V(0.84), U(0.23) + (k % 2) * 0.09, V(0.92), Math.floor(k / 2) * 1.2, 1, k % 3 ? "#f4efe6" : "#e6dccb", dark);
      }
      return h + 12;
    }
    case "platz": {
      poly(ctx, [P(U(0.06), V(0.06)), P(U(0.94), V(0.06)), P(U(0.94), V(0.94)), P(U(0.06), V(0.94))], mix("#ddd4c4", 1, dark));
      const [x, y] = P(l.i + 0.5, l.j + 0.5);
      box(ctx, U(0.3), V(0.3), U(0.7), V(0.7), 0, 3, "#cfc6b6", dark, "#cfc6b6");
      poly(ctx, [P(U(0.33), V(0.33), 3), P(U(0.67), V(0.33), 3), P(U(0.67), V(0.67), 3), P(U(0.33), V(0.67), 3)], mix("#6fa6c8", 1, dark * 0.6));
      ctx.fillStyle = "rgba(220,240,250,0.85)";
      for (let k = 0; k < 8; k++) {
        const u = (t * 0.9 + k / 8) % 1;
        ctx.beginPath();
        ctx.arc(x + Math.cos(k * 0.8) * u * 8, y - 6 - Math.sin(u * Math.PI) * 11, 1, 0, Math.PI * 2);
        ctx.fill();
      }
      box(ctx, U(0.47), V(0.47), U(0.53), V(0.53), 3, 6, "#e9e2d6", dark);
      if (!o.plain) {
        box(ctx, U(0.12), V(0.8), U(0.3), V(0.86), 0, 2.5, "#a7714f", dark);
        box(ctx, U(0.8), V(0.12), U(0.86), V(0.3), 0, 2.5, "#a7714f", dark);
      }
      if (!o.plain) {
        cubeTree(ctx, U(0.14), V(0.14), 0.85, dark);
        cubeTree(ctx, U(0.86), V(0.86), 0.85, dark);
        cubeTree(ctx, U(0.86), V(0.5), 0.7, dark);
      }
      return 18;
    }
    case "kraftwerk": {
      const [a0, a1, b0, b1] = [U(0.06), U(0.88), V(0.3), V(0.92)];
      shadow(ctx, a0, V(0.06), a1, b1, 40);
      let top = 18;
      for (let k = 0; k < o.chimneys; k++) {
        const ci = U(0.12) + k * 0.2;
        const ch = 36 + k * 6;
        box(ctx, ci, V(0.06), ci + 0.11, V(0.17), 0, ch, "#e3ddd2", dark);
        faceJ(ctx, V(0.17) + 0.003, ci, ci + 0.11, ch - 6, ch - 3, mix("#c75a4b", 1, dark));
        faceI(ctx, ci + 0.113, V(0.06), V(0.17), ch - 6, ch - 3, mix("#c75a4b", 0.8, dark));
        const [x, y] = P(ci + 0.055, V(0.115), ch);
        puff(ctx, x, y, t + k * 0.7, dark > 0.5 ? "#8a8c94" : "#f2efe8", 5, 0.85);
        top = Math.max(top, ch);
      }
      box(ctx, a0, b0, a1, b1, 0, 16, "#c2bcb2", dark);
      garageJ(ctx, b1, a0 + 0.08, a0 + 0.3, 10, dark, "#8f8a82");
      for (let k = 0; k < 3; k++) winI(ctx, L, a1, b0 + 0.08 + k * 0.18, b0 + 0.2 + k * 0.18, 9, 13, dark, false);
      flatTop(ctx, a0, b0, a1, b1, 16, "#8e8a84", dark);
      isoText(ctx, "⚡", a1 - 0.2, b1 + 0.01, 7, "j", 7, dark > 0.3 ? "#ffd86a" : "#d29a35");
      return top + 20;
    }
  }
}
