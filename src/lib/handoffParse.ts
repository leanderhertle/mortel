/**
 * Claude-Handoffs ohne KI zerlegen: Überschriften finden (1 Handoff = 1 Thema) und die Punkte
 * darunter lesen (Offen-Listen, Kürzel wie AE2, Checkboxen). Reine Textfunktionen, kein Zugriff
 * auf Datenbank oder Netz, damit sie sich leicht prüfen lassen.
 */

const FULL = String.raw`\d{1,2}\.\s?\d{1,2}\.\s?20\d\d`;
const STAND_RE = new RegExp(String.raw`\bStand\s*(?:vom|am)?\s*:?\s*(${FULL})`, "i");
const STAND_LINE_RE = new RegExp(String.raw`^Stand\s*:?\s*(${FULL})`, "i");
const FULL_RE = new RegExp(FULL);
const CODE_START = /^[A-ZÄÖÜ]{1,5}-?\d+[a-z]?\b/;
const NOT_HEAD_START = /^(•|·|▪|◦|-|–|\*|\d+[.)]|\[|„|“|”|"|'|\(|Stand\b|Status\b|Offen\b|Offene\b|Erledigt\b|Nächste|Ziel\b|Befund)/;

export interface HandoffDoc {
  /** Überschrift, wie sie im Text steht (umbrochene Zeile angehängt) */
  heading: string;
  /** Vorschlag für den Themennamen */
  name: string;
  /** Strang-Kürzel aus der Überschrift, z. B. "AE" */
  code: string | null;
  /** Stand-Datum YYYY-MM-DD */
  date: string | null;
  /** In der Überschrift als ERLEDIGT markiert */
  finished: boolean;
  /** Zeilennummer der Überschrift (ab 0) */
  line: number;
  /** Sicher erkannt (Stand/Strang) oder nur vermutet (Datum in Klammern) */
  strong: boolean;
  /** Vorschlag: eigenes Thema (false = gehört zum Handoff davor) */
  own: boolean;
  text: string;
}

export interface HandoffPoint {
  code: string | null;
  title: string;
  detail: string | null;
  done: boolean;
}

const clean = (s: string) => s.replace(/\r/g, "").replace(/ /g, " ");

function toIso(d: string | undefined | null) {
  if (!d) return null;
  const m = /(\d{1,2})\.\s?(\d{1,2})\.\s?(20\d\d)/.exec(d);
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(iso) ? iso : null;
}

const unbalanced = (s: string) => (s.match(/\(/g)?.length ?? 0) > (s.match(/\)/g)?.length ?? 0);

/** Welche Art Überschrift ist Zeile i? A = "Stand <Datum>", B = nächste Zeile "Stand:", S = "Strang X:", P = Datum in Klammern */
function headKind(L: string[], i: number): "A" | "B" | "S" | "P" | null {
  const raw = L[i];
  const t = raw.trim();
  if (t.length < 6 || t.length > 200) return null;
  if (!/^\p{L}/u.test(t) || NOT_HEAD_START.test(t) || CODE_START.test(t)) return null;
  // Fortsetzung der Zeile davor (PDF-Umbruch endet mit Leerzeichen)
  const prev = i > 0 ? L[i - 1] : "";
  if (prev.trim() && /\s$/.test(prev)) return null;
  if (/^\p{Ll}/u.test(t) && prev.trim() && !/[.:!?)]\s*$/.test(prev.trim())) return null;
  let nxt = "";
  for (let j = i + 1; j < Math.min(i + 3, L.length); j++)
    if (L[j].trim()) {
      nxt = L[j].trim();
      break;
    }
  if (STAND_LINE_RE.test(nxt) && t.length < 140 && !/[.;,]$/.test(t)) return "B";
  const m = STAND_RE.exec(t);
  if (m && m.index < 130) return "A";
  // Zeile läuft weiter: nur Überschrift, wenn die nächste Zeile kurz ist und die Überschrift beendet, z. B. "(04.12.)"
  if (/\s$/.test(raw) && !unbalanced(t) && !(nxt.length < 40 && /\)$/.test(nxt))) return null;
  for (const pm of t.matchAll(/\(([^()]*)(\)|$)/g)) {
    if (!FULL_RE.test(pm[1]) || (pm.index ?? 0) > 130) continue;
    const after = t.slice((pm.index ?? 0) + pm[0].length).trim();
    if (/^[:;,.]/.test(after)) continue;
    return "P";
  }
  if (/^Strang [A-Z][A-Z0-9-]*:/.test(t) && !/[.;,(+]$/.test(t) && !unbalanced(t)) return "S";
  return null;
}

const STOP = new Set(
  "account accounts angebot angebote opportunity seite kunden kunde produkt produkte salesforce strang stand prod analyse konzept neue neuer neues eigene".split(" "),
);
function words(s: string) {
  return new Set(
    s
      .toLowerCase()
      .replace(/\([^)]*\d{4}[^)]*\)?/g, " ")
      .split(/[^a-zäöüß0-9]+/)
      .map((w) => w.replace(/(en|n|e|s)$/, ""))
      .filter((w) => w.length >= 5 && !STOP.has(w)),
  );
}

/** Themenname aus der Überschrift ableiten */
export function nameFromHeading(h: string) {
  let s = h.replace(/\s+/g, " ").trim();
  s = s.replace(/^Strang [A-Z][A-Z0-9-]*:\s*/, "");
  // Klammern mit Datum oder Strang weg, ab "– Stand" / "– Strang" / "– ERLEDIGT" abschneiden
  s = s.replace(/\s*\((?:[^()]*\d{1,2}\.\d{1,2}\.[^()]*|Strang [^()]*)\)?/g, "");
  s = s.replace(/\s*[–-]\s*(Stand|Strang|ERLEDIGT|in Prod|LIVE)\b.*$/i, "");
  s = s.replace(/\s*\(\s*$/, "").replace(/[\s–:-]+$/, "");
  if (s.length > 44) {
    const dash = s.indexOf(" – ");
    if (dash >= 8) s = s.slice(0, dash);
  }
  if (s.length > 44) {
    const colon = s.indexOf(": ");
    if (colon >= 8) s = s.slice(0, colon);
  }
  return s.trim() || h.trim().slice(0, 60);
}

export function splitDocs(text: string): HandoffDoc[] {
  const L = clean(text).split("\n");
  const heads: { i: number; kind: string }[] = [];
  for (let i = 0; i < L.length; i++) {
    const k = headKind(L, i);
    if (k) heads.push({ i, kind: k });
  }
  if (!heads.length) return [];
  const docs: HandoffDoc[] = [];
  let lastOwn: HandoffDoc | null = null;
  heads.forEach((h, n) => {
    const start = n === 0 ? 0 : h.i;
    const end = n + 1 < heads.length ? heads[n + 1].i : L.length;
    let heading = L[h.i].trim();
    if ((unbalanced(heading) || /\s$/.test(L[h.i])) && h.i + 1 < L.length) heading += " " + L[h.i + 1].trim();
    const nextStand = h.kind === "B" ? L.slice(h.i + 1, h.i + 3).find((x) => STAND_LINE_RE.test(x.trim())) : undefined;
    const date = toIso(STAND_RE.exec(heading)?.[1] ?? nextStand ?? FULL_RE.exec(heading)?.[0]);
    const code = /Strang ([A-Z][A-Z0-9-]*)/.exec(heading)?.[1] ?? null;
    const strong = h.kind !== "P";
    // Nur vermutete Überschriften, die Wörter mit dem Handoff davor teilen, sind meist Unterabschnitte
    let own = true;
    if (!strong && lastOwn) {
      const a = words(lastOwn.heading);
      own = ![...words(heading)].some((w) => a.has(w));
    }
    const d: HandoffDoc = {
      heading,
      name: nameFromHeading(heading),
      code,
      date,
      finished: /\bERLEDIGT\b/.test(heading),
      line: h.i,
      strong,
      own,
      text: L.slice(start, end).join("\n").trim(),
    };
    docs.push(d);
    if (own) lastOwn = d;
  });
  return docs;
}

/** Unterabschnitte (own = false) an den Handoff davor hängen */
export function mergeDocs(docs: HandoffDoc[], own: (d: HandoffDoc, i: number) => boolean = (d) => d.own): HandoffDoc[] {
  const out: HandoffDoc[] = [];
  docs.forEach((d, i) => {
    if (out.length && !own(d, i)) {
      const p = out[out.length - 1];
      out[out.length - 1] = { ...p, text: p.text + "\n\n" + d.text };
    } else out.push({ ...d });
  });
  return out;
}

const BULLET = /^(?:[•·▪◦*]|-(?=\s)|–(?=\s)|\d{1,2}[.)](?=\s))\s*/;
const OPEN_HEAD = /^(Offen(?:e Punkte|e Fragen|e Aufgaben)?|To-?dos?|Nächste Schritte|Nächster Schritt)\b\s*(.*)$/i;
const CODE_RE = /^((?:[A-ZÄÖÜ]{1,5}-?\d{1,3}[a-z]?)|(?:[A-Z]{1,4}-[A-Z]\d{1,3}))\b[:.)]?\s*/;
const DONE_RE = /^(\[x\]|☑|✓|✔|\(erledigt\)|erledigt\b|ERLEDIGT\b|~~)/i;

const ABBR = new Set("ggf bzw inkl ca evtl usw vgl z b s o u a d h nr kap max min mind ff sog zzt etc abs bspw zb str tel".split(" "));
/** Ende des ersten Satzes, ohne an Abkürzungen ("ggf.", "s. o.") oder in Klammern zu schneiden */
function sentenceEnd(s: string) {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0 && (ch === "." || ch === ";") && /\s/.test(s[i + 1] ?? "")) {
      const w = /([\p{L}\d]+)$/u.exec(s.slice(0, i))?.[1] ?? "";
      if (ch === "." && (ABBR.has(w.toLowerCase()) || /^\d+$/.test(w) || w.length === 1)) continue;
      return i;
    } else if (depth === 0 && (ch === "–" || ch === "→") && s[i - 1] === " " && s[i + 1] === " ") return i - 1;
  }
  return -1;
}

function toPoint(raw: string): HandoffPoint | null {
  let s = raw.replace(/\s+/g, " ").trim().replace(BULLET, "");
  let done = false;
  const box = /^\[( |x|X)\]\s*/.exec(s);
  if (box) {
    done = box[1].toLowerCase() === "x";
    s = s.slice(box[0].length);
  }
  let code: string | null = null;
  const c = CODE_RE.exec(s);
  if (c && /\d/.test(c[1]) && !/^\d/.test(c[1]) && !/^(V|KW)\d+$/.test(c[1])) {
    code = c[1];
    s = s.slice(c[0].length);
  }
  if (DONE_RE.test(s) || /^\(?erledigt/i.test(s) || /^gelöst\b/i.test(s)) done = true;
  if (/\s[–-]\s*(erledigt|gelöst)\b/i.test(s.slice(0, 80))) done = true;
  s = s.trim();
  if (s.length < 3) return code ? { code, title: code, detail: null, done } : null;
  let title = s;
  const cut = sentenceEnd(s);
  if (cut > 12 && cut < 120) title = s.slice(0, cut);
  if (title.length > 120) title = title.slice(0, 117).replace(/\s+\S*$/, "") + " …";
  const detail = title.length < s.length - 2 ? s : null;
  return { code, title: title.replace(/[.:,;]$/, ""), detail, done };
}

/** Inline "Offen LA: LA1 … LA2 …" in einzelne Punkte zerlegen */
function splitInline(rest: string): string[] {
  const r = rest.replace(/^[A-ZÄÖÜ-]{0,6}\s*:\s*/, "").trim();
  if (!r) return [];
  const idx = [...r.matchAll(/(?:^|\s)([A-ZÄÖÜ]{1,5}-?\d{1,3}[a-z]?)\s/g)].map((m) => (m.index ?? 0) + (m[0].startsWith(" ") ? 1 : 0));
  if (idx.length >= 2) return idx.map((p, k) => r.slice(p, idx[k + 1] ?? r.length).trim());
  return [r];
}

/** Punkte eines Handoffs: Offen-Listen, Checkboxen und Aufzählungen mit Kürzel */
export function parsePoints(text: string): HandoffPoint[] {
  const L = clean(text).split("\n");
  const raws: string[] = [];
  let inOpen = false;
  let cur: string | null = null;
  let curOpen = false;
  const flush = () => {
    if (cur && curOpen) raws.push(cur);
    cur = null;
  };
  for (let i = 0; i < L.length; i++) {
    const rawLine = L[i];
    const t = rawLine.trim();
    const prev = i > 0 ? L[i - 1] : "";
    if (!t) continue;
    const oh = OPEN_HEAD.exec(t);
    if (oh && t.length < 200 && !BULLET.test(t)) {
      flush();
      inOpen = true;
      const rest = oh[2].replace(/^\([^)]*\)\s*/, "");
      if (/:/.test(rest.slice(0, 12)) || rest.startsWith(":")) {
        const parts = splitInline(rest.replace(/^:\s*/, ""));
        parts.slice(0, -1).forEach((p) => raws.push(p));
        if (parts.length) {
          cur = parts[parts.length - 1];
          curOpen = true;
        }
      }
      continue;
    }
    const isBullet = BULLET.test(t) || /^\[( |x|X)\]/.test(t) || (/^[A-ZÄÖÜ]{1,5}\d{1,3}[a-z]?\s/.test(t) && !/\s$/.test(prev));
    const continues = cur !== null && !isBullet && (/\s$/.test(prev) || /^\p{Ll}/u.test(t) || /^[(\d„"→–]/.test(t));
    if (continues) {
      cur += " " + t;
      continue;
    }
    if (isBullet) {
      flush();
      const body = t.replace(BULLET, "");
      const coded = CODE_RE.test(body) && /^\D+\d/.test(body.split(/\s/)[0]);
      const boxed = /^\[( |x|X)\]/.test(body);
      cur = t;
      curOpen = inOpen || boxed || (coded && !/^\d/.test(body));
      continue;
    }
    // andere Zeile: Abschnitt zu Ende
    flush();
    inOpen = false;
  }
  flush();
  const out: HandoffPoint[] = [];
  const seen = new Set<string>();
  for (const r of raws) {
    const p = toPoint(r);
    if (!p) continue;
    const k = p.code ? "c:" + p.code : "t:" + p.title.toLowerCase();
    if (seen.has(k)) {
      // derselbe Punkt nochmal: erledigt gewinnt
      if (p.done) out.forEach((o) => (o.code ? "c:" + o.code : "t:" + o.title.toLowerCase()) === k && (o.done = true));
      continue;
    }
    seen.add(k);
    out.push(p);
  }
  return out;
}

/** Strang-Buchstaben eines Kürzels: "AE10" → "AE", "D-1" → "D" */
export const codePrefix = (code: string) => code.replace(/-?\d+[a-z]?$/, "").replace(/-$/, "");

/**
 * Punkte aller Handoffs lesen und Punkte mit Kürzel dem Handoff ihres Strangs zuordnen
 * (z. B. "OL6" aus der Gesamt-Übersicht kommt zu "Eigene Listen auf der Opportunity-Seite").
 */
export function assignPoints(docs: HandoffDoc[]): HandoffPoint[][] {
  const pts = docs.map((d) => parsePoints(d.text));
  const owner = new Map<string, number>();
  // 1. Kürzel aus den Überschriften ("Strang AE")
  // Ein einzelner Buchstabe (T, L) ist mehrdeutig: zählt nur, wenn der Handoff selbst solche Kürzel hat
  docs.forEach((d, i) => {
    if (!d.code) return;
    const k = d.code.replace(/-/g, "");
    if (owner.has(k)) return;
    if (k.length === 1 && !pts[i].some((p) => p.code && codePrefix(p.code).replace(/-/g, "") === k)) return;
    owner.set(k, i);
  });
  // 2. Kürzel, die in einem Handoff mehrmals vorkommen und sonst keinem gehören
  const counts = new Map<string, Map<number, number>>();
  pts.forEach((ps, i) =>
    ps.forEach((p) => {
      if (!p.code) return;
      const k = codePrefix(p.code).replace(/-/g, "");
      const m = counts.get(k) ?? new Map<number, number>();
      m.set(i, (m.get(i) ?? 0) + 1);
      counts.set(k, m);
    }),
  );
  for (const [k, m] of counts) {
    if (owner.has(k)) continue;
    const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    if (best && best[1] >= 2 && best[1] / total > 0.5 && k.length >= 2) owner.set(k, best[0]);
  }
  const out: HandoffPoint[][] = docs.map(() => []);
  const key = (p: HandoffPoint) => (p.code ? "c:" + p.code.replace(/-/g, "") : "t:" + p.title.toLowerCase());
  const add = (i: number, p: HandoffPoint) => {
    const ex = out[i].find((o) => key(o) === key(p));
    if (ex) {
      if (p.done) ex.done = true;
      if (!ex.detail && p.detail) ex.detail = p.detail;
      return;
    }
    out[i].push({ ...p });
  };
  // eigene Punkte zuerst, damit sie Vorrang vor Wiederholungen aus der Übersicht haben
  const moved: [number, HandoffPoint][] = [];
  pts.forEach((ps, i) =>
    ps.forEach((p) => {
      const o = p.code ? owner.get(codePrefix(p.code).replace(/-/g, "")) : undefined;
      if (o !== undefined && o !== i) moved.push([o, p]);
      else add(i, p);
    }),
  );
  moved.forEach(([o, p]) => add(o, p));
  return out;
}
