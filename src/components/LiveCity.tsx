import { useEffect, useMemo, useRef, useState } from "react";
import { Moon, Sun, SunMoon, Maximize2 } from "lucide-react";
import type { CityPiece, CityTopic } from "@/lib/repo";
import { defOf, STAGES, type PieceDef } from "./cityCatalog";
import { cn } from "@/lib/utils";
import { TW, TH, hash, rng, mix, P, poly, box, type Ctx } from "./cityArt";
import { drawHouse, drawSpecialArt, cubeTree } from "./cityHouses";
import { assignLines, lineLabel, ready, sprite, stageOf, STAGE_LABEL, type Sprite } from "./cityAssets";

/* ------------------------------------------------------------------ *
 *  Lebendige Stadt: isometrisch, Canvas 2D, eigene Zeichnung.
 *  Jedes Thema ist ein Grundstück. Was darauf steht, hängt vom Aufwand ab.
 * ------------------------------------------------------------------ */

export interface CityInput {
  topics: CityTopic[];
  extra: { helped: number; recent: number; loose_done: number; loose_overdue: number; today_done: number };
}

/** Feuer auf Dächern: vorerst aus, bis es schöne Bilder dafür gibt */
const SHOW_FIRE = false;

type Special = "feuerwache" | "polizei" | "post" | "kraftwerk" | "platz" | "landeplatz";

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
  line?: string;
  stage?: number;
  /** selbst gebautes Teil (Stadt-Builder) */
  piece?: CityPiece;
  def?: PieceDef;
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
  /** Arme einer Straßenkachel: +i, -i, +j, -j */
  arms: (i: number, j: number) => { pi: boolean; mi: boolean; pj: boolean; mj: boolean };
  inside: (i: number, j: number) => boolean;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  roads: [number, number][];
  sources: [number, number][];
  box: { i1: number; j1: number };
  station: Lot | null;
  pad: Lot | null;
  /** selbst gebaute Stadt */
  plan?: boolean;
  center: [number, number];
  policeScore: number;
  police: { floors: number; officers: number };
  power: { chimneys: number };
  post: { letters: number; postmen: number };
}

/** Straßennetz: Ecken oben (Kurven), von dort laufen Straßen nach unten,
 *  enden an T-Kreuzungen oder führen hinaus ins Land. So gibt es nur Formen,
 *  für die es Bilder gibt, und Autos fahren immer "nach vorne". */
function streets(n: number) {
  const gi = (k: number) => 2 + Math.floor(hash("gi" + k) * 3); // 2..4 Kacheln Platz
  const gj = (k: number) => 2 + Math.floor(hash("gj" + k) * 3);
  const I: number[] = [2];
  for (let k = 1; k < n; k++) I.push(I[k - 1] + gi(k) + 1);
  const J: number[] = new Array(n);
  J[n - 1] = 2;
  for (let k = n - 2; k >= 0; k--) J[k] = J[k + 1] + gj(k) + 1;
  const OUT = 1e9;
  // Spalte e (i = I[e], ab j = J[e]) endet an Zeile f < e oder läuft hinaus
  const colEnd: number[] = new Array(n).fill(OUT);
  const colEndRow: number[] = new Array(n).fill(-1);
  for (let e = 1; e < n; e++) {
    if (hash("ce" + e) < 0.35) continue;
    const f = Math.floor(hash("cf" + e) * e);
    colEnd[e] = J[f];
    colEndRow[e] = f;
  }
  // Zeile k muss über alle Spalten hinausreichen, die an ihr enden
  const rowEnd: number[] = new Array(n).fill(OUT);
  for (let k = 0; k < n - 1; k++) {
    let need = k;
    for (let e = 0; e < n; e++) if (colEndRow[e] === k) need = Math.max(need, e);
    if (hash("re" + k) < 0.35) continue;
    const opts: number[] = [];
    for (let e = need + 1; e < n; e++) if (colEnd[e] > J[k]) opts.push(e);
    if (!opts.length) continue;
    rowEnd[k] = I[opts[Math.floor(hash("rf" + k) * opts.length)]];
  }
  const rowAt = new Map<number, number>();
  const colAt = new Map<number, number>();
  I.forEach((v, k) => colAt.set(v, k));
  J.forEach((v, k) => rowAt.set(v, k));
  const onRow = (i: number, j: number) => {
    const k = rowAt.get(j);
    return k !== undefined && i >= I[k] && i <= rowEnd[k];
  };
  const onCol = (i: number, j: number) => {
    const k = colAt.get(i);
    return k !== undefined && j >= J[k] && j <= colEnd[k];
  };
  const isRoad = (i: number, j: number) => onRow(i, j) || onCol(i, j);
  const arms = (i: number, j: number) => ({
    pi: onRow(i, j) && onRow(i + 1, j),
    mi: onRow(i, j) && onRow(i - 1, j),
    pj: onCol(i, j) && onCol(i, j + 1),
    mj: onCol(i, j) && onCol(i, j - 1),
  });
  const sources = I.map((v, k) => [v, J[k]] as [number, number]);
  return { I, J, isRoad, arms, sources, i1: I[n - 1] + 3, j1: J[0] + 3 };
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

  // Größe: so viele Straßen-Ecken, dass genug Grundstücke an Straßen liegen (mit Luft für Parks)
  const need = Math.ceil((topics.length + 5) * 1.5);
  let net = streets(3);
  let inside: (i: number, j: number) => boolean = () => false;
  let cand: { i: number; j: number; front: boolean }[] = [];
  let cc: [number, number] = [0, 0];
  for (let n = 3; n < 30; n++) {
    net = streets(n);
    const N = net;
    // Mitte und Radius der Stadt, Rand leicht wellig
    const ci = (N.I[0] + N.i1) / 2;
    const cj = (N.J[n - 1] + N.j1) / 2;
    const R = Math.max(N.i1 - N.I[0], N.j1 - N.J[n - 1]) / 2 + 0.5;
    const wob = (th: number) => 1 + 0.12 * Math.sin(3 * th + 1.3) + 0.07 * Math.sin(5 * th + 0.4);
    const near = (i: number, j: number) => {
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (N.isRoad(i + a, j + b)) return true;
      return false;
    };
    const near2 = (i: number, j: number) => {
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (N.isRoad(i + a, j + b)) return true;
      return false;
    };
    // oberhalb der Ecken-Linie ist Land
    const below = (i: number, j: number) => N.I.some((v, k) => i >= v - 1 && j >= N.J[k] - 1);
    inside = (i, j) => {
      if (i < 0 || j < 0 || i > N.i1 || j > N.j1) return false;
      const dx = i + 0.5 - ci;
      const dy = j + 0.5 - cj;
      return Math.hypot(dx, dy) < R * wob(Math.atan2(dy, dx)) && below(i, j) && near2(i, j);
    };
    cand = [];
    for (let i = 0; i <= N.i1; i++)
      for (let j = 0; j <= N.j1; j++) {
        if (!inside(i, j) || N.isRoad(i, j)) continue;
        const front = N.isRoad(i + 1, j) || N.isRoad(i - 1, j) || N.isRoad(i, j + 1) || N.isRoad(i, j - 1);
        if (near(i, j)) cand.push({ i, j, front });
      }
    cc = [ci, cj];
    if (cand.filter((c) => c.front).length >= need) break;
  }
  const isRoad = net.isRoad;
  const G = Math.max(net.i1, net.j1) + 1;
  const roads: [number, number][] = [];
  for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) if (isRoad(i, j) && inside(i, j)) roads.push([i, j]);
  const lots: Lot[] = [];
  const inner: Lot[] = [];
  for (let i = 0; i < G; i++)
    for (let j = 0; j < G; j++)
      if (inside(i, j) && !isRoad(i, j)) {
        const l: Lot = { i, j, road: [0, 0], tier: 0, h: 0, seed: hash(i * 977 + j) };
        lots.push(l);
        const c = cand.find((x) => x.i === i && x.j === j);
        if (!c?.front) inner.push(l);
      }
  for (const l of lots) {
    let best = roads[0];
    let bd = 1e9;
    for (const r of roads) {
      const d = Math.abs(r[0] - l.i) + Math.abs(r[1] - l.j);
      if (d < bd) {
        bd = d;
        best = r;
      }
    }
    l.road = best;
  }
  const front = lots.filter((l) => !inner.includes(l));
  const dist = (l: Lot) => Math.hypot(l.i + 0.5 - cc[0], l.j + 0.5 - cc[1]) + l.seed * 0.01;
  front.sort((a, b) => dist(a) - dist(b));

  // Mitte: Feuerwache, Polizei, Post, Marktplatz. Kraftwerk an den Rand.
  const center = front.slice(0, 4).sort((a, b) => a.i + a.j - (b.i + b.j) || a.i - b.i);
  const specials: Special[] = ["polizei", "platz", "post", "feuerwache"];
  center.forEach((l, k) => (l.special = specials[k]));
  const plant = front[front.length - 1];
  plant.special = "kraftwerk";
  const rest = front.slice(4, front.length - 1);

  // Viertel wie in einer echten Stadt: in der Mitte das Geschäftsviertel mit den
  // Hochhäusern (große Themen), drumherum Läden und Betriebe, außen die Wohnviertel.
  const ordered = [...topics].sort((a, b) => b.hours - a.hours || a.id - b.id);
  // Luft lassen: ein Teil der Grundstücke bleibt grün
  const slack = rest.length - ordered.length;
  let gaps = Math.floor(slack * 0.7);
  let k = 0;
  for (const l of rest) {
    if (k >= ordered.length) break;
    if (gaps > 0 && l.seed < 0.3) {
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
  const lines = assignLines(topics.map((t) => ({ id: t.id, hours: t.hours })));
  for (const l of lots)
    if (l.topic) {
      l.line = lines.get(l.topic.id);
      l.stage = l.tier === 0 ? 0 : stageOf(l.topic.done_count, l.topic.open_count);
    }
  const policeStage = Math.min(4, 1 + Math.floor(policeScore / 4));
  const postStage = helped === 0 ? 2 : helped < 5 ? 3 : 4;
  for (const l of lots) {
    if (l.special === "polizei") {
      l.line = policeStage === 4 ? "polizei_hd" : "oeff3_0";
      l.stage = policeStage;
    } else if (l.special === "feuerwache") {
      l.line = "feuer_hd";
      l.stage = 4;
    } else if (l.special === "post") {
      l.line = "oeff1_1";
      l.stage = postStage;
    }
  }
  const police = { floors: 1 + Math.min(4, Math.floor(policeScore / 6)), officers: Math.min(6, 1 + Math.floor(policeScore / 5)) };
  // Landeplatz für den Hubschrauber: freie Wiese nah an der Polizei
  let pad: Lot | null = null;
  if (police.floors >= 2) {
    const pol = center[0];
    const free = lots.filter((l) => !l.topic && !l.special);
    free.sort((a, b) => Math.hypot(a.i - pol.i, a.j - pol.j) - Math.hypot(b.i - pol.i, b.j - pol.j));
    pad = free[0] ?? null;
    if (pad) pad.special = "landeplatz";
  }
  let minX = 1e9,
    maxX = -1e9,
    minY = 1e9,
    maxY = -1e9;
  for (let i = 0; i < G; i++)
    for (let j = 0; j < G; j++)
      if (inside(i, j)) {
        minX = Math.min(minX, ((i - j - 1) * TW) / 2);
        maxX = Math.max(maxX, ((i - j + 1) * TW) / 2);
        minY = Math.min(minY, ((i + j) * TH) / 2);
        maxY = Math.max(maxY, ((i + j + 2) * TH) / 2);
      }
  return {
    G,
    inside,
    bounds: { minX, maxX, minY, maxY },
    lots,
    isRoad,
    arms: net.arms,
    roads,
    sources: net.sources.filter(([i, j]) => inside(i, j)),
    box: { i1: net.i1, j1: net.j1 },
    station: center[3],
    pad,
    center: cc,
    policeScore,
    police,
    power: { chimneys: 1 + Math.min(3, Math.floor(powerScore / 8)) },
    post: { letters: helped, postmen: helped > 0 ? 1 + Math.min(2, Math.floor(helped / 12)) : 0 },
  };
}

/* ---------------- Selbst gebaute Stadt ---------------- */

const K = (i: number, j: number) => i * 4096 + j;

function buildPlanWorld(pieces: CityPiece[], data: CityInput): World {
  const roadSet = new Set<number>();
  const near = new Set<number>();
  for (const p of pieces) {
    if (p.kind === "strasse") roadSet.add(K(p.i, p.j));
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) near.add(K(p.i + a, p.j + b));
  }
  const isRoad = (i: number, j: number) => roadSet.has(K(i, j));
  const arms = (i: number, j: number) => ({
    pi: isRoad(i, j) && isRoad(i + 1, j),
    mi: isRoad(i, j) && isRoad(i - 1, j),
    pj: isRoad(i, j) && isRoad(i, j + 1),
    mj: isRoad(i, j) && isRoad(i, j - 1),
  });
  const inside = (i: number, j: number) => near.has(K(i, j));
  const roads: [number, number][] = pieces.filter((p) => p.kind === "strasse").map((p) => [p.i, p.j]);
  const byTopic = new Map(data.topics.map((t) => [t.id, t]));
  const lots: Lot[] = [];
  let station: Lot | null = null;
  let pad: Lot | null = null;
  for (const p of pieces) {
    if (p.kind === "strasse") continue;
    const def = defOf(p.kind);
    if (!def) continue;
    const l: Lot = { i: p.i, j: p.j, road: roads[0] ?? [p.i, p.j], tier: 4, h: 0, seed: hash(p.i * 977 + p.j), piece: p, def };
    if (p.topic_id) l.topic = byTopic.get(p.topic_id);
    const dr = def.draw;
    if (dr.as === "building") {
      l.line = def.role === "polizei" && p.stage >= 4 ? "polizei_hd" : dr.line;
      l.stage = Math.max(0, Math.min(4, p.stage));
    } else if (dr.as === "fixed") {
      l.line = dr.sprite;
      l.stage = 4;
    } else if (dr.as === "special") l.special = dr.special;
    if (def.role === "feuerwache") station = l;
    if (dr.as === "special" && dr.special === "landeplatz") pad = l;
    let bd = 1e9;
    for (const r of roads) {
      const d = Math.abs(r[0] - l.i) + Math.abs(r[1] - l.j);
      if (d < bd) (bd = d), (l.road = r);
    }
    lots.push(l);
  }
  let sources = roads.filter(([i, j]) => {
    const a = arms(i, j);
    return !a.mi && !a.mj;
  });
  if (!sources.length && roads.length) sources = [roads[0]];
  let minX = 1e9,
    maxX = -1e9,
    minY = 1e9,
    maxY = -1e9,
    G = 4,
    si = 0,
    sj = 0;
  for (const p of pieces) {
    minX = Math.min(minX, ((p.i - p.j - 2) * TW) / 2);
    maxX = Math.max(maxX, ((p.i - p.j + 2) * TW) / 2);
    minY = Math.min(minY, ((p.i + p.j - 2) * TH) / 2);
    maxY = Math.max(maxY, ((p.i + p.j + 4) * TH) / 2);
    G = Math.max(G, p.i + 3, p.j + 3);
    si += p.i + 0.5;
    sj += p.j + 0.5;
  }
  if (!pieces.length) (minX = -200), (maxX = 200), (minY = 1200), (maxY = 1400);
  const n = Math.max(1, pieces.length);
  let policeScore = 0;
  let powerScore = 0;
  for (const t of data.topics) {
    const txt = `${t.name} ${t.titles ?? ""}`;
    if (POLICE.test(txt)) policeScore += 1 + t.done_count;
    if (POWER.test(txt)) powerScore += 1 + t.done_count;
  }
  const helped = data.extra.helped;
  const hasPolice = lots.some((l) => l.def?.role === "polizei");
  return {
    G,
    lots,
    isRoad,
    arms,
    inside,
    bounds: { minX, maxX, minY, maxY },
    roads,
    sources,
    box: { i1: G, j1: G },
    station,
    pad,
    center: [si / n, sj / n],
    policeScore: hasPolice ? Math.max(1, policeScore) : 0,
    police: { floors: 1 + Math.min(4, Math.floor(policeScore / 6)), officers: hasPolice ? Math.min(6, 1 + Math.floor(policeScore / 5)) : 0 },
    power: { chimneys: 1 + Math.min(3, Math.floor(powerScore / 8)) },
    post: { letters: helped, postmen: lots.some((l) => l.def?.role === "post") ? 1 + Math.min(2, Math.floor(helped / 12)) : 0 },
    plan: true,
  };
}

const PARKS = ["park_teich", "park_brunnen", "park_pavillon", "park_spielplatz", "park_cafe", "park_wiese", "park_sport", "park_tor"];
const CONIFERS = ["wbaum1", "wbaum3", "wbaum7", "wbaum9", "wbaum11", "wbaum15"];
const LEAFY = ["wbaum0", "wbaum2", "wbaum4", "wbaum5", "wbaum6", "wbaum8", "wbaum10", "wbaum12", "wbaum13", "wbaum14"];
const FLOWERS = ["blume_loewenzahn", "blume_margerite", "blume_mohn", "blume_lupine", "blume_bunt", "blume_graeser", "blume_huegel", "blume_kornblume"];
const CROPS: [string, number][] = [
  ["acker_weizen", 0.3],
  ["acker_gepfluegt", 0.42],
  ["acker_saat", 0.52],
  ["acker_keimling", 0.62],
  ["acker_kohl", 0.72],
  ["acker_kuerbis", 0.8],
  ["acker_beeren", 0.9],
  ["acker_wein", 1.01],
];
const FOREST = ["natur_nadelwald", "natur_laubwald", "natur_mischwald"];
const CROP_NAMES = CROPS.map((c) => c[0]);
/** Fertige Land-Kacheln je Stadt (damit Nachbarn nicht jedes Bild neu gewürfelt werden) */
type LandTile = { name: string | null; trees: number; flip: boolean; conifer: number; h: number };
const landCache = new WeakMap<object, Map<number, LandTile>>();
const fieldCache = new WeakMap<object, Map<number, string | null>>();
const NATURE = ["natur_laubwald", "natur_wiese", "natur_nadelwald", "natur_mischwald", "natur_eiche", "natur_obst", "natur_hecken", "natur_waldrand"];

/* ---------------- Farben ---------------- */

const C = {
  ground: "#93b75e",
  field: "#9ab961",
  lot: "#a3c46a",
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
  kind: "walker" | "police" | "postman" | "car" | "policecar";
  a: [number, number];
  b: [number, number];
  p: number;
  speed: number;
  off: number;
  color: string;
  rand: () => number;
  sp?: string;
  /** Fahrzeuge fahren nur nach vorne (+i/+j) und tauchen oben neu auf */
  drive?: boolean;
  fade?: number;
}

interface Truck {
  path: [number, number][];
  k: number;
  p: number;
  phase: "hin" | "loeschen" | "weg" | "warten";
  timer: number;
  target: Lot;
  fade: number;
}

function bfs(isRoad: (i: number, j: number) => boolean, G: number, s: [number, number], g: [number, number], forward = false) {
  const key = (i: number, j: number) => i * 4096 + j;
  const prev = new Map<number, number>();
  const qq: [number, number][] = [s];
  prev.set(key(...s), -1);
  while (qq.length) {
    const [i, j] = qq.shift()!;
    if (i === g[0] && j === g[1]) break;
    for (const [di, dj] of forward
      ? [
          [1, 0],
          [0, 1],
        ]
      : [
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

function neighbors(w: World, [i, j]: [number, number], forward = false) {
  const a = w.arms(i, j);
  const out: [number, number][] = [];
  if (a.pi) out.push([i + 1, j]);
  if (a.pj) out.push([i, j + 1]);
  if (forward) return out;
  if (a.mi) out.push([i - 1, j]);
  if (a.mj) out.push([i, j - 1]);
  return out.filter(([x, y]) => w.inside(x, y));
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

function preload(l: Lot) {
  if (l.line) sprite(l.line.endsWith("_hd") ? l.line : `${l.line}_${l.stage ?? 4}`);
  const dr = l.def?.draw;
  if (dr && "sprite" in dr) sprite(dr.sprite);
}

type Mode = "auto" | "tag" | "nacht";

/** Bedienung im Stadt-Builder */
export interface BuilderControls {
  /** gewähltes Teil zum Platzieren, oder ein Teil, das gerade verschoben wird */
  tool: { def: PieceDef; stage: number; flip: boolean; moveId?: number } | null;
  canPlace: (i: number, j: number) => boolean;
  onTile: (i: number, j: number) => void;
  onPiece: (id: number | null, x: number, y: number) => void;
  onCancel: () => void;
  selectedId: number | null;
}

/** Straßen und Bäume malt man durch Ziehen */
const paints = (d: PieceDef | undefined) => !!d && (d.draw.as === "road" || d.draw.as === "tree" || d.draw.as === "tile" && d.group === "natur");

export function LiveCity({
  data,
  perStone,
  height = 500,
  focusId,
  onPick,
  plan,
  fill,
  builder,
  insetBottom,
}: {
  data: CityInput;
  perStone: number;
  height?: number;
  focusId?: number | null;
  onPick?: (topicId: number) => void;
  /** selbst gebaute Stadt statt automatischer */
  plan?: CityPiece[];
  /** füllt die Höhe des Elternelements */
  fill?: boolean;
  builder?: BuilderControls;
  /** so viel Platz unten freihalten (Baukasten liegt darüber) */
  insetBottom?: number;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<Mode>("auto");
  const [hover, setHover] = useState<{ lot: Lot; x: number; y: number } | null>(null);
  const world = useMemo(() => (plan ? buildPlanWorld(plan, data) : buildWorld(data, perStone)), [data, perStone, plan]);
  const bref = useRef(builder);
  bref.current = builder;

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
    heli: { phase: "park" as "park" | "hoch" | "flug" | "runter", timer: 20, u: 0 },
    focusId: null as number | null,
    mode: "auto" as Mode,
    everFitted: false,
    ghost: null as { i: number; j: number } | null,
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
    if (!roads.length) {
      s.movers = [];
      s.trucks = [];
      for (const l of world.lots) preload(l);
      if (!world.plan || !s.everFitted) s.fitted = false;
      return;
    }
    const mk = (kind: Mover["kind"], color: string, speed: number, off: number): Mover => {
      const a = pick();
      const ns = neighbors(world, a);
      return { kind, a, b: ns[Math.floor(r() * ns.length)] ?? a, p: r(), speed, off, color, rand: rng(r()) };
    };
    const movers: Mover[] = [];
    const walkers = 5 + Math.min(22, Math.round(data.extra.helped * 0.6 + data.topics.length * 0.25));
    const coats = ["#8a6f5a", "#6b7f8e", "#a0897a", "#7d8a6a", "#9a7084", "#c4b49a", "#5d6670"];
    const folks = ["aerztin", "geschaeftsfrau", "opa", "mutter", "joggerin", "koch", "student", "touristin", "hundefuehrer", "gaertner", "strassenreiniger", "pflegerin", "manager", "skater", "kellnerin", "radfahrer", "kind", "lehrerin", "mechaniker", "shopperin", "musiker", "fotograf", "maler", "oma"];
    for (let k = 0; k < walkers; k++) {
      const m = mk("walker", coats[k % coats.length], 0.35 + r() * 0.2, r() < 0.5 ? 0.4 : -0.4);
      m.sp = "p_" + folks[(k * 7 + 3) % folks.length];
      if (m.sp === "p_joggerin" || m.sp === "p_radfahrer" || m.sp === "p_skater") m.speed *= 1.8;
      movers.push(m);
    }
    for (let k = 0; k < world.police.officers; k++) movers.push({ ...mk("police", "#2f4466", 0.4, r() < 0.5 ? 0.4 : -0.4), sp: "p_polizist" });
    for (let k = 0; k < world.post.postmen; k++) movers.push({ ...mk("postman", "#d4ad4f", 0.45, 0.4), sp: "p_postbote" });
    // Fahrzeuge: wenige, gemütlich, immer in Fahrtrichtung
    const drv = (kind: Mover["kind"], color: string, speed: number, sp?: string): Mover => {
      const a = pick();
      const ns = neighbors(world, a, true);
      return { kind, a, b: ns[Math.floor(r() * ns.length)] ?? a, p: r(), speed, off: 0.17, color, rand: rng(r()), sp, drive: true, fade: 1 };
    };
    const cars = 1 + Math.min(4, Math.round(data.extra.recent / 4));
    const paint = ["#8b5e52", "#5f7186", "#c9c1b0", "#6c7b5e", "#3f4248", "#a38152"];
    const models = ["auto_rot", "auto_blau", "auto_gelb", "auto_orange", "auto_weiss"];
    for (let k = 0; k < cars; k++) movers.push(drv("car", paint[k % paint.length], 0.32 + r() * 0.14, models[(k * 2) % models.length]));
    movers.push(drv("car", "#3f8fa0", 0.26, "bus"));
    const patrols = world.policeScore > 0 ? 1 : 0;
    for (let k = 0; k < patrols; k++) movers.push(drv("policecar", "#3d6db0", 0.4));
    // Bilder vorladen
    for (const n of ["strasse_gerade", "strasse2_gerade", "strasse2_kreuzung", "strasse2_tkreuzung", "strasse2_kurve", ...PARKS, ...NATURE, ...CONIFERS, ...LEAFY, ...FLOWERS, ...CROPS.map((c) => c[0]), "baum", "bank", "bank2", "blumenkasten", "muell", "laterne_alt", "p_bauarbeiter"]) sprite(n);
    for (const m of movers) if (m.sp) sprite(m.sp);
    for (const n of ["polizeiauto", "heli", "feuerwehrauto"]) sprite(n, false);
    for (const l of world.lots) preload(l);
    s.movers = movers;

    const burning = world.lots.filter((l) => l.topic && l.topic.overdue > 0).sort((a, b) => b.topic!.overdue - a.topic!.overdue);
    const station = world.station;
    s.trucks = (station ? burning.slice(0, 3) : []).map((target, n) => ({
      path: (() => {
        const fw = bfs(world.isRoad, world.G, station!.road, target.road, true);
        return fw.length > 1 || (fw[0][0] === target.road[0] && fw[0][1] === target.road[1]) ? fw : bfs(world.isRoad, world.G, station!.road, target.road);
      })(),
      fade: 1,
      k: 0,
      p: 0,
      phase: "warten" as const,
      timer: 1 + n * 3,
      target,
    }));
    // In der selbst gebauten Stadt bleibt die Ansicht stehen, wenn du etwas baust
    if (!world.plan || !s.everFitted) s.fitted = false;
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
      const b = world.bounds;
      const top = 95;
      const H = s.H - (insetBottom ?? 0);
      s.z = Math.min(1.9, Math.min((s.W - 40) / (b.maxX - b.minX), (H - 40) / (b.maxY - b.minY + top)));
      s.ox = s.W / 2 - (s.z * (b.minX + b.maxX)) / 2;
      s.oy = H / 2 - (s.z * (b.minY - top + b.maxY)) / 2;
      s.fitted = true;
      s.everFitted = true;
    };

    const ro = new ResizeObserver(() => {
      const W = wrap.current!.clientWidth;
      const H = fill ? wrap.current!.clientHeight : height;
      s.W = W;
      s.H = H;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = W + "px";
      canvas.style.height = H + "px";
      if (!world.plan || !s.everFitted) fit();
    });
    ro.observe(wrap.current!);

    const step = (dt: number) => {
      for (const m of s.movers) {
        m.p += m.speed * dt;
        if (m.drive) {
          // langsam einblenden; draußen auf dem Land ausblenden und oben neu starten
          const out = !world.inside(m.a[0], m.a[1]) || !world.inside(m.b[0], m.b[1]) || !world.isRoad(m.b[0], m.b[1]);
          m.fade = Math.max(0, Math.min(1, (m.fade ?? 1) + (out ? -1.2 : 0.8) * dt));
          if (out && m.fade <= 0) {
            const src = world.sources[Math.floor(m.rand() * world.sources.length)] ?? world.roads[0];
            const ns = neighbors(world, src, true);
            m.a = src;
            m.b = ns[Math.floor(m.rand() * ns.length)] ?? src;
            m.p = 0;
            continue;
          }
        }
        while (m.p >= 1) {
          m.p -= 1;
          const ns = m.drive ? neighbors(world, m.b, true) : neighbors(world, m.b).filter((n) => !(n[0] === m.a[0] && n[1] === m.a[1]));
          const nx = ns.length ? ns[Math.floor(m.rand() * ns.length)] : m.drive ? [m.b[0] + (m.b[0] - m.a[0]), m.b[1] + (m.b[1] - m.a[1])] as [number, number] : m.a;
          m.a = m.b;
          m.b = nx;
        }
      }
      // Hubschrauber: steht meist auf dem Landeplatz, fliegt nur selten eine Runde
      const hl = s.heli;
      hl.timer -= dt;
      if (hl.phase === "flug") hl.u = Math.min(1, hl.u + dt / 24);
      if (hl.timer <= 0) {
        if (hl.phase === "park") (hl.phase = "hoch"), (hl.timer = 3), (hl.u = 0);
        else if (hl.phase === "hoch") (hl.phase = "flug"), (hl.timer = 24);
        else if (hl.phase === "flug") (hl.phase = "runter"), (hl.timer = 3), (hl.u = 1);
        else (hl.phase = "park"), (hl.timer = 90 + Math.random() * 120);
      }
      for (const tr of s.trucks) {
        if (tr.phase === "weg") {
          tr.fade -= dt;
          if (tr.fade <= 0) {
            tr.phase = "warten";
            tr.k = 0;
            tr.p = 0;
            tr.timer = 6;
          }
          continue;
        }
        if (tr.phase === "hin") {
          tr.p += 0.9 * dt;
          while (tr.p >= 1) {
            tr.p -= 1;
            tr.k++;
            if (tr.k >= tr.path.length - 1) {
              tr.k = tr.path.length - 1;
              tr.p = 0;
              tr.phase = "loeschen";
              tr.timer = 9;
              break;
            }
          }
        } else {
          tr.timer -= dt;
          if (tr.timer <= 0) {
            if (tr.phase === "loeschen") {
              // fährt zurück zur Wache: kurz ausblenden statt rückwärts zu fahren
              tr.phase = "weg";
              tr.fade = 1;
            } else {
              tr.k = 0;
              tr.p = 0;
              tr.fade = 1;
              tr.phase = tr.path.length < 2 ? "loeschen" : "hin";
            }
          }
        }
      }
    };

    const blit = (sp: Sprite, x: number, y: number, ax: number, ay: number, w: number, h: number, dark: number, flip = false) => {
      ctx.save();
      ctx.translate(x, y);
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(sp.day, -ax, -ay, w, h);
      if (dark > 0.02 && sp.night.complete && sp.night.naturalWidth) {
        ctx.globalAlpha *= dark;
        ctx.drawImage(sp.night, -ax, -ay, w, h);
      }
      ctx.restore();
    };
    const tile = (sp: Sprite, i: number, j: number, dark: number, flip: boolean, grow = 1.02) => {
      const m = sp.m;
      const k = (TW * grow) / m.pw!;
      const [x, y] = P(i + 0.5, j + 0.5);
      blit(sp, x, y, m.cx! * k, m.py! * k, m.w * k, m.h * k, dark, flip);
    };
    let curDark = 0;
    const building = (sp: Sprite, i: number, j: number, flip = false) => {
      const m = sp.m;
      const k = (TW * 0.98) / m.pw!;
      const [x, y] = P(i + 0.5, j + 0.5);
      blit(sp, x, y, m.cx! * k, m.py! * k, m.w * k, m.h * k, curDark, flip);
      const x0 = x - m.cx! * k;
      const y0 = y - m.py! * k;
      return { top: m.py! * k, x0, x1: x0 + m.w * k, y0, y1: y0 + m.h * k };
    };
    /** Deko: Breite in Kachelbreiten, Fußpunkt bei (fi, fj) */
    const deco = (name: string, fi: number, fj: number, width: number, flip = false) => {
      const sp = sprite(name);
      if (!ready(sp)) return;
      const k = (width * TW) / sp!.m.w;
      const [x, y] = P(fi, fj);
      blit(sp!, x, y, (sp!.m.w * k) / 2, sp!.m.h * k * 0.94, sp!.m.w * k, sp!.m.h * k, curDark, flip);
    };
    /** Einzelner Baum aus Leanders Baumbildern, Fuß bei (fi, fj), Höhe in Kachelbreiten */
    const single = (name: string, fi: number, fj: number, height: number, flip: boolean) => {
      const sp = sprite(name);
      if (!ready(sp)) return;
      const k = (height * TW) / sp!.m.h;
      const [x, y] = P(fi, fj);
      blit(sp!, x, y, (sp!.m.w * k) / 2, sp!.m.h * k * 0.96, sp!.m.w * k, sp!.m.h * k, curDark, flip);
    };
    /** liegt Stadt (oder Straße in der Stadt) im Umkreis von r Kacheln? */
    const cityWithin = (i: number, j: number, r: number) => {
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (world.inside(i + a, j + b)) return true;
      return false;
    };
    /** weiches Rauschen für Waldstücke */
    const noise = (x: number, y: number) => {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const fx = x - xi;
      const fy = y - yi;
      const sm = (v: number) => v * v * (3 - 2 * v);
      const h = (a: number, b: number) => hash(a * 374761 + b * 668265 + 7);
      const top = h(xi, yi) + (h(xi + 1, yi) - h(xi, yi)) * sm(fx);
      const bot = h(xi, yi + 1) + (h(xi + 1, yi + 1) - h(xi, yi + 1)) * sm(fx);
      return top + (bot - top) * sm(fy);
    };
    /* ---- Regeln fürs Land rund um die Stadt ----
       Äcker: nur in ganzen Höfen (6x4 Kacheln, vier Felder à 3x2), mit Abstand zur Stadt und nicht im Wald.
              Jedes Feld hat eine Frucht, Nachbarfelder nie dieselbe.
       Wald:  wo das Waldrauschen hoch ist. Waldkacheln und Baumgruppen, Waldrand außen herum.
       Wiese: Blumenwiesen nur als zusammenhängende Flecken (eigene Blumenauswahl je Flecken),
              sonst Gras mit einzelnen Bäumen, Eichen, Obstbäumen und Hecken.
       Überall: zwei gleiche Kacheln liegen nie nebeneinander (auch nicht schräg). */
    const lc = landCache.get(world) ?? new Map<number, LandTile>();
    landCache.set(world, lc);
    const fc = fieldCache.get(world) ?? new Map<number, string | null>();
    fieldCache.set(world, fc);
    const pickFrom = (opts: string[], seed: number, avoid: (string | null)[]) => {
      const free = opts.filter((o) => !avoid.includes(o));
      return free.length ? free[Math.floor(seed * free.length) % free.length] : null;
    };
    const isFarm = (ci: number, cj: number) => {
      if (noise(ci / 2.2 + 90, cj / 2.2 + 33) < 0.6) return false;
      const i0 = ci * 6, j0 = cj * 4;
      if (noise((i0 + 3) / 6, (j0 + 2) / 6) > 0.6) return false; // Wald hat Vorrang
      for (let a = -3; a <= 9; a++) for (let b = -3; b <= 7; b++) if (world.inside(i0 + a, j0 + b) || world.isRoad(i0 + a, j0 + b)) return false;
      return true;
    };
    const fieldCrop = (fi: number, fj: number): string | null => {
      const k = fi * 8192 + fj;
      if (fc.has(k)) return fc.get(k)!;
      let crop: string | null = null;
      if (isFarm(Math.floor(fi / 2), Math.floor(fj / 2))) {
        crop = pickFrom(CROP_NAMES, hash(fi * 131 + fj * 71 + 5), [fieldCrop(fi - 1, fj), fieldCrop(fi, fj - 1), fieldCrop(fi - 1, fj - 1), fieldCrop(fi - 1, fj + 1)]);
      }
      fc.set(k, crop);
      return crop;
    };
    const landAt = (i: number, j: number): LandTile => {
      const k = i * 8192 + j;
      const hit = lc.get(k);
      if (hit) return hit;
      const h = hash(i * 7919 + j * 104729);
      const conifer = noise(i / 9 + 40, j / 9 + 17);
      const t: LandTile = { name: null, trees: 0, flip: h < 0.5, conifer, h };
      lc.set(k, t); // vorläufig, falls sich Nachbarn gegenseitig fragen
      if (world.inside(i, j) || world.isRoad(i, j)) return t;
      const earlier = () => [landAt(i - 1, j).name, landAt(i, j - 1).name, landAt(i - 1, j - 1).name, landAt(i - 1, j + 1).name];
      const crop = fieldCrop(Math.floor(i / 3), Math.floor(j / 2));
      if (crop) {
        t.name = crop;
        t.flip = hash(Math.floor(i / 3) * 17 + Math.floor(j / 2) * 29) < 0.5; // ganzes Feld gleich ausgerichtet
        return t;
      }
      const nearCity = cityWithin(i, j, 1);
      const wood = noise(i / 6, j / 6);
      const meadow = noise(i / 5 + 7, j / 5 + 3);
      const h2 = hash(i * 3571 + j * 2953 + 11);
      if (nearCity) {
        if (h < 0.14) t.name = pickFrom(["natur_hecken", "natur_obst"], h2, earlier());
        else t.trees = h < 0.55 ? 1 : 0;
      } else if (wood > 0.64) {
        if (h < 0.45) t.name = pickFrom(FOREST, conifer < 0.4 ? h2 * 0.5 : 0.5 + h2 * 0.5, earlier());
        if (!t.name) t.trees = 3 + (Math.floor(h * 10) % 2);
      } else if (wood > 0.56) {
        if (h < 0.3) t.name = pickFrom(["natur_waldrand", "natur_eiche"], h2 * 0.7, earlier());
        if (!t.name) t.trees = 2;
      } else if (meadow > 0.6) {
        // Blumenwiese: jeder Flecken hat seine 4 Blumen, gemischt
        const ps = Math.floor(hash(Math.floor(i / 9) * 61 + Math.floor(j / 9) * 37) * FLOWERS.length);
        const palette = [0, 1, 2, 3].map((n) => FLOWERS[(ps + n * 3) % FLOWERS.length]);
        const av = earlier();
        if (meadow > 0.64 || h < 0.5) t.name = pickFrom(palette, h2, av) ?? pickFrom(FLOWERS, h2, av);
        if (!t.name && h > 0.85) t.trees = 1;
      } else {
        if (h < 0.07) t.name = pickFrom(["natur_eiche", "natur_obst", "natur_hecken", "natur_wiese"], h2, earlier());
        else t.trees = h < 0.3 ? 1 : h < 0.36 ? 2 : 0;
      }
      return t;
    };
    const useSprites = () => ready(sprite("strasse2_gerade")) && ready(sprite("strasse2_kreuzung"));

    const draw = () => {
      const dark = s.mode === "tag" ? 0 : s.mode === "nacht" ? 1 : darknessAt(new Date());
      const accent = getComputedStyle(document.documentElement).getPropertyValue("--acc").trim() || "#d97757";
      curDark = dark;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      // Wiese bis zum Rand: die Stadt liegt im Land, nicht in der Luft
      ctx.fillStyle = mix(C.field, 1, dark);
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr * s.z, 0, 0, dpr * s.z, dpr * s.ox, dpr * s.oy);
      // sichtbarer Kachelbereich
      let vi0 = 1e9,
        vi1 = -1e9,
        vj0 = 1e9,
        vj1 = -1e9;
      for (const [px, py] of [
        [0, 0],
        [s.W, 0],
        [0, s.H],
        [s.W, s.H],
      ]) {
        const wx = (px - s.ox) / s.z;
        const wy = (py - s.oy) / s.z;
        const ii = wy / TH + wx / TW;
        const jj = wy / TH - wx / TW;
        vi0 = Math.min(vi0, ii);
        vi1 = Math.max(vi1, ii);
        vj0 = Math.min(vj0, jj);
        vj1 = Math.max(vj1, jj);
      }
      vi0 = Math.floor(vi0) - 2;
      vj0 = Math.floor(vj0) - 2;
      vi1 = Math.ceil(vi1) + 4;
      vj1 = Math.ceil(vj1) + 4;
      const land: [number, number, number, string][] = [];

      // Boden: Erdkante unten, dann Kacheln von hinten nach vorne
      const gfx = useSprites();
      const lotAt = new Map<number, Lot>();
      for (const l of world.lots) lotAt.set(l.i * 4096 + l.j, l);
      for (let sum = vi0 + vj0; sum <= vi1 + vj1; sum++)
        for (let i = Math.max(vi0, sum - vj1); i <= Math.min(vi1, sum - vj0); i++) {
          const j = sum - i;
          const d: [number, number][] = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)];
          if (world.isRoad(i, j)) {
            const a = world.arms(i, j);
            const n = +a.pi + +a.mi + +a.pj + +a.mj;
            let name = "strasse2_kreuzung";
            let flip = false;
            if (n === 4) name = "strasse2_kreuzung";
            else if (n === 3) {
              // Bilder gibt es nur für "fehlt +j" (gespiegelt: "fehlt +i"), sonst Kreuzung
              if (a.mi && a.mj) {
                name = "strasse2_tkreuzung";
                flip = !a.pi;
              }
            } else if (a.pi && a.pj) name = "strasse2_kurve";
            else if (n === 2 && !((a.pi && a.mi) || (a.pj && a.mj))) name = "strasse2_kreuzung"; // Kurve ohne eigenes Bild
            else {
              // ab und zu ein Zebrastreifen, sonst glatte Straße
              name = hash(i * 31 + j * 17) < 0.08 ? "strasse_gerade" : "strasse2_gerade";
              flip = !(a.pi || a.mi); // Bild läuft entlang i
            }
            const sp = gfx ? sprite(name) : null;
            if (sp && ready(sp)) tile(sp, i, j, dark, flip);
            else poly(ctx, d, mix(C.road, 1, dark));
          } else if (world.inside(i, j)) {
            const l = lotAt.get(i * 4096 + j);
            const col = world.plan ? (l?.special === "platz" ? C.plaza : C.field) : !l ? C.grass : l.special === "platz" ? C.plaza : l.topic || l.special || l.piece ? C.lot : l.seed < 0.5 ? C.grass : C.grass2;
            poly(ctx, d, mix(col, 1, dark), world.plan ? undefined : mix(C.ground, 1, dark));
          } else {
            // Land rundum nach Regeln (siehe landAt)
            const t = landAt(i, j);
            const name = t.name;
            const trees = t.trees;
            const flipT = t.flip;
            const h = t.h;
            const conifer = t.conifer;
            if (name) {
              const sp = gfx ? sprite(name) : null;
              if (sp && ready(sp)) land.push([i, j, flipT ? 0.25 : 0.75, name]);
            } else if (trees) land.push([i, j, h, "baeume:" + trees + ":" + conifer.toFixed(3)]);
          }
        }

      // Lichtkegel der Laternen
      if (dark > 0.2) {
        ctx.globalCompositeOperation = "lighter";
        for (const [i, j] of world.roads) {
          const [x, y] = P(i + 0.5, j + 0.5);
          const g = ctx.createRadialGradient(x, y, 0, x, y, 30);
          g.addColorStop(0, `rgba(255,200,120,${0.16 * dark})`);
          g.addColorStop(1, "rgba(255,200,120,0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(x, y, 30, 15, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = "source-over";
      }

      // Alles mit Tiefe sammeln
      const items: { d: number; f: () => void }[] = [];

      for (const l of world.lots) items.push({ d: l.i + l.j + 1, f: () => drawLot(l) });
      for (const [i, j, h, name] of land)
        items.push({
          d: i + j + 0.9,
          f: () => {
            if (name.startsWith("baeume:")) {
              const [, n, cf] = name.split(":");
              const r = rng(h + 0.31);
              const con = Number(cf);
              for (let k = 0; k < Number(n); k++) {
                // Nadelbäume, wo der Wald dunkel ist, sonst Laubbäume
                const pool = r() < con ? CONIFERS : LEAFY;
                single(pool[Math.floor(r() * pool.length)], i + 0.2 + r() * 0.6, j + 0.2 + r() * 0.6, 0.4 + r() * 0.2, r() < 0.5);
              }
              return;
            }
            const sp = sprite(name);
            if (ready(sp)) tile(sp!, i, j, dark, h < 0.5, 1.05);
          },
        });
      if (!gfx)
      for (const [i, j] of world.roads.filter(([a, b]) => world.arms(a, b).pi && world.arms(a, b).pj))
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
            const di0 = m.b[0] - m.a[0];
            const dj0 = m.b[1] - m.a[1];
            const ps = gfx && m.sp ? sprite(m.sp) : null;
            ctx.globalAlpha = m.drive ? (m.fade ?? 1) : 1;
            if (ps && ready(ps) && m.kind !== "policecar") {
              // Fahrzeugbilder zeigen nach rechts unten (+i); entlang j gespiegelt
              const flip = m.drive ? dj0 !== 0 : di0 - dj0 < 0;
              if (m.kind === "car") {
                const k = ((m.sp === "bus" ? 0.46 : 0.28) * TW) / ps.m.w;
                blit(ps, x, y, (ps.m.w * k) / 2, ps.m.h * k * 0.78, ps.m.w * k, ps.m.h * k, dark * 0.6, flip);
                if (dark > 0.35) {
                  ctx.fillStyle = "rgba(255,236,170,0.9)";
                  ctx.beginPath();
                  ctx.arc(x + (flip ? -1 : 1) * ps.m.w * k * 0.38, y - ps.m.h * k * 0.2, 1.3, 0, Math.PI * 2);
                  ctx.fill();
                }
              } else {
                const k = (0.21 * TW) / ps.m.h;
                const bob = Math.abs(Math.sin(t * 8 + m.off * 13 + m.speed * 20)) * 0.8;
                blit(ps, x, y - bob, (ps.m.w * k) / 2, ps.m.h * k * 0.95, ps.m.w * k, ps.m.h * k, dark * 0.6, flip);
              }
            } else if (m.kind === "policecar") {
              const sp = sprite("polizeiauto", false);
              const di = m.b[0] - m.a[0];
              const dj = m.b[1] - m.a[1];
              if (ready(sp)) {
                const k = (0.3 * TW) / sp!.m.w;
                blit(sp!, x, y, (sp!.m.w * k) / 2, sp!.m.h * k * 0.8, sp!.m.w * k, sp!.m.h * k, 0, dj !== 0 && di === 0);
                if (dark > 0.3 || Math.sin(t * 10) > 0.3) {
                  ctx.fillStyle = Math.sin(t * 12) > 0 ? "rgba(90,160,255,0.9)" : "rgba(255,80,80,0.9)";
                  ctx.beginPath();
                  ctx.arc(x, y - sp!.m.h * k * 0.62, 1.6, 0, Math.PI * 2);
                  ctx.fill();
                }
              } else car(ctx, fi, fj, [di, dj], m.color, dark, t, "police");
            } else if (m.kind === "car") {
              if (!gfx) car(ctx, fi, fj, [m.b[0] - m.a[0], m.b[1] - m.a[1]], m.color, dark, t);
            } else if (false) car(ctx, fi, fj, [m.b[0] - m.a[0], m.b[1] - m.a[1]], m.color, dark, t);
            else person(ctx, x, y, m.color, t, m.off + m.speed, dark, m.kind === "police" ? "#1d2a40" : m.kind === "postman" ? "#8a6a2a" : undefined);
            ctx.globalAlpha = 1;
          },
        });
      }

      if (world.pad) {
        const hs = sprite("heli", false);
        if (ready(hs)) {
          const hl = s.heli;
          const pad = world.pad;
          const pi0 = pad.i + 0.5;
          const pj0 = pad.j + 0.5;
          // Runde: Kreis, der am Landeplatz beginnt und endet, über die Stadt
          const R = 3.2;
          const vi = world.center[0] - pi0;
          const vj = world.center[1] - pj0;
          const vl = Math.hypot(vi, vj) || 1;
          const ci = pi0 + (vi / vl) * R;
          const cj = pj0 + (vj / vl) * R;
          const th0 = Math.atan2(pj0 - cj, pi0 - ci);
          const at = (u: number): [number, number] => [ci + R * Math.cos(th0 + u * Math.PI * 2), cj + R * Math.sin(th0 + u * Math.PI * 2)];
          const [hi, hj] = hl.phase === "flug" ? at(hl.u) : [pi0, pj0];
          const alt = hl.phase === "park" ? 0 : hl.phase === "hoch" ? 70 * (1 - hl.timer / 3) : hl.phase === "runter" ? 70 * (hl.timer / 3) : 70;
          const [ax] = P(...at(Math.min(1, hl.u + 0.01)));
          const [bx] = P(...at(hl.u));
          const vx = hl.phase === "flug" ? ax - bx : -1;
          items.push({
            d: alt > 4 ? 1e6 : pad.i + pad.j + 1.2,
            f: () => {
              const [gx, gy] = P(hi, hj);
              ctx.fillStyle = `rgba(40,30,60,${alt > 0 ? 0.18 : 0.28})`;
              ctx.beginPath();
              ctx.ellipse(gx, gy, 9 - alt * 0.03, 4 - alt * 0.012, 0, 0, Math.PI * 2);
              ctx.fill();
              const k = (0.5 * TW) / hs!.m.w;
              const bob = alt > 0 ? Math.sin(t * 2) * 1.5 : 0;
              ctx.filter = dark > 0.05 ? `brightness(${1 - dark * 0.55}) saturate(${1 - dark * 0.3})` : "none";
              blit(hs!, gx, gy - alt + bob, (hs!.m.w * k) / 2, hs!.m.h * k * (alt > 0 ? 0.5 : 0.9), hs!.m.w * k, hs!.m.h * k, dark * 0.5, vx > 0);
              ctx.filter = "none";
            },
          });
        }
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
            ctx.globalAlpha = tr.phase === "weg" ? Math.max(0, tr.fade) : 1;
            const fs = gfx ? sprite("feuerwehrauto") : null;
            if (fs && ready(fs)) {
              const [x, y] = P(fi, fj);
              const k = (0.42 * TW) / fs.m.w;
              blit(fs, x, y, (fs.m.w * k) / 2, fs.m.h * k * 0.8, fs.m.w * k, fs.m.h * k, dark * 0.5, dir[1] !== 0 && dir[0] === 0);
              if (tr.phase === "hin") {
                const on = Math.sin(t * 14) > 0;
                const g = ctx.createRadialGradient(x, y - fs.m.h * k * 0.75, 0, x, y - fs.m.h * k * 0.75, 16);
                g.addColorStop(0, on ? "rgba(90,160,255,0.55)" : "rgba(255,70,70,0.45)");
                g.addColorStop(1, "rgba(0,0,0,0)");
                ctx.fillStyle = g;
                ctx.fillRect(x - 16, y - fs.m.h * k * 0.75 - 16, 32, 32);
              }
            } else car(ctx, fi, fj, dir, C.red, dark, t, "truck");
            ctx.globalAlpha = 1;
            if (SHOW_FIRE && tr.phase === "loeschen") {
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

      // Vorschau beim Bauen: halb durchsichtig auf grünem (oder rotem) Feld
      const tool = bref.current?.tool;
      if (tool && s.ghost) {
        const { i, j } = s.ghost;
        const ok = bref.current!.canPlace(i, j);
        items.push({
          d: i + j + 1.05,
          f: () => {
            const dm: [number, number][] = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)];
            ctx.globalAlpha = 0.4;
            poly(ctx, dm, ok ? "#7ed67e" : "#e0604a");
            ctx.globalAlpha = 1;
            ctx.strokeStyle = ok ? "#b6f0b0" : "#ff9a8a";
            ctx.lineWidth = 1.5 / s.z;
            ctx.beginPath();
            dm.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
            ctx.closePath();
            ctx.stroke();
            if (!ok) return;
            ctx.globalAlpha = 0.72;
            const dr = tool.def.draw;
            if (dr.as === "building" || dr.as === "fixed") {
              const sp = sprite(dr.as === "fixed" ? dr.sprite : `${tool.def.role === "polizei" && tool.stage >= 4 ? "polizei_hd" : dr.line + "_" + tool.stage}`.replace("polizei_hd_4", "polizei_hd"));
              if (ready(sp)) building(sp!, i, j, tool.flip);
            } else if (dr.as === "tile") {
              const sp = sprite(dr.sprite);
              if (ready(sp)) tile(sp!, i, j, dark, tool.flip);
            } else if (dr.as === "tree") single(dr.sprite, i + 0.5, j + 0.5, 0.55, tool.flip);
            else if (dr.as === "deco") deco(dr.sprite, i + 0.5, j + 0.55, dr.width, tool.flip);
            else if (dr.as === "road") {
              const sp = sprite("strasse2_gerade");
              if (ready(sp)) tile(sp!, i, j, dark, false);
            }
            ctx.globalAlpha = 1;
          },
        });
      }

      items.sort((a, b) => a.d - b.d);
      for (const it of items) it.f();

      function drawPad(l: Lot) {
        const [x, y] = P(l.i + 0.5, l.j + 0.5);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(1, 0.5);
        ctx.fillStyle = mix("#8a8780", 1, dark);
        ctx.beginPath();
        ctx.arc(0, 0, TW * 0.36, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = mix("#e6c25a", 1, dark * 0.6);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, TW * 0.3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = mix("#f2eee4", 1, dark * 0.6);
        ctx.font = "bold 18px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("H", 0, 1);
        ctx.restore();
        if (dark > 0.3)
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2;
            ctx.fillStyle = Math.sin(t * 3 + k) > 0 ? "#ffd27a" : "#7a6a40";
            ctx.beginPath();
            ctx.arc(x + Math.cos(a) * TW * 0.36, y + Math.sin(a) * TW * 0.18, 1.2, 0, Math.PI * 2);
            ctx.fill();
          }
      }

      function drawPond(l: Lot) {
        const [x, y] = P(l.i + 0.5, l.j + 0.5);
        const r = rng(l.seed + 0.3);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(1, 0.5);
        ctx.rotate(r() * Math.PI);
        ctx.fillStyle = mix("#c9c0a8", 1, dark);
        ctx.beginPath();
        ctx.ellipse(0, 0, TW * 0.34, TW * 0.25, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = mix("#6fa6c4", 1, dark);
        ctx.beginPath();
        ctx.ellipse(0, 0, TW * 0.3, TW * 0.21, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = dark > 0.5 ? "rgba(255,230,170,0.15)" : "rgba(255,255,255,0.3)";
        ctx.beginPath();
        ctx.ellipse(-TW * 0.08 + Math.sin(t * 0.6) * 2, -TW * 0.05, TW * 0.08, TW * 0.03, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      function drawLotSprite(l: Lot, hl: boolean): boolean {
        if (l.piece) {
          const dm: [number, number][] = [P(l.i, l.j), P(l.i + 1, l.j), P(l.i + 1, l.j + 1), P(l.i, l.j + 1)];
          l.hull = dm;
          if (hl) {
            ctx.globalAlpha = 0.45;
            poly(ctx, dm, accent);
            ctx.globalAlpha = 1;
          }
          const dr = l.def!.draw;
          const fl = !!l.piece.flip;
          if (dr.as === "tile") {
            const sp = sprite(dr.sprite);
            if (ready(sp)) tile(sp!, l.i, l.j, dark, fl);
            return true;
          }
          if (dr.as === "tree") {
            single(dr.sprite, l.i + 0.5, l.j + 0.5, 0.55, fl);
            return true;
          }
          if (dr.as === "deco") {
            deco(dr.sprite, l.i + 0.5, l.j + 0.55, dr.width, fl);
            return true;
          }
        }
        if (!l.topic && !l.special && !l.piece) {
          const r = rng(l.seed);
          const inner = !world.isRoad(l.i + 1, l.j) && !world.isRoad(l.i - 1, l.j) && !world.isRoad(l.i, l.j + 1) && !world.isRoad(l.i, l.j - 1);
          // Park: eine der Park-Kacheln, das Tor nur an der Straße
          const pool = inner
            ? ["park_teich", "park_wiese", "park_pavillon", "park_spielplatz", "park_sport", "park_brunnen", "park_wiese", "park_teich", "park_cafe"]
            : ["park_wiese", "park_wiese", "park_tor", "park_spielplatz", "park_wiese", "park_sport"];
          const pk = sprite(pool[Math.floor(l.seed * 997) % pool.length]);
          if (ready(pk)) {
            tile(pk!, l.i, l.j, dark, l.seed > 0.5);
            return true;
          }
          void drawPond;
          deco("baum", l.i + 0.3 + r() * 0.15, l.j + 0.3 + r() * 0.1, 0.4);
          if (r() < 0.6) deco("bank", l.i + 0.68, l.j + 0.62, 0.3, r() < 0.5);
          if (r() < 0.5) deco(r() < 0.5 ? "blumenkasten" : "muell", l.i + 0.3, l.j + 0.8, 0.26, r() < 0.5);
          if (r() < 0.3) deco("baum", l.i + 0.78, l.j + 0.28, 0.34);
          return true;
        }
        if (l.special === "kraftwerk") return false;
        if (l.special === "platz") {
          drawSpecialArt(ctx, "platz", l, { dark, t, floors: 0, chimneys: 0, letters: 0, plain: true });
          deco("bank", l.i + 0.22, l.j + 0.62, 0.26);
          deco("bank2", l.i + 0.62, l.j + 0.22, 0.26, true);
          deco("blumenkasten", l.i + 0.8, l.j + 0.8, 0.26);
          deco("baum", l.i + 0.2, l.j + 0.2, 0.42);
          deco("laterne_alt", l.i + 0.85, l.j + 0.5, 0.1);
          return true;
        }
        if (!l.line) return false;
        const name = l.line.endsWith("_hd") ? l.line : `${l.line}_${l.stage ?? 4}`;
        const sp = sprite(name);
        if (!ready(sp)) return false;
        if (hl && (l.topic || l.piece)) {
          ctx.globalAlpha = 0.5;
          poly(ctx, [P(l.i, l.j), P(l.i + 1, l.j), P(l.i + 1, l.j + 1), P(l.i, l.j + 1)], accent);
          ctx.globalAlpha = 1;
        }
        const r = building(sp!, l.i, l.j, !!l.piece?.flip);
        if ((l.topic || l.piece) && (l.stage ?? 4) < 4) deco("p_bauarbeiter", l.i + 0.9, l.j + 0.75, 0.1, l.seed > 0.5);
        // gewidmetes Thema mit offenen Aufgaben: Kran dreht sich
        if (l.piece && l.topic && l.topic.open_count > 0) crane(ctx, l.i + 0.92, l.j + 0.08, Math.max(36, r.top * 0.8 + 26), t, l.seed, accent, dark);
        l.h = r.top * 0.8;
        const tp = l.topic;
        const cx = (r.x0 + r.x1) / 2;
        const [px] = P(l.i + 0.5, l.j + 0.5);
        if (tp && (tp.is_win || tp.task_win)) flag(ctx, px, r.y0 + 6, t, accent);
        if (SHOW_FIRE && tp && tp.overdue > 0) {
          const fy = r.y0 + (r.y1 - r.y0) * 0.14;
          smoke(ctx, px, fy - 6, t, dark > 0.5 ? "#55555a" : "#7a7670", 7);
          flames(ctx, px, fy + 2, t);
        }
        const pad = (r.x1 - r.x0) * 0.12;
        l.hull = [
          [r.x0 + pad, r.y0],
          [r.x1 - pad, r.y0],
          [r.x1 - pad, r.y1],
          [r.x0 + pad, r.y1],
        ];
        void cx;
        if (hl && (l.topic || l.piece)) {
          ctx.strokeStyle = accent;
          ctx.lineWidth = 2 / s.z;
          ctx.beginPath();
          const d = [P(l.i, l.j), P(l.i + 1, l.j), P(l.i + 1, l.j + 1), P(l.i, l.j + 1)];
          d.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
          ctx.closePath();
          ctx.stroke();
        }
        return true;
      }

      function drawLot(l: Lot) {
        if (l.special === "landeplatz") {
          if (l.piece) l.hull = [P(l.i, l.j), P(l.i + 1, l.j), P(l.i + 1, l.j + 1), P(l.i, l.j + 1)];
          return drawPad(l);
        }
        const m = 0.08;
        const i0 = l.i + m;
        const j0 = l.j + m;
        const i1 = l.i + 1 - m;
        const j1 = l.j + 1 - m;
        const hl = s.hoverLot === l || (s.focusId != null && l.topic?.id === s.focusId) || (!!l.piece && bref.current?.selectedId === l.piece.id);
        let top = 0;
        if (gfx && drawLotSprite(l, hl)) return;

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
          if (SHOW_FIRE && tp.overdue > 0) {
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
  }, [world, height, fill]);

  // Bedienung: Ziehen, Zoomen, Hover, Klick
  useEffect(() => {
    const canvas = cv.current!;
    const s = st.current;
    let drag: { x: number; y: number; ox: number; oy: number; moved: boolean; paint?: boolean; last?: number } | null = null;
    const tileAt = (wx: number, wy: number) => ({ i: Math.floor(wy / TH + wx / TW), j: Math.floor(wy / TH - wx / TW) });
    const toWorld = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      return { mx, my, wx: (mx - s.ox) / s.z, wy: (my - s.oy) / s.z };
    };
    const hit = (wx: number, wy: number) => {
      let best: Lot | null = null;
      for (const l of world.lots) {
        if (!l.hull || (!l.topic && !l.special && !l.piece)) continue;
        if (inside(l.hull, wx, wy) && (!best || l.i + l.j > best.i + best.j)) best = l;
      }
      return best;
    };
    const down = (e: PointerEvent) => {
      if (e.button === 2) return;
      const b = bref.current;
      const tool = b?.tool;
      const paint = e.button === 0 && !!tool && !tool.moveId && paints(tool.def);
      drag = { x: e.clientX, y: e.clientY, ox: s.ox, oy: s.oy, moved: false, paint };
      canvas.setPointerCapture(e.pointerId);
      if (paint) {
        const { wx, wy } = toWorld(e);
        const { i, j } = tileAt(wx, wy);
        drag.last = i * 4096 + j;
        if (b!.canPlace(i, j)) b!.onTile(i, j);
      }
    };
    const move = (e: PointerEvent) => {
      const b = bref.current;
      if (b?.tool) {
        const { wx, wy } = toWorld(e);
        const g = tileAt(wx, wy);
        s.ghost = g;
        canvas.style.cursor = "crosshair";
        if (drag?.paint) {
          const key = g.i * 4096 + g.j;
          if (key !== drag.last) {
            drag.last = key;
            if (b.canPlace(g.i, g.j)) b.onTile(g.i, g.j);
          }
          return;
        }
      } else s.ghost = null;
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
      if (b?.tool) return;
      const { mx, my, wx, wy } = toWorld(e);
      const l = hit(wx, wy);
      setHover((h) => (l ? { lot: l, x: mx, y: my } : h ? null : h));
      canvas.style.cursor = (l?.topic && l.topic.id > 0) || (b && l?.piece) ? "pointer" : drag ? "grabbing" : "grab";
    };
    const up = (e: PointerEvent) => {
      const b = bref.current;
      if (drag && !drag.moved && !drag.paint) {
        const { mx, my, wx, wy } = toWorld(e);
        if (b?.tool) {
          const { i, j } = tileAt(wx, wy);
          if (b.canPlace(i, j)) b.onTile(i, j);
        } else if (b) {
          const l = hit(wx, wy);
          b.onPiece(l?.piece?.id ?? null, mx, my);
        } else {
          const l = hit(wx, wy);
          if (l?.topic && l.topic.id > 0) onPick?.(l.topic.id);
        }
      }
      drag = null;
    };
    const ctxmenu = (e: MouseEvent) => {
      if (!bref.current) return;
      e.preventDefault();
      bref.current.onCancel();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const { mx, my } = toWorld(e);
      const nz = Math.max(0.5, Math.min(2.4, s.z * Math.exp(-e.deltaY * 0.0015)));
      s.ox = mx - ((mx - s.ox) * nz) / s.z;
      s.oy = my - ((my - s.oy) * nz) / s.z;
      s.z = nz;
    };
    const leave = () => {
      setHover(null);
      s.ghost = null;
    };
    const dbl = () => {
      if (!bref.current?.tool) s.fitted = false;
    };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("wheel", wheel, { passive: false });
    canvas.addEventListener("dblclick", dbl);
    canvas.addEventListener("contextmenu", ctxmenu);
    return () => {
      canvas.removeEventListener("contextmenu", ctxmenu);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("dblclick", dbl);
    };
  }, [world, onPick]);

  const tip = hover && !builder?.tool ? describe(hover.lot, world, !!builder) : null;

  return (
    <div ref={wrap} className="relative overflow-hidden rounded-xl bg-[#1c1b19]" style={{ height: fill ? "100%" : height }}>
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

function describe(l: Lot, w: World, building = false) {
  if (l.piece && l.def) {
    const d = l.def;
    const kind = d.draw.as === "building" ? `${d.name} · ${STAGES[l.piece.stage] ?? ""}` : d.name;
    const t = l.topic;
    const lines: string[] = [];
    if (t) {
      lines.push(`${t.done_count} erledigt · ~${Math.round(t.hours)} Std.`);
      if (t.open_count) lines.push(`${t.open_count} offen, der Kran dreht sich`);
      if (t.overdue) lines.push(`${t.overdue} überfällig, die Feuerwehr kommt`);
    }
    if (building) lines.push("Klicken zum Ausbauen, Verschieben oder Widmen");
    return { title: t ? t.name : d.name, kind: t ? kind : d.draw.as === "building" ? STAGES[l.piece.stage] ?? "" : "", lines };
  }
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
      landeplatz: { title: "Landeplatz", kind: "Hier wartet der Polizeihubschrauber", lines: [] },
    };
    return m[l.special];
  }
  const t = l.topic!;
  const lines = [`${t.done_count} erledigt · ~${Math.round(t.hours)} Std.`];
  if (t.open_count) lines.push(`${t.open_count} offen, wird noch gebaut`);
  if (t.overdue) lines.push(`${t.overdue} überfällig, die Feuerwehr ist da`);
  if (t.is_win || t.task_win) lines.push("Großer Erfolg");
  if (t.id > 0) lines.push("Klicken zum Öffnen");
  const kind = l.line ? `${lineLabel(l.line)} · ${STAGE_LABEL[l.stage ?? 4]}` : TIERS[l.tier];
  return { title: t.name, kind: `${kind}${t.area ? " · " + t.area : ""}`, lines };
}
