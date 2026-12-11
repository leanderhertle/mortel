/* Baukasten für die Stadt: was es gibt, was es kostet, ab wann es frei ist.
 * Preise in Steinen. Steine gibt es für erledigte Sachen (siehe repo.city.wallet). */

export type PieceGroup = "haeuser" | "hoch" | "oeff" | "parks" | "strassen" | "natur" | "deko";

export const GROUPS: { id: PieceGroup; label: string }[] = [
  { id: "haeuser", label: "Häuser" },
  { id: "hoch", label: "Hochhäuser" },
  { id: "oeff", label: "Öffentlich" },
  { id: "parks", label: "Parks" },
  { id: "strassen", label: "Straßen" },
  { id: "natur", label: "Natur & Äcker" },
  { id: "deko", label: "Deko" },
];

/** Wie das Teil gezeichnet wird */
export type Draw =
  | { as: "building"; line: string } // Bilder line_0 … line_4 (Bauphasen)
  | { as: "fixed"; sprite: string } // ein Gebäudebild ohne Phasen
  | { as: "tile"; sprite: string } // Bodenkachel (Park, Wald, Acker, Blumen)
  | { as: "tree"; sprite: string } // einzelner Baum
  | { as: "deco"; sprite: string; width: number } // kleine Deko mitten auf der Kachel
  | { as: "road" }
  | { as: "special"; special: "kraftwerk" | "platz" | "landeplatz" };

export interface PieceDef {
  kind: string;
  name: string;
  group: PieceGroup;
  cost: number;
  /** ab so vielen insgesamt verdienten Steinen freigeschaltet */
  unlock?: number;
  draw: Draw;
  /** besondere Rolle in der Stadt */
  role?: "polizei" | "feuerwache" | "post" | "kraftwerk" | "landeplatz";
  /** Bild für den Baukasten */
  thumb: string;
}

const house = (r: number, name: string, cost: number, unlock?: number): PieceDef => ({
  kind: `haus_${r}`,
  name,
  group: "haeuser",
  cost,
  unlock,
  draw: { as: "building", line: `haus_${r}` },
  thumb: `haus_${r}_4`,
});
const tower = (r: number, name: string, cost: number, unlock: number): PieceDef => ({
  kind: `hoch_${r}`,
  name,
  group: "hoch",
  cost,
  unlock,
  draw: { as: "building", line: `hoch_${r}` },
  thumb: `hoch_${r}_4`,
});
const pub = (line: string, name: string, cost: number, unlock?: number, role?: PieceDef["role"]): PieceDef => ({
  kind: line,
  name,
  group: "oeff",
  cost,
  unlock,
  role,
  draw: { as: "building", line },
  thumb: `${line}_4`,
});
const tile = (sprite: string, name: string, group: PieceGroup, cost: number, unlock?: number): PieceDef => ({
  kind: sprite,
  name,
  group,
  cost,
  unlock,
  draw: { as: "tile", sprite },
  thumb: sprite,
});
const deco = (sprite: string, name: string, width: number, cost = 2): PieceDef => ({
  kind: sprite,
  name,
  group: "deko",
  cost,
  draw: { as: "deco", sprite, width },
  thumb: sprite,
});

export const CATALOG: PieceDef[] = [
  house(0, "Fachwerkhaus", 20),
  house(1, "Villa", 20),
  house(2, "Reihenhaus", 25),
  house(3, "Bungalow", 20),
  house(4, "Landhaus", 25),
  house(5, "Stadthaus", 30),
  house(6, "Mehrfamilienhaus", 35, 80),
  house(7, "Eckhaus", 35, 120),
  house(8, "Altbau", 40, 300),
  house(9, "Kaufhaus", 50, 500),
  { ...pub("oeff3_1", "Doppelhaus", 30, 60), group: "haeuser" },

  tower(0, "Bürohaus", 60, 150),
  tower(1, "Glasturm", 60, 150),
  tower(2, "Wohnturm", 65, 200),
  tower(3, "Hotelturm", 70, 250),
  tower(4, "Geschäftshaus", 70, 300),
  tower(5, "Hochhaus", 80, 400),
  tower(6, "Bankenturm", 85, 500),
  tower(7, "Medienhaus", 90, 600),
  tower(8, "Wolkenkratzer", 100, 800),
  tower(9, "Zentrale", 120, 1000),

  { kind: "platz", name: "Marktplatz", group: "oeff", cost: 15, draw: { as: "special", special: "platz" }, thumb: "park_brunnen" },
  pub("oeff1_1", "Post", 50, 60, "post"),
  pub("oeff2_4", "Café", 40, 60),
  pub("oeff3_4", "Supermarkt", 50, 100),
  pub("oeff1_0", "Tankstelle", 45, 100),
  pub("oeff2_1", "Schule", 70, 150),
  { kind: "feuerwache", name: "Feuerwache", group: "oeff", cost: 90, unlock: 150, role: "feuerwache", draw: { as: "fixed", sprite: "feuer_hd" }, thumb: "feuer_hd" },
  pub("oeff3_0", "Polizei", 90, 200, "polizei"),
  pub("oeff1_2", "Bibliothek", 70, 200),
  pub("oeff1_3", "Kino", 80, 250),
  pub("oeff2_2", "Wohnblock", 80, 250),
  pub("oeff1_4", "Hotel", 90, 300),
  pub("oeff2_3", "Bank", 90, 350),
  pub("oeff2_0", "Rathaus", 120, 400),
  pub("oeff3_3", "Krankenhaus", 130, 500),
  pub("oeff3_2", "Stadthalle", 120, 500),
  { kind: "kraftwerk", name: "Kraftwerk", group: "oeff", cost: 100, unlock: 300, role: "kraftwerk", draw: { as: "special", special: "kraftwerk" }, thumb: "stromkasten" },
  { kind: "landeplatz", name: "Hubschrauber-Landeplatz", group: "oeff", cost: 60, unlock: 400, role: "landeplatz", draw: { as: "special", special: "landeplatz" }, thumb: "heli" },

  tile("park_wiese", "Parkwiese", "parks", 8),
  tile("park_spielplatz", "Spielplatz", "parks", 15),
  tile("park_brunnen", "Brunnen", "parks", 15),
  tile("park_teich", "Teich", "parks", 18),
  tile("park_pavillon", "Pavillon", "parks", 18),
  tile("park_sport", "Sportplatz", "parks", 20),
  tile("park_cafe", "Parkcafé", "parks", 20, 100),
  tile("park_tor", "Parktor", "parks", 12),

  { kind: "strasse", name: "Straße", group: "strassen", cost: 1, draw: { as: "road" }, thumb: "strasse2_gerade" },

  ...Array.from({ length: 16 }, (_, k): PieceDef => ({ kind: `wbaum${k}`, name: "Baum", group: "natur", cost: 2, draw: { as: "tree", sprite: `wbaum${k}` }, thumb: `wbaum${k}` })),
  tile("natur_wiese", "Wiese", "natur", 2),
  tile("natur_hecken", "Hecken", "natur", 3),
  tile("natur_obst", "Obstwiese", "natur", 4),
  tile("natur_eiche", "Eiche", "natur", 4),
  tile("natur_laubwald", "Laubwald", "natur", 5),
  tile("natur_nadelwald", "Nadelwald", "natur", 5),
  tile("natur_mischwald", "Mischwald", "natur", 5),
  tile("natur_waldrand", "Waldrand", "natur", 4),
  ...["loewenzahn", "margerite", "mohn", "lupine", "bunt", "graeser", "huegel", "kornblume"].map((b) =>
    tile(`blume_${b}`, { loewenzahn: "Löwenzahn", margerite: "Margeriten", mohn: "Mohn", lupine: "Lupinen", bunt: "Blumenbeet", graeser: "Gräser", huegel: "Blumenhügel", kornblume: "Kornblumen" }[b]!, "natur", 3),
  ),
  ...["weizen", "gepfluegt", "saat", "keimling", "kohl", "kuerbis", "beeren", "wein"].map((a) =>
    tile(`acker_${a}`, { weizen: "Weizen", gepfluegt: "Gepflügt", saat: "Saat", keimling: "Keimlinge", kohl: "Kohl", kuerbis: "Kürbis", beeren: "Beeren", wein: "Wein" }[a]!, "natur", 4),
  ),

  deco("bank", "Bank", 0.3),
  deco("bank2", "Bank", 0.3),
  deco("blumenkasten", "Blumenkasten", 0.26),
  deco("laterne_alt", "Laterne", 0.1),
  deco("laterne", "Laterne", 0.1),
  deco("trinkbrunnen", "Trinkbrunnen", 0.18),
  deco("haltestelle", "Haltestelle", 0.4, 4),
  deco("briefkasten", "Briefkasten", 0.12),
  deco("hydrant", "Hydrant", 0.1),
  deco("radstaender", "Radständer", 0.3),
  deco("fahrrad", "Fahrrad", 0.22),
  deco("zeitungsautomat", "Zeitungen", 0.12),
  deco("muell", "Mülleimer", 0.12, 1),
  deco("recycling", "Wertstoffe", 0.3),
  deco("stromkasten", "Stromkasten", 0.14, 1),
  deco("zaun", "Zaun", 0.5),
  deco("schild", "Schild", 0.12, 1),
  deco("baum", "Kübelbaum", 0.4),
];

export const DEF = new Map(CATALOG.map((d) => [d.kind, d]));
export const defOf = (kind: string) => DEF.get(kind);

export const STAGES = ["Baustelle", "Rohbau", "Mauern stehen", "fast fertig", "fertig"];
export const staged = (d: PieceDef) => d.draw.as === "building";

/** Ausbau von Stufe `stage` auf `stage + 1`: jede Stufe teurer */
export function upgradeCost(d: PieceDef, stage: number) {
  const f = [0.4, 0.6, 0.8, 1.0][stage];
  return f === undefined ? 0 : Math.round(d.cost * f);
}

/** Steine für eine erledigte Aufgabe: mehr Aufwand, mehr Steine (2 bis 40) */
export function stonesFor(hours: number) {
  return Math.max(2, Math.min(40, Math.round(hours * 2)));
}
