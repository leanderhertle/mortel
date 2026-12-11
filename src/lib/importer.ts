/**
 * Vergangenes nachholen: Salesforce Setup Audit Trail (CSV) und freier Text, den Gemini sortiert.
 * Importierte Datensätze tragen einen source_key, ein zweiter Import legt nichts doppelt an.
 */
import { format } from "date-fns";
import { de } from "date-fns/locale";
import { generate } from "./ai";
import { db } from "./db";
import { dayKey } from "./dates";
import { people, topics } from "./repo";
import type { Settings } from "./settings";
import { changed } from "./store";

/* ---------------- CSV ---------------- */

/** Salesforce liefert je nach Einstellung UTF-8 oder Windows-1252. Erst UTF-8 streng versuchen, sonst Windows-1252. */
export function decodeText(buf: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

/** So sahen Texte aus, die früher falsch (als UTF-8) gelesen wurden: jedes Sonderzeichen wurde zu \uFFFD. */
const broken = (s: string) => s.replace(/[^\x00-\x7F]/g, "\uFFFD");

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  const t = text.replace(/^﻿/, "");
  // Trennzeichen erraten: Komma oder Semikolon (deutsches Excel)
  const firstLine = t.slice(0, t.indexOf("\n") >>> 0);
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

/** Datum aus Salesforce-Exporten in verschiedenen Schreibweisen (Zeitzone wird ignoriert, gilt als lokal). */
export function parseSfDate(s: string): Date | null {
  const v = s.trim();
  let y: number, mo: number, d: number;
  let m = v.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = v.match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4})/))) [d, mo, y] = [+m[1], +m[2], +m[3]];
  else if ((m = v.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/))) {
    const a = +m[1];
    const b = +m[2];
    y = +m[3];
    if (a > 12) [d, mo] = [a, b];
    else [mo, d] = [a, b];
  } else return null;
  if (y < 100) y += 2000;
  let h = 12;
  let mi = 0;
  const tm = v.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|am|pm)?/);
  if (tm) {
    h = +tm[1];
    mi = +tm[2];
    const ap = tm[4]?.toUpperCase();
    if (ap === "PM" && h < 12) h += 12;
    if (ap === "AM" && h === 12) h = 0;
  }
  const date = new Date(y, mo - 1, d, h, mi);
  return isNaN(date.getTime()) ? null : date;
}

export interface AuditRow {
  at: Date;
  user: string;
  action: string;
  section: string;
}

export function parseAuditTrail(text: string): { rows: AuditRow[]; users: { name: string; n: number }[] } {
  const all = parseCsv(text);
  if (all.length < 2) return { rows: [], users: [] };
  const head = all[0].map((h) => h.toLowerCase());
  const find = (re: RegExp, fallback: number) => {
    const i = head.findIndex((h) => re.test(h));
    return i >= 0 ? i : fallback;
  };
  const iDate = find(/^(date|datum)/, 0);
  const iUser = head.findIndex((h) => /(user|benutzer)/.test(h) && !/(deleg|vertret)/.test(h));
  const iAction = find(/(action|aktion)/, 3);
  const iSection = find(/(section|abschnitt|bereich)/, 4);
  const rows: AuditRow[] = [];
  for (const r of all.slice(1)) {
    const at = parseSfDate(r[iDate] ?? "");
    const action = (r[iAction] ?? "").trim();
    if (!at || !action) continue;
    rows.push({ at, user: (r[iUser >= 0 ? iUser : 1] ?? "").trim(), action, section: (r[iSection] ?? "").trim() || "Setup" });
  }
  const count = new Map<string, number>();
  rows.forEach((r) => count.set(r.user, (count.get(r.user) ?? 0) + 1));
  const users = [...count.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n);
  return { rows, users };
}

export interface AuditGroup {
  key: string;
  day: string;
  section: string;
  actions: AuditRow[];
}

/** Pro Tag und Bereich ein Stein, damit 30 Feldänderungen nicht 30 Steine werden. */
export function groupAudit(rows: AuditRow[]): AuditGroup[] {
  const m = new Map<string, AuditGroup>();
  for (const r of rows) {
    const day = dayKey(r.at);
    const key = `audit:${day}:${r.section}`;
    if (!m.has(key)) m.set(key, { key, day, section: r.section, actions: [] });
    m.get(key)!.actions.push(r);
  }
  const groups = [...m.values()];
  groups.forEach((g) => g.actions.sort((a, b) => a.at.getTime() - b.at.getTime()));
  return groups.sort((a, b) => a.day.localeCompare(b.day));
}

export async function importAudit(groups: AuditGroup[]) {
  const d = await db();
  // Reparatur: früher mit kaputten Umlauten importierte Datensätze auf die richtigen Schlüssel umstellen
  for (const sec of new Set(groups.map((g) => g.section))) {
    if (broken(sec) === sec) continue;
    await d.execute("UPDATE topics SET source_key = $1, name = $2 WHERE source_key = $3", [
      "audit-topic:" + sec,
      "Setup: " + sec,
      "audit-topic:" + broken(sec),
    ]);
  }
  for (const g of groups) {
    if (broken(g.key) === g.key) continue;
    await d.execute("UPDATE tasks SET source_key = $1 WHERE source_key = $2", [g.key, broken(g.key)]);
  }
  const topicIds = new Map<string, number>();
  for (const g of groups) {
    if (!topicIds.has(g.section)) {
      const sk = "audit-topic:" + g.section;
      const ex = await d.select<{ id: number }>("SELECT id FROM topics WHERE source_key = $1", [sk]);
      if (ex[0]) topicIds.set(g.section, ex[0].id);
      else {
        const first = groups.find((x) => x.section === g.section)!;
        const last = [...groups].reverse().find((x) => x.section === g.section)!;
        const r = await d.execute(
          "INSERT INTO topics(name, area, status, description, created_at, last_activity, source_key) VALUES ($1,$2,'erledigt',$3,$4,$5,$6)",
          [
            "Setup: " + g.section,
            "Salesforce",
            "Aus dem Salesforce Setup Audit Trail übernommen.",
            first.actions[0].at.toISOString(),
            last.actions[last.actions.length - 1].at.toISOString(),
            sk,
          ],
        );
        topicIds.set(g.section, r.lastInsertId!);
      }
    }
  }
  let n = 0;
  for (const g of groups) {
    const first = g.actions[0];
    const lastAt = g.actions[g.actions.length - 1].at.toISOString();
    const title = (first.action.length > 110 ? first.action.slice(0, 107) + "…" : first.action) + (g.actions.length > 1 ? ` (+${g.actions.length - 1} weitere)` : "");
    const notes = g.actions.map((a) => `${format(a.at, "HH:mm")}  ${a.action}`).join("\n");
    await d.execute(
      `INSERT INTO tasks(title, notes, topic_id, done_at, created_at, source_key) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT(source_key) WHERE source_key IS NOT NULL DO UPDATE SET title = excluded.title, notes = excluded.notes, done_at = excluded.done_at`,
      [title, notes, topicIds.get(g.section), lastAt, first.at.toISOString(), g.key],
    );
    n++;
  }
  changed();
  return n;
}

/* ---------------- Freitext nachtragen ---------------- */

export interface BackfillItem {
  kind: "erledigt" | "offen" | "notiz";
  title: string;
  text: string | null;
  date: string | null;
  topic: string | null;
  area: string | null;
  person: string | null;
  is_win: boolean;
}

const SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          kind: { type: "STRING", enum: ["erledigt", "offen", "notiz"] },
          title: { type: "STRING", description: "kurzer Titel mit Verb, z. B. 'Profil Außendienst angepasst'" },
          text: { type: "STRING", nullable: true, description: "Details, falls vorhanden" },
          date: { type: "STRING", nullable: true, description: "YYYY-MM-DD, ungefähr wenn nötig" },
          topic: { type: "STRING", nullable: true, description: "Themenname, vorhandene bevorzugen" },
          area: { type: "STRING", nullable: true },
          person: { type: "STRING", nullable: true },
          is_win: { type: "BOOLEAN", description: "nur bei wirklich großen Meilensteinen" },
        },
        required: ["kind", "title", "is_win"],
      },
    },
  },
  required: ["items"],
};

export async function analyzeBackfill(text: string, s: Settings): Promise<BackfillItem[]> {
  const list = await topics.list({});
  const areas = JSON.parse(s.areas || "[]") as string[];
  const system = `Leander ist IT-Fachinformatiker und seit einigen Wochen Salesforce-Admin. Er trägt nach, was er in den letzten Wochen gemacht hat, damit sein Werkbericht vollständig ist.
Zerlege seinen Text in einzelne Punkte:
- "erledigt": etwas, das er geschafft oder geklärt hat (auch jemandem geholfen).
- "offen": etwas, das noch zu tun ist.
- "notiz": Wissen, Doku oder Zwischenstand, kein To-do.
Fasse nichts zusammen, was getrennte Arbeit war, und erfinde nichts dazu. Titel kurz auf Deutsch.
Datum: nutze Angaben im Text ("letzte Woche Dienstag", "Anfang November", "KW 47") relativ zu heute. Ohne Angabe: null.
Thema: ordne ähnliche Punkte demselben Thema zu, nutze vorhandene Themennamen wenn passend, sonst kurze neue (2 bis 5 Wörter).
Bereich aus: ${areas.join(", ")}.
is_win nur für wirklich große Erfolge (z. B. ein Projekt abgeschlossen, eine kaputte Schnittstelle repariert).`;
  const prompt = [
    `Heute ist ${format(new Date(), "EEEE, yyyy-MM-dd", { locale: de })}. Er hat am ${s.werk_start} mit Salesforce angefangen.`,
    `Vorhandene Themen: ${list.map((t) => t.name).join("; ") || "keine"}`,
    "",
    "Text:",
    text,
  ].join("\n");
  const raw = await generate(s.claude_model, system, prompt, SCHEMA);
  const j = JSON.parse(raw) as { items: BackfillItem[] };
  return (j.items ?? [])
    .filter((x) => x.title?.trim())
    .map((x) => ({
      kind: (["erledigt", "offen", "notiz"].includes(x.kind) ? x.kind : "erledigt") as BackfillItem["kind"],
      title: x.title.trim(),
      text: x.text?.trim() || null,
      date: /^\d{4}-\d{2}-\d{2}$/.test(x.date ?? "") && x.date! <= dayKey() ? x.date : null,
      topic: x.topic?.trim() || null,
      area: x.area?.trim() || null,
      person: x.person?.trim() || null,
      is_win: !!x.is_win,
    }));
}

/** Datum ohne Uhrzeit: Mittag, damit es nicht durch Zeitzonen auf den Vortag rutscht. */
const noon = (day: string | null) => (day ? new Date(day + "T12:00:00").toISOString() : new Date().toISOString());

export async function applyBackfill(items: BackfillItem[]) {
  const d = await db();
  const topicIds = new Map<string, number>();
  const counts = { erledigt: 0, offen: 0, notiz: 0 };
  for (const it of items) {
    let topicId: number | null = null;
    if (it.topic) {
      const k = it.topic.toLowerCase();
      if (topicIds.has(k)) topicId = topicIds.get(k)!;
      else {
        const ex = await topics.findByName(it.topic);
        if (ex) topicId = ex.id;
        else {
          const dates = items.filter((x) => x.topic?.toLowerCase() === k).map((x) => noon(x.date)).sort();
          const allDone = items.filter((x) => x.topic?.toLowerCase() === k).every((x) => x.kind !== "offen");
          const r = await d.execute("INSERT INTO topics(name, area, status, created_at, last_activity) VALUES ($1,$2,$3,$4,$5)", [
            it.topic,
            it.area,
            allDone ? "erledigt" : "in_arbeit",
            dates[0],
            dates[dates.length - 1],
          ]);
          topicId = r.lastInsertId!;
        }
        topicIds.set(k, topicId);
      }
    }
    const personId = await people.upsert(it.person);
    const at = noon(it.date);
    if (it.kind === "notiz") {
      await d.execute("INSERT INTO entries(original, topic_id, person_id, source, ai_state, created_at) VALUES ($1,$2,$3,'nachgetragen','uebernommen',$4)", [
        it.text ? `${it.title}\n${it.text}` : it.title,
        topicId,
        personId,
        at,
      ]);
    } else {
      await d.execute("INSERT INTO tasks(title, notes, topic_id, person_id, is_win, done_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)", [
        it.title,
        it.text,
        topicId,
        personId,
        it.is_win ? 1 : 0,
        it.kind === "erledigt" ? at : null,
        at,
      ]);
    }
    counts[it.kind]++;
  }
  changed();
  return counts;
}
