import manifest from "./cityManifest.json";
import { hash } from "./cityArt";

/* Bilder für die Stadt (selbst erstellt mit Gemini, liegen unter public/city).
 * Jedes Gebäude gibt es in 5 Bauphasen: 0 Baugrube … 4 fertig. */

export interface SpriteMeta {
  w: number;
  h: number;
  cx?: number; // Mitte der Bodenplatte (x)
  py?: number; // Höhe der linken/rechten Plattenecke (y)
  pw?: number; // Breite der Bodenplatte
}
export const META = manifest as Record<string, SpriteMeta>;

export interface Sprite {
  day: HTMLImageElement;
  night: HTMLImageElement;
  m: SpriteMeta;
}

const cache = new Map<string, Sprite>();
let pending = 0;
const listeners = new Set<() => void>();

export function sprite(name: string, withNight = true): Sprite | null {
  const m = META[name];
  if (!m) return null;
  let s = cache.get(name);
  if (!s) {
    const load = (src: string) => {
      const im = new Image();
      pending++;
      im.onload = im.onerror = () => {
        pending--;
        if (pending === 0) listeners.forEach((f) => f());
      };
      im.src = src;
      return im;
    };
    const day = load(`/city/${name}.webp`);
    s = { day, night: withNight && META[name] ? load(`/city/${name}_n.webp`) : day, m };
    cache.set(name, s);
  }
  return s;
}
export const ready = (s: Sprite | null) => !!s && s.day.complete && s.day.naturalWidth > 0;
export function onLoaded(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}

/* Gebäudelinien je Größe */
const HAUS = [...Array.from({ length: 10 }, (_, r) => `haus_${r}`), "oeff3_1"];
const MITTEL = ["oeff1_0", "oeff1_2", "oeff1_3", "oeff1_4", "oeff2_0", "oeff2_1", "oeff2_2", "oeff2_3", "oeff2_4", "oeff3_3", "oeff3_4"];
const HOCH = Array.from({ length: 10 }, (_, r) => `hoch_${r}`);

export const LINE_NAMES: Record<string, string> = {
  oeff1_0: "Tankstelle",
  oeff1_2: "Bibliothek",
  oeff1_3: "Kino",
  oeff1_4: "Hotel",
  oeff2_0: "Rathaus",
  oeff2_1: "Schule",
  oeff2_2: "Wohnblock",
  oeff2_3: "Bank",
  oeff2_4: "Café",
  oeff3_3: "Krankenhaus",
  oeff3_4: "Supermarkt",
};

export function sizeClass(hours: number) {
  return hours < 8 ? 0 : hours < 30 ? 1 : 2;
}
export function lineLabel(line: string) {
  if (line.startsWith("haus") || line === "oeff3_1") return "Wohnhaus";
  if (line.startsWith("hoch")) return "Hochhaus";
  return LINE_NAMES[line] ?? "Gebäude";
}

/** Verteilt Gebäudelinien: je Größe gemischt, möglichst ohne Wiederholung. */
export function assignLines(topics: { id: number; hours: number }[]) {
  const pools = [HAUS, MITTEL, HOCH].map((p, k) => [...p].sort((a, b) => hash(a + k) - hash(b + k)));
  const used = [0, 0, 0];
  const out = new Map<number, string>();
  for (const t of [...topics].sort((a, b) => a.id - b.id)) {
    const c = sizeClass(t.hours);
    const p = pools[c];
    out.set(t.id, p[used[c]++ % p.length]);
  }
  return out;
}

/** Bauphase 0–4 aus erledigt/offen */
export function stageOf(done: number, open: number) {
  if (open === 0) return 4;
  if (done === 0) return 0;
  const p = done / (done + open);
  return p < 1 / 3 ? 1 : p < 2 / 3 ? 2 : 3;
}
export const STAGE_LABEL = ["Baugrube", "Rohbau", "Mauern stehen", "fast fertig", "fertig"];
