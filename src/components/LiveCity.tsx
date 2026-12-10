import { useEffect, useMemo, useRef, useState } from "react";
import { Moon, Sun, SunMoon, Maximize2 } from "lucide-react";
import type { CityTopic } from "@/lib/repo";
import { cn } from "@/lib/utils";
import { TW, TH, hash, rng, mix, P, poly, box, type Ctx } from "./cityArt";
import { drawHouse, drawSpecialArt, cubeTree } from "./cityHouses";

/* ------------------------------------------------------------------ *
 *  Lebendige Stadt: isometrisch, Canvas 2D, eigene Zeichnung.
 *  Jedes Thema ist ein Grundstück. Was darauf steht, hängt vom Aufwand ab.
 * ------------------------------------------------------------------ */

export interface CityInput {
  topics: CityTopic[];
  extra: { helped: number; recent: number; loose_done: number; loose_overdue: number; today_done: number };
}

type Special = "feuerwache" | "polizei" | "post" | "kraftwerk" | "platz";

interface Lot {
  i: number;
  j: number;
  road: [number, number];
  topic?: CityTopic & { loose?: boolean };
  special?: Special;
  tier: number;
  h: number;
  seed: number;
  hull?: [number, number][];
}

export const TIERS = ["Baustelle", "Bungalow", "Familienhaus", "Villa", "Mehrfamilienhaus", "Hochhaus"];

export function tierOf(hours: number, open: number) {
  if (hours <= 0) return open > 0 ? 0 : 1;
  if (hours < 3) return 1;
  if (hours < 10) return 2;
  if (hours < 25) return 3;
  if (hours < 60) return 4;
  return 5;
}

const POLICE = /(benutzer|user|rechte|berechtig|profil|rolle|permission|sicherheit|security|passwort|login|mfa|sso|freigabe|lizenz)/i;
const POWER = /(flow|apex|trigger|schnittstelle|api|integration|automati|batch|prozess|workflow|sync|import|export)/i;

/* ---------------- Welt aufbauen ---------------- */

interface World {
  G: number;
  lots: Lot[];
  isRoad: (i: number, j: number) => boolean;
  roads: [number, number][];
  station: Lot;
  police: { floors: number; officers: number };
  power: { chimneys: number };
  post: { letters: number; postmen: number };
}

function buildWorld(data: CityInput, perStone: number): World {
  const topics: (CityTopic & { loose?: boolean })[] = [...data.topics];
  if (data.extra.loose_done > 0 || data.extra.loose_overdue > 0)
    topics.push({
      id: -1,
      name: "Kleinkram ohne Thema",
      area: null,
      status: "aktiv" as any,
      created_at: "",
      is_win: 0,
      done_count: data.extra.loose_done,
      hours: data.extra.loose_done * perStone,
      open_count: 0,
      overdue: data.extra.loose_overdue,
      task_win: 0,
      titles: "",
      loose: true,
    } as any);

  const need = topics.length + 5;
  const B = Math.max(3, Math.ceil(Math.sqrt((need * 1.35) / 4)));
  const G = 3 * B + 1;
  const isRoad = (i: number, j: number) => i % 3 === 0 || j % 3 === 0;
  const roads: [number, number][] = [];
  const free: Lot[] = [];
  const c = (G - 1) / 2;
  for (let i = 0; i < G; i++)
    for (let j = 0; j < G; j++) {
      if (isRoad(i, j)) {
        roads.push([i, j]);
        continue;
      }
      const ri = i % 3 === 1 ? i - 1 : i + 1;
      free.push({ i, j, road: [ri, j], tier: 0, h: 0, seed: hash(i * 977 + j) });
    }
  const dist = (l: Lot) => Math.hypot(l.i + 0.5 - c - 0.5, l.j + 0.5 - c - 0.5) + Math.atan2(l.j - c, l.i - c) * 0.01;
  free.sort((a, b) => dist(a) - dist(b));

  // Mitte: Feuerwache, Polizei, Post, Marktplatz. Kraftwerk an den Rand.
  const center = free.slice(0, 4).sort((a, b) => a.i + a.j - (b.i + b.j) || a.i - b.i);
  const specials: Special[] = ["polizei", "platz", "post", "feuerwache"];
  center.forEach((l, k) => (l.special = specials[k]));
  const plant = free[free.length - 1];
  plant.special = "kraftwerk";
  const rest = free.slice(4, free.length - 1);

  // Themen: Bereiche mit dem meisten Aufwand zuerst, darin das Größte zuerst.
  const areaHours = new Map<string, number>();
  for (const t of topics) areaHours.set(t.area ?? "", (areaHours.get(t.area ?? "") ?? 0) + t.hours);
  const ordered = [...topics].sort(
    (a, b) => (areaHours.get(b.area ?? "") ?? 0) - (areaHours.get(a.area ?? "") ?? 0) || (a.area ?? "").localeCompare(b.area ?? "") || b.hours - a.hours,
  );
  // Lücken für Parks: jedes ~5. Grundstück bleibt grün, wenn genug Platz ist.
  const slack = rest.length - ordered.length;
  let gaps = Math.floor(slack * 0.6);
  let k = 0;
  for (const l of rest) {
    if (k >= ordered.length) break;
    if (gaps > 0 && l.seed < 0.17) {
      gaps--;
      continue;
    }
    const t = ordered[k++];
    l.topic = t;
    l.tier = tierOf(t.hours, t.open_count);
    const base = [6, 14, 26, 42, 66, 96][l.tier];
    const span = [0, 4, 8, 14, 22, 40][l.tier];
    const lo = [0, 0, 3, 10, 25, 60][l.tier];
    const hi = [1, 3, 10, 25, 60, 200][l.tier];
    l.h = base + span * Math.min(1, Math.max(0, (t.hours - lo) / (hi - lo)));
  }

  let policeScore = 0;
  let powerScore = 0;
  for (const t of topics) {
    const txt = `${t.name} ${t.titles ?? ""}`;
    const w = 1 + t.done_count;
    if (POLICE.test(txt)) policeScore += w;
    if (POWER.test(txt)) powerScore += w;
  }
  const helped = data.extra.helped;
  return {
    G,
    lots: free,
    isRoad,
    roads,
    station: center[3],
    police: { floors: 1 + Math.min(4, Math.floor(policeScore / 6)), officers: Math.min(6, 1 + Math.floor(policeScore / 5)) },
    power: { chimneys: 1 + Math.min(3, Math.floor(powerScore / 8)) },
    post: { letters: helped, postmen: helped > 0 ? 1 + Math.min(2, Math.floor(helped / 12)) : 0 },
  };
}

/* ---------------- Farben ---------------- */

const C = {
  ground: "#d2cabc",
  lot: "#e6dfd2",
  grass: "#a9c66e",
  grass2: "#9fbe66",
  road: "#6e6b73",
  curb: "#d8d0c2",
  line: "#f1ece2",
  plaza: "#ddd4c4",
  roofTile: "#a85f47",
  roofFlat: "#56544e",
  glassDay: "#8e9aa3",
  glassOff: "#4a4d50",
  lit: "#f4cd77",
  red: "#a65a4e",
  blue: "#5a7499",
  yellow: "#c9a55a",
  grey: "#8d8a83",
  skin: "#e2c3a3",
};

function darknessAt(d: Date) {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h < 6.5 || h >= 17.5) return 1;
  if (h < 8) return 1 - (h - 6.5) / 1.5;
  if (h >= 16) return (h - 16) / 1.5;
  return 0;
}

/* ---------------- Zeichnen ---------------- */


/** Fenster auf beiden sichtbaren Seiten. lit = Anzahl erledigter Sachen. */

function flag(ctx: Ctx, x: number, y: number, t: number, acc: string) {
  ctx.strokeStyle = "#ddd6c8";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - 16);
  ctx.stroke();
  const w = Math.sin(t * 4 + x) * 1.5;
  poly(ctx, [
    [x, y - 16],
    [x + 10, y - 13 + w],
    [x, y - 10],
  ], acc);
}

function smoke(ctx: Ctx, x: number, y: number, t: number, col: string, n = 6, size = 1) {
  for (let k = 0; k < n; k++) {
    const ph = (t * 0.45 + k / n) % 1;
    const yy = y - ph * 46 * size;
    const xx = x + Math.sin(ph * 3 + k) * 5 * size + ph * 8 * size;
    ctx.globalAlpha = (1 - ph) * 0.5;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(xx, yy, (3 + ph * 7) * size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function flames(ctx: Ctx, x: number, y: number, t: number) {
  for (let k = 0; k < 3; k++) {
    const fl = Math.sin(t * 13 + k * 2.1) * 2.5;
    const dx = (k - 1) * 6;
    poly(ctx, [
      [x + dx - 4, y],
      [x + dx + 4, y],
      [x + dx + fl * 0.4, y - 12 - fl],
    ], k === 1 ? "#f2a33a" : "#e0623a");
    poly(ctx, [
      [x + dx - 2, y],
      [x + dx + 2, y],
      [x + dx, y - 6 - fl * 0.5],
    ], "#ffe08a");
  }
}


function crane(ctx: Ctx, i: number, j: number, h: number, t: number, seed: number, acc: string, dark: number) {
  const [bx, by] = P(i, j);
  const top = by - h;
  ctx.strokeStyle = mix(C.yellow, 1, dark * 0.6);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx, top);
  ctx.stroke();
  ctx.lineWidth = 0.6;
  for (let z = by; z > top; z -= 6) {
    ctx.beginPath();
    ctx.moveTo(bx - 2, z);
    ctx.lineTo(bx + 2, z - 6);
    ctx.stroke();
  }
  const a = Math.sin(t * 0.35 + seed * 9) * 1.2 + seed * 6;
  const len = 1.1;
  const [ex, ey] = P(i + Math.cos(a) * len, j + Math.sin(a) * len);
  const [cx, cy] = P(i - Math.cos(a) * 0.35, j - Math.sin(a) * 0.35);
  const dy = by - top;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx, cy - dy);
  ctx.lineTo(ex, ey - dy);
  ctx.stroke();
  ctx.fillStyle = mix("#6b675e", 1, dark);
  ctx.fillRect(cx - 2.5, cy - dy - 1, 5, 4);
  // Haken mit Last
  const hk = 0.55 + 0.35 * Math.sin(t * 0.7 + seed * 5);
  const [hx, hy] = P(i + Math.cos(a) * len * 0.75, j + Math.sin(a) * len * 0.75);
  const hookY = hy - dy + (dy - 8) * hk;
  ctx.strokeStyle = mix("#bdb6a8", 1, dark);
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(hx, hy - dy);
  ctx.lineTo(hx, hookY);
  ctx.stroke();
  ctx.fillStyle = mix(acc, 0.9, dark * 0.5);
  ctx.fillRect(hx - 3, hookY, 6, 3);
  if (dark > 0.4 && Math.sin(t * 3 + seed * 10) > 0) {
    ctx.fillStyle = "#ff5a4a";
    ctx.beginPath();
    ctx.arc(bx, top - 1, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ---------------- Bewohner und Fahrzeuge ---------------- */

interface Mover {
  kind: "walker" | "police" | "postman" | "car";
  a: [number, number];
  b: [number, number];
  p: number;
  speed: number;
  off: number;
  color: string;
  rand: () => number;
}

interface Truck {
  path: [number, number][];
  k: number;
  p: number;
  phase: "hin" | "loeschen" | "zurueck" | "warten";
  timer: number;
  target: Lot;
}

function bfs(isRoad: (i: number, j: number) => boolean, G: number, s: [number, number], g: [number, number]) {
  const key = (i: number, j: number) => i * 4096 + j;
  const prev = new Map<number, number>();
  const qq: [number, number][] = [s];
  prev.set(key(...s), -1);
  while (qq.length) {
    const [i, j] = qq.shift()!;
    if (i === g[0] && j === g[1]) break;
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= G || nj >= G || !isRoad(ni, nj) || prev.has(key(ni, nj))) continue;
      prev.set(key(ni, nj), key(i, j));
      qq.push([ni, nj]);
    }
  }
  const out: [number, number][] = [];
  let cur = key(...g);
  if (!prev.has(cur)) return [s];
  while (cur !== -1) {
    out.push([Math.floor(cur / 4096), cur % 4096]);
    cur = prev.get(cur)!;
  }
  return out.reverse();
}

function neighbors(w: World, [i, j]: [number, number]) {
  const out: [number, number][] = [];
  for (const [di, dj] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const ni = i + di;
    const nj = j + dj;
    if (ni >= 0 && nj >= 0 && ni < w.G && nj < w.G && w.isRoad(ni, nj)) out.push([ni, nj]);
  }
  return out;
}

function placeOnRoad(a: [number, number], b: [number, number], p: number, off: number): [number, number] {
  const di = b[0] - a[0];
  const dj = b[1] - a[1];
  return [a[0] + 0.5 + di * p - dj * off, a[1] + 0.5 + dj * p + di * off];
}

function person(ctx: Ctx, x: number, y: number, body: string, t: number, seed: number, dark: number, hat?: string) {
  const bob = Math.abs(Math.sin(t * 8 + seed * 20)) * 1;
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.beginPath();
  ctx.ellipse(x, y, 2.6, 1.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = mix(body, 1, dark * 0.7);
  ctx.fillRect(x - 1.6, y - 7 - bob, 3.2, 5.5);
  ctx.fillStyle = mix(C.skin, 1, dark * 0.7);
  ctx.beginPath();
  ctx.arc(x, y - 8.6 - bob, 1.7, 0, Math.PI * 2);
  ctx.fill();
  if (hat) {
    ctx.fillStyle = mix(hat, 1, dark * 0.5);
    ctx.fillRect(x - 2, y - 10.8 - bob, 4, 1.4);
  }
}

function car(ctx: Ctx, fi: number, fj: number, dir: [number, number], col: string, dark: number, t: number, kind: "car" | "truck" | "police" = "car") {
  const along = kind === "truck" ? 0.3 : 0.2;
  const across = kind === "truck" ? 0.14 : 0.11;
  const [hi, hj] = dir[0] !== 0 ? [along, across] : [across, along];
  const [sx, sy] = P(fi, fj);
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.beginPath();
  ctx.ellipse(sx, sy + 1, 9, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  box(ctx, fi - hi, fj - hj, fi + hi, fj + hj, 1, kind === "truck" ? 7 : 4.5, col, dark * 0.6);
  // Kabine
  const ci = dir[0] !== 0 ? hi * 0.55 : hi;
  const cj = dir[0] !== 0 ? hj : hj * 0.55;
  const fo = kind === "truck" ? 0.12 : 0;
  const oi = dir[0] * fo;
  const oj = dir[1] * fo;
  box(ctx, fi - ci + oi, fj - cj + oj, fi + ci + oi, fj + cj + oj, kind === "truck" ? 8 : 5.5, 3, kind === "truck" ? col : "#3a3d42", dark * 0.6);
  if (dark > 0.35) {
    const [hx, hy] = P(fi + dir[0] * (hi + 0.02), fj + dir[1] * (hj + 0.02), 3);
    ctx.fillStyle = "rgba(255,236,170,0.95)";
    ctx.beginPath();
    ctx.arc(hx, hy, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  if (kind !== "car") {
    const on = Math.sin(t * 14) > 0;
    const [lx, ly] = P(fi + oi, fj + oj, kind === "truck" ? 12 : 9);
    ctx.fillStyle = on ? "#5aa0ff" : "#2a4a88";
    ctx.beginPath();
    ctx.arc(lx - 2, ly, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = !on ? "#5aa0ff" : "#2a4a88";
    ctx.beginPath();
    ctx.arc(lx + 2, ly, 1.5, 0, Math.PI * 2);
    ctx.fill();
    if (on) {
      const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, 18);
      g.addColorStop(0, "rgba(90,160,255,0.35)");
      g.addColorStop(1, "rgba(90,160,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(lx - 18, ly - 18, 36, 36);
    }
  }
}

/* ---------------- Komponente ---------------- */

type Mode = "auto" | "tag" | "nacht";

export function LiveCity({
  data,
  perStone,
  height = 500,
  focusId,
  onPick,
}: {
  data: CityInput;
  perStone: number;
  height?: number;
  focusId?: number | null;
  onPick?: (topicId: number) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<Mode>("auto");
  const [hover, setHover] = useState<{ lot: Lot; x: number; y: number } | null>(null);
  const world = useMemo(() => buildWorld(data, perStone), [data, perStone]);

  const st = useRef({
    z: 1,
    ox: 0,
    oy: 0,
    fitted: false,
    W: 600,
    H: height,
    movers: [] as Mover[],
    trucks: [] as Truck[],
    hoverLot: null as Lot | null,
    focusId: null as number | null,
    mode: "auto" as Mode,
  });
  st.current.mode = mode;
  st.current.focusId = focusId ?? null;
  st.current.hoverLot = hover?.lot ?? null;

  // Bewohner neu verteilen, wenn sich die Stadt ändert
  useEffect(() => {
    const s = st.current;
    const r = rng(0.4242);
    const roads = world.roads;
    const pick = () => roads[Math.floor(r() * roads.length)];
    const mk = (kind: Mover["kind"], color: string, speed: number, off: number): Mover => {
      const a = pick();
      const ns = neighbors(world, a);
      return { kind, a, b: ns[Math.floor(r() * ns.length)] ?? a, p: r(), speed, off, color, rand: rng(r()) };
    };
    const movers: Mover[] = [];
    const walkers = 5 + Math.min(22, Math.round(data.extra.helped * 0.6 + data.topics.length * 0.25));
    const coats = ["#8a6f5a", "#6b7f8e", "#a0897a", "#7d8a6a", "#9a7084", "#c4b49a", "#5d6670"];
    for (let k = 0; k < walkers; k++) movers.push(mk("walker", coats[k % coats.length], 0.35 + r() * 0.2, r() < 0.5 ? 0.4 : -0.4));
    for (let k = 0; k < world.police.officers; k++) movers.push(mk("police", "#2f4466", 0.4, r() < 0.5 ? 0.4 : -0.4));
    for (let k = 0; k < world.post.postmen; k++) movers.push(mk("postman", "#d4ad4f", 0.45, 0.4));
    const cars = 2 + Math.min(10, Math.round(data.extra.recent / 2));
    const paint = ["#8b5e52", "#5f7186", "#c9c1b0", "#6c7b5e", "#3f4248", "#a38152"];
    for (let k = 0; k < cars; k++) movers.push(mk("car", paint[k % paint.length], 0.9 + r() * 0.4, 0.17));
    s.movers = movers;

    const burning = world.lots.filter((l) => l.topic && l.topic.overdue > 0).sort((a, b) => b.topic!.overdue - a.topic!.overdue);
    s.trucks = burning.slice(0, 3).map((target, n) => ({
      path: bfs(world.isRoad, world.G, world.station.road, target.road),
      k: 0,
      p: 0,
      phase: "warten" as const,
      timer: 1 + n * 3,
      target,
    }));
    s.fitted = false;
  }, [world, data]);

  // Zeichnen
  useEffect(() => {
    const canvas = cv.current!;
    const ctx = canvas.getContext("2d")!;
    const s = st.current;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let t = 0;

    const fit = () => {
      const G = world.G;
      const top = 95;
      s.z = Math.min(1.6, Math.min((s.W - 16) / (G * TW), (s.H - 16) / (G * TH + top)));
      s.ox = s.W / 2;
      s.oy = s.H - 8 - s.z * G * TH;
      s.fitted = true;
    };

    const ro = new ResizeObserver(() => {
      const W = wrap.current!.clientWidth;
      s.W = W;
      s.H = height;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = W + "px";
      canvas.style.height = height + "px";
      fit();
    });
    ro.observe(wrap.current!);

    const step = (dt: number) => {
      for (const m of s.movers) {
        m.p += m.speed * dt;
        while (m.p >= 1) {
          m.p -= 1;
          const ns = neighbors(world, m.b).filter((n) => !(n[0] === m.a[0] && n[1] === m.a[1]));
          const nx = ns.length ? ns[Math.floor(m.rand() * ns.length)] : m.a;
          m.a = m.b;
          m.b = nx;
        }
      }
      for (const tr of s.trucks) {
        if (tr.phase === "hin" || tr.phase === "zurueck") {
          tr.p += 1.6 * dt;
          while (tr.p >= 1) {
            tr.p -= 1;
            tr.k++;
            if (tr.k >= tr.path.length - 1) {
              tr.k = tr.path.length - 1;
              tr.p = 0;
              tr.phase = tr.phase === "hin" ? "loeschen" : "warten";
              tr.timer = tr.phase === "loeschen" ? 7 : 5;
              break;
            }
          }
        } else {
          tr.timer -= dt;
          if (tr.timer <= 0) {
            tr.path.reverse();
            if (tr.phase === "warten" && tr.path[0][0] !== world.station.road[0]) tr.path.reverse();
            tr.k = 0;
            tr.p = 0;
            tr.phase = tr.phase === "loeschen" ? "zurueck" : "hin";
            if (tr.path.length < 2) tr.phase = "loeschen";
          }
        }
      }
    };

    const draw = () => {
      const dark = s.mode === "tag" ? 0 : s.mode === "nacht" ? 1 : darknessAt(new Date());
      const accent = getComputedStyle(document.documentElement).getPropertyValue("--acc").trim() || "#d97757";
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr * s.z, 0, 0, dpr * s.z, dpr * s.ox, dpr * s.oy);
      const G = world.G;

      // Boden
      const lotAt = new Map<number, Lot>();
      for (const l of world.lots) lotAt.set(l.i * 4096 + l.j, l);
      for (let i = 0; i < G; i++)
        for (let j = 0; j < G; j++) {
          const d: [number, number][] = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)];
          if (world.isRoad(i, j)) {
            poly(ctx, d, mix(C.road, 1, dark));
            const along = j % 3 === 0 && i % 3 !== 0 ? "i" : i % 3 === 0 && j % 3 !== 0 ? "j" : null;
            if (along) {
              ctx.strokeStyle = mix(C.line, 1, dark * 0.7);
              ctx.lineWidth = 0.8;
              ctx.setLineDash([4, 5]);
              ctx.beginPath();
              const [a, b] = along === "i" ? [P(i, j + 0.5), P(i + 1, j + 0.5)] : [P(i + 0.5, j), P(i + 0.5, j + 1)];
              ctx.moveTo(a[0], a[1]);
              ctx.lineTo(b[0], b[1]);
              ctx.stroke();
              ctx.setLineDash([]);
            }
            // Bordsteine
            ctx.strokeStyle = mix(C.curb, 1, dark);
            ctx.lineWidth = 1.4;
            const edge = (ni: number, nj: number, p1: [number, number], p2: [number, number]) => {
              if (ni < 0 || nj < 0 || ni >= G || nj >= G || world.isRoad(ni, nj)) return;
              ctx.beginPath();
              ctx.moveTo(p1[0], p1[1]);
              ctx.lineTo(p2[0], p2[1]);
              ctx.stroke();
            };
            edge(i + 1, j, P(i + 1, j), P(i + 1, j + 1));
            edge(i - 1, j, P(i, j), P(i, j + 1));
            edge(i, j + 1, P(i, j + 1), P(i + 1, j + 1));
            edge(i, j - 1, P(i, j), P(i + 1, j));
          } else {
            const l = lotAt.get(i * 4096 + j)!;
            const col = l.special === "platz" ? C.plaza : l.topic || l.special ? C.lot : l.seed < 0.5 ? C.grass : C.grass2;
            poly(ctx, d, mix(col, 1, dark), mix(C.ground, 1, dark));
          }
        }

      // Lichtkegel der Laternen
      if (dark > 0.2) {
        ctx.globalCompositeOperation = "lighter";
        for (let i = 0; i < G; i += 3)
          for (let j = 0; j < G; j += 3) {
            const [x, y] = P(i + 0.5, j + 0.5);
            const g = ctx.createRadialGradient(x, y, 0, x, y, 34);
            g.addColorStop(0, `rgba(255,200,120,${0.22 * dark})`);
            g.addColorStop(1, "rgba(255,200,120,0)");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.ellipse(x, y, 34, 17, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        ctx.globalCompositeOperation = "source-over";
      }

      // Alles mit Tiefe sammeln
      const items: { d: number; f: () => void }[] = [];

      for (const l of world.lots) items.push({ d: l.i + l.j + 1, f: () => drawLot(l) });
      for (let i = 0; i < G; i += 3)
        for (let j = 0; j < G; j += 3)
          items.push({
            d: i + j + 0.3,
            f: () => {
              const [x, y] = P(i + 0.12, j + 0.12);
              ctx.strokeStyle = mix("#6b675e", 1, dark * 0.5);
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(x, y);
              ctx.lineTo(x, y - 18);
              ctx.lineTo(x + 3, y - 19);
              ctx.stroke();
              ctx.fillStyle = dark > 0.2 ? "#ffe2a0" : "#9a968c";
              ctx.beginPath();
              ctx.arc(x + 3, y - 18, 1.6, 0, Math.PI * 2);
              ctx.fill();
            },
          });

      for (const m of s.movers) {
        const [fi, fj] = placeOnRoad(m.a, m.b, m.p, m.off);
        items.push({
          d: fi + fj,
          f: () => {
            const [x, y] = P(fi, fj);
            if (m.kind === "car") car(ctx, fi, fj, [m.b[0] - m.a[0], m.b[1] - m.a[1]], m.color, dark, t);
            else person(ctx, x, y, m.color, t, m.off + m.speed, dark, m.kind === "police" ? "#1d2a40" : m.kind === "postman" ? "#8a6a2a" : undefined);
          },
        });
      }

      for (const tr of s.trucks) {
        if (tr.phase === "warten" && tr.k === 0) continue;
        const a = tr.path[Math.min(tr.k, tr.path.length - 1)];
        const b = tr.path[Math.min(tr.k + 1, tr.path.length - 1)];
        const dir: [number, number] = a[0] === b[0] && a[1] === b[1] ? [tr.target.i - a[0], tr.target.j - a[1]] : [b[0] - a[0], b[1] - a[1]];
        const [fi, fj] = placeOnRoad(a, b, tr.p, 0.15);
        items.push({
          d: fi + fj,
          f: () => {
            car(ctx, fi, fj, dir, C.red, dark, t, tr.phase === "warten" ? "car" : "truck");
            if (tr.phase === "loeschen") {
              const [x0, y0] = P(fi, fj, 10);
              const [x1, y1] = P(tr.target.i + 0.5, tr.target.j + 0.5, tr.target.h * 0.8);
              ctx.fillStyle = "rgba(150,195,235,0.8)";
              for (let k = 0; k < 10; k++) {
                const u = (k / 10 + t * 1.5) % 1;
                const x = x0 + (x1 - x0) * u;
                const y = y0 + (y1 - y0) * u - Math.sin(u * Math.PI) * 18;
                ctx.beginPath();
                ctx.arc(x, y, 1.3, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          },
        });
      }

      items.sort((a, b) => a.d - b.d);
      for (const it of items) it.f();

      function drawLot(l: Lot) {
        const m = 0.08;
        const i0 = l.i + m;
        const j0 = l.j + m;
        const i1 = l.i + 1 - m;
        const j1 = l.j + 1 - m;
        const hl = s.hoverLot === l || (s.focusId != null && l.topic?.id === s.focusId);
        let top = 0;

        if (l.special) {
          top = drawSpecialArt(ctx, l.special, l, { dark, t, floors: world.police.floors, chimneys: world.power.chimneys, letters: world.post.letters });
        } else if (!l.topic) {
          const r = rng(l.seed);
          const n = 1 + Math.floor(r() * 3);
          for (let k = 0; k < n; k++) cubeTree(ctx, l.i + 0.22 + r() * 0.56, l.j + 0.22 + r() * 0.56, 0.8 + r() * 0.35, dark);
          return;
        } else {
          const tp = l.topic;
          const win = !!(tp.is_win || tp.task_win);
          top = drawHouse(ctx, l, { dark, accent, win, done: tp.done_count, area: tp.area });
          if (l.tier === 5) {
            const [x, y] = P(l.i + 0.5, l.j + 0.5, top);
            ctx.strokeStyle = mix("#bdb6a8", 1, dark);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x, y - 20);
            ctx.stroke();
            if (Math.sin(t * 2.5 + l.seed * 7) > -0.2) {
              ctx.fillStyle = "#ff5a4a";
              ctx.beginPath();
              ctx.arc(x, y - 20, 1.8, 0, Math.PI * 2);
              ctx.fill();
            }
            top += 20;
          }
          if (win && l.tier > 0) {
            const [x, y] = P(l.i + 0.5, l.j + 0.5, top - (l.tier <= 2 ? 2 : 0));
            flag(ctx, x, y, t, accent);
            top += 16;
          }
          // Baustelle: Gerüst + Kran, wenn noch Offenes da ist
          if (tp.open_count > 0) {
            if (l.tier > 0) {
              const zt = l.h + (l.tier <= 2 ? 0 : 0);
              ctx.strokeStyle = mix("#c9a55a", 1, dark * 0.5);
              ctx.lineWidth = 0.7;
              const gz = l.tier <= 2 ? 10 : 12;
              const pts = [P(i0, j1, zt), P(i1, j1, zt), P(i1, j0, zt), P(i1, j0, zt + gz), P(i1, j1, zt + gz), P(i0, j1, zt + gz)];
              if (l.tier >= 3) {
                ctx.setLineDash([2, 2]);
                ctx.beginPath();
                pts.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
                ctx.closePath();
                ctx.stroke();
                ctx.setLineDash([]);
                const [ax, ay] = P(i1, j1, zt);
                ctx.beginPath();
                ctx.moveTo(ax, ay);
                ctx.lineTo(ax, ay - gz);
                ctx.stroke();
              }
              // Gerüst vorne
              for (let z = 4; z < Math.min(zt, 60); z += 8) {
                const [p1, p2] = [P(i0 - 0.03, j1 + 0.05, z), P(i1 + 0.03, j1 + 0.05, z)];
                ctx.beginPath();
                ctx.moveTo(p1[0], p1[1]);
                ctx.lineTo(p2[0], p2[1]);
                ctx.stroke();
              }
            }
            crane(ctx, l.i + 0.92, l.j + 0.08, Math.max(36, l.h + 26), t, l.seed, accent, dark);
            top = Math.max(top, l.h + 30);
          }
          if (tp.overdue > 0) {
            const [x, y] = P(l.i + 0.5, l.j + 0.5, l.h);
            smoke(ctx, x, y - 6, t, dark > 0.5 ? "#55555a" : "#7a7670", 7);
            flames(ctx, x, y + 2, t);
            top += 30;
          }
        }

        // Umriss für Treffer und Hervorhebung
        const hull: [number, number][] = [P(i0, j1), P(i1, j1), P(i1, j0), P(i1, j0, top), P(i0, j0, top), P(i0, j1, top)];
        l.hull = hull;
        if (hl && l.topic) {
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.6 / s.z;
          ctx.beginPath();
          hull.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
          ctx.closePath();
          ctx.stroke();
        }
      }

    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      acc += dt;
      if (acc < 1 / 30) return;
      const d = acc;
      acc = 0;
      if (!reduce) {
        t += d;
        step(d);
      }
      if (!s.fitted) fit();
      draw();
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [world, height]);

  // Bedienung: Ziehen, Zoomen, Hover, Klick
  useEffect(() => {
    const canvas = cv.current!;
    const s = st.current;
    let drag: { x: number; y: number; ox: number; oy: number; moved: boolean } | null = null;
    const toWorld = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      return { mx, my, wx: (mx - s.ox) / s.z, wy: (my - s.oy) / s.z };
    };
    const hit = (wx: number, wy: number) => {
      let best: Lot | null = null;
      for (const l of world.lots) {
        if (!l.hull || (!l.topic && !l.special)) continue;
        if (inside(l.hull, wx, wy) && (!best || l.i + l.j > best.i + best.j)) best = l;
      }
      return best;
    };
    const down = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY, ox: s.ox, oy: s.oy, moved: false };
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
        if (drag.moved) {
          s.ox = drag.ox + dx;
          s.oy = drag.oy + dy;
          setHover(null);
          return;
        }
      }
      const { mx, my, wx, wy } = toWorld(e);
      const l = hit(wx, wy);
      setHover((h) => (l ? { lot: l, x: mx, y: my } : h ? null : h));
      canvas.style.cursor = l?.topic && l.topic.id > 0 ? "pointer" : drag ? "grabbing" : "grab";
    };
    const up = (e: PointerEvent) => {
      if (drag && !drag.moved) {
        const { wx, wy } = toWorld(e);
        const l = hit(wx, wy);
        if (l?.topic && l.topic.id > 0) onPick?.(l.topic.id);
      }
      drag = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const { mx, my } = toWorld(e);
      const nz = Math.max(0.35, Math.min(3, s.z * Math.exp(-e.deltaY * 0.0015)));
      s.ox = mx - ((mx - s.ox) * nz) / s.z;
      s.oy = my - ((my - s.oy) * nz) / s.z;
      s.z = nz;
    };
    const leave = () => setHover(null);
    const dbl = () => (s.fitted = false);
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("wheel", wheel, { passive: false });
    canvas.addEventListener("dblclick", dbl);
    return () => {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("dblclick", dbl);
    };
  }, [world, onPick]);

  const tip = hover ? describe(hover.lot, world) : null;

  return (
    <div ref={wrap} className="relative overflow-hidden rounded-xl bg-[#1c1b19]" style={{ height }}>
      <canvas ref={cv} className="block touch-none select-none" style={{ cursor: "grab" }} />
      <div className="absolute right-2 top-2 flex gap-0.5 rounded-lg bg-black/40 p-0.5 text-[0.78rem] backdrop-blur">
        {(
          [
            ["auto", SunMoon, "Echte Uhrzeit"],
            ["tag", Sun, "Tag"],
            ["nacht", Moon, "Nacht"],
          ] as [Mode, typeof Sun, string][]
        ).map(([id, Icon, label]) => (
          <button key={id} title={label} onClick={() => setMode(id)} className={cn("rounded-md p-1.5", mode === id ? "bg-white/15 text-ink" : "text-mute hover:text-ink")}>
            <Icon size={14} />
          </button>
        ))}
        <button title="Ganze Stadt zeigen" onClick={() => (st.current.fitted = false)} className="rounded-md p-1.5 text-mute hover:text-ink">
          <Maximize2 size={14} />
        </button>
      </div>
      {tip && hover && (
        <div
          className="pointer-events-none absolute z-10 max-w-[260px] rounded-lg border border-line bg-[#2a2926]/95 px-3 py-2 text-[0.84rem] shadow-xl"
          style={{ left: Math.min(hover.x + 14, (wrap.current?.clientWidth ?? 600) - 270), top: Math.max(6, hover.y - 70) }}
        >
          <div className="font-medium text-ink">{tip.title}</div>
          <div className="text-dim">{tip.kind}</div>
          {tip.lines.map((x) => (
            <div key={x} className="text-mute">
              {x}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function inside(pts: [number, number][], x: number, y: number) {
  let r = false;
  for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
    const [xi, yi] = pts[a];
    const [xj, yj] = pts[b];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r;
  }
  return r;
}

function describe(l: Lot, w: World) {
  if (l.special) {
    const m: Record<Special, { title: string; kind: string; lines: string[] }> = {
      feuerwache: { title: "Feuerwache", kind: "Rückt aus, wenn etwas überfällig ist", lines: [] },
      polizei: {
        title: "Polizeiwache",
        kind: "Wächst mit Benutzern, Rechten und Sicherheit",
        lines: [`${w.police.floors} ${w.police.floors === 1 ? "Stockwerk" : "Stockwerke"} · ${w.police.officers} auf Streife`],
      },
      post: { title: "Post", kind: "Ein Brief für jede Person, der du geholfen hast", lines: [`${w.post.letters} Briefe`] },
      kraftwerk: {
        title: "Kraftwerk",
        kind: "Wächst mit Flows, Apex und Schnittstellen",
        lines: [`${w.power.chimneys} ${w.power.chimneys === 1 ? "Schornstein" : "Schornsteine"}`],
      },
      platz: { title: "Marktplatz", kind: "Die Mitte deiner Stadt", lines: [] },
    };
    return m[l.special];
  }
  const t = l.topic!;
  const lines = [`${t.done_count} erledigt · ~${Math.round(t.hours)} Std.`];
  if (t.open_count) lines.push(`${t.open_count} offen, wird noch gebaut`);
  if (t.overdue) lines.push(`${t.overdue} überfällig, es brennt!`);
  if (t.is_win || t.task_win) lines.push("Großer Erfolg");
  if (t.id > 0) lines.push("Klicken zum Öffnen");
  return { title: t.name, kind: `${TIERS[l.tier]}${t.area ? " · " + t.area : ""}`, lines };
}
