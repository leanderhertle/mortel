/**
 * Claude-Handoffs (Übergabe-Notizen) aus einer PDF einlesen.
 * Der Text wird in Teile geschnitten, Gemini macht pro Teil daraus Themen, erledigte Arbeit
 * (mit geschätztem Aufwand), offene Punkte und eine Doku-Zusammenfassung.
 */
import { format } from "date-fns";
import { de } from "date-fns/locale";
import { generate } from "./ai";
import { db } from "./db";
import { dayKey } from "./dates";
import { topics } from "./repo";
import type { Settings } from "./settings";
import { changed } from "./store";

export async function pdfToPages(buf: ArrayBuffer): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const c = await p.getTextContent();
    let t = "";
    for (const it of c.items as any[]) {
      if (!("str" in it)) continue;
      t += it.str + (it.hasEOL ? "\n" : "");
    }
    pages.push(t);
  }
  return pages;
}

/** Seiten zu Teilen von höchstens ~maxChars Zeichen bündeln (an Seitengrenzen). */
export function chunkPages(pages: string[], maxChars = 24000): string[] {
  const out: string[] = [];
  let cur = "";
  for (const p of pages) {
    if (cur && cur.length + p.length > maxChars) {
      out.push(cur);
      cur = "";
    }
    cur += p + "\n";
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/**
 * Text an den Überschriften der Handoffs zerschneiden. Eine Überschrift ist eine kurze Zeile mit
 * "Stand TT.MM.JJJJ", z. B. "Account Engagement (Pardot) – Strang AE (Stand 08.12.2026)".
 * Findet sich so etwas kaum, wird wie bisher nach Seiten gebündelt.
 */
const MONTHS = "jan(?:uar)?|feb(?:ruar)?|mär(?:z)?|maerz|apr(?:il)?|mai|jun(?:i)?|jul(?:i)?|aug(?:ust)?|sep(?:t(?:ember)?)?|okt(?:ober)?|nov(?:ember)?|dez(?:ember)?";
const DATE = `(?:\\d{1,2}\\.\\s?\\d{1,2}\\.(?:\\s?\\d{2,4})?|\\d{1,2}\\.?\\s+(?:${MONTHS})\\.?\\s+\\d{2,4}|\\d{4}-\\d{2}-\\d{2})`;
const HEAD_RE = new RegExp(`\\bStand\\s*(?:vom|am|:|-|–)?\\s*${DATE}`, "i");

/** Ist die Zeile eine Handoff-Überschrift (enthält vorne "Stand <Datum>")? */
export function isHandoffHead(l: string) {
  const t = l.trim();
  if (!t || t.length > 400) return false;
  const m = HEAD_RE.exec(t);
  return !!m && (t.length <= 160 || m.index < 40);
}

export function splitHandoffs(pages: string[]): { parts: string[]; byHeading: boolean } {
  // "Stand:" allein in einer Zeile mit der nächsten Zeile verbinden
  const raw = pages.join("\n").split("\n");
  const lines: string[] = [];
  for (let k = 0; k < raw.length; k++) {
    if (/^\s*Stand\s*(?:vom|am|:)?\s*$/i.test(raw[k]) && k + 1 < raw.length) {
      lines.push(raw[k].trim() + " " + raw[k + 1].trim());
      k++;
    } else lines.push(raw[k]);
  }
  const parts: string[] = [];
  let cur: string[] = [];
  for (const l of lines) {
    if (isHandoffHead(l) && cur.some((x) => x.trim())) {
      // Der erste Block vor der ersten Überschrift gehört zum ersten Handoff
      if (parts.length || cur.some(isHandoffHead)) {
        parts.push(cur.join("\n"));
        cur = [];
      }
    }
    cur.push(l);
  }
  if (cur.some((x) => x.trim())) parts.push(cur.join("\n"));
  if (parts.length < 3) return { parts: chunkPages(pages), byHeading: false };
  return { parts, byHeading: true };
}

/** Kurzer Titel eines erkannten Handoffs für die Liste im Import */
export function handoffLabel(part: string) {
  const ls = part.split("\n").map((x) => x.trim()).filter(Boolean);
  const head = ls.find(isHandoffHead) ?? ls[0] ?? "";
  const idx = ls.indexOf(head);
  const prev = idx > 0 ? ls[idx - 1] : "";
  const label = prev && prev.length < 120 && !isHandoffHead(prev) ? `${prev} · ${head}` : head;
  return label.length > 140 ? label.slice(0, 137) + "…" : label;
}

export interface HandoffItem {
  kind: "erledigt" | "offen";
  title: string;
  detail: string | null;
  date: string | null;
  hours: number | null;
  code: string | null;
  is_win: boolean;
}
export interface HandoffStrand {
  topic: string;
  area: string | null;
  date: string | null;
  summary: string;
  items: HandoffItem[];
}

const SCHEMA = {
  type: "OBJECT",
  properties: {
    strands: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          topic: { type: "STRING", description: "Thema/Strang, kurz, z. B. 'Account Engagement (Pardot)'" },
          area: { type: "STRING", nullable: true },
          date: { type: "STRING", nullable: true, description: "Stand-Datum des Handoffs, YYYY-MM-DD" },
          summary: { type: "STRING", description: "Doku-Zusammenfassung: Stand, wichtigste Befunde, Bewertung. 3 bis 8 Sätze, Deutsch." },
          items: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                kind: { type: "STRING", enum: ["erledigt", "offen"] },
                title: { type: "STRING" },
                detail: { type: "STRING", nullable: true },
                date: { type: "STRING", nullable: true, description: "YYYY-MM-DD" },
                hours: { type: "NUMBER", nullable: true, description: "geschätzter Aufwand in Stunden, nur bei erledigt" },
                code: { type: "STRING", nullable: true, description: "Kürzel wie AE2, falls vorhanden" },
                is_win: { type: "BOOLEAN" },
              },
              required: ["kind", "title", "is_win"],
            },
          },
        },
        required: ["topic", "summary", "items"],
      },
    },
  },
  required: ["strands"],
};

const SYSTEM = `Du liest Übergabe-Notizen (Handoffs), die Claude für Leander geschrieben hat. Leander ist seit einigen Wochen Salesforce-Admin. Die Notizen beschreiben je einen Arbeitsstrang mit Stand-Datum, Befunden, Bewertung und offenen Punkten.
Mach daraus pro Strang:
- topic: kurzer Themenname. Nutze einen vorhandenen Namen, wenn es derselbe Strang ist.
- summary: knappe Doku (was ist der Stand, was wurde festgestellt).
- items "erledigt": jede abgeschlossene Arbeit, auch Analysen ("Account Engagement in Prod analysiert und bewertet"), Klärungen, Umsetzungen. Titel kurz mit Verb, Deutsch. hours: realistischer Aufwand, den ein externer Salesforce-Berater dafür abrechnen würde (0.5 bis 16). Als erledigt markierte offene Punkte (durchgestrichen, "erledigt") gehören hierher.
- items "offen": noch offene Punkte, mit Kürzel (code) falls vorhanden.
- is_win nur für wirklich große Meilensteine.
Erfinde nichts. Wenn derselbe Strang mehrfach mit verschiedenen Ständen vorkommt, nimm jeden Stand als eigenen Eintrag mit seinem Datum. Meist ist es genau ein Handoff, dann gib genau einen Strang zurück. Lass keinen Handoff aus.`;

export async function analyzeChunk(text: string, s: Settings, knownTopics: string[]): Promise<HandoffStrand[]> {
  const prompt = [
    `Heute ist ${format(new Date(), "EEEE, yyyy-MM-dd", { locale: de })}.`,
    `Bereiche: ${JSON.parse(s.areas || "[]").join(", ")}.`,
    `Vorhandene Themen: ${knownTopics.join("; ") || "keine"}`,
    "",
    "Handoff-Text:",
    text,
  ].join("\n");
  let raw: string;
  try {
    raw = await generate(s.ai_model, SYSTEM, prompt, SCHEMA);
  } catch (e) {
    // Zu viele Anfragen auf einmal (kostenloser Schlüssel): kurz warten, einmal nochmal
    if (!/429|RESOURCE_EXHAUSTED|quota|überlastet|503/i.test(String(e))) throw e;
    await new Promise((r) => setTimeout(r, 25000));
    raw = await generate(s.ai_model, SYSTEM, prompt, SCHEMA);
  }
  const j = JSON.parse(raw) as { strands: HandoffStrand[] };
  const okDate = (d: string | null | undefined) => (/^\d{4}-\d{2}-\d{2}$/.test(d ?? "") && d! <= dayKey() ? d! : null);
  return (j.strands ?? [])
    .filter((x) => x.topic?.trim())
    .map((x) => ({
      topic: x.topic.trim(),
      area: x.area?.trim() || null,
      date: okDate(x.date),
      summary: (x.summary ?? "").trim(),
      items: (x.items ?? [])
        .filter((i) => i.title?.trim())
        .map((i) => ({
          kind: i.kind === "offen" ? "offen" : "erledigt",
          title: i.title.trim(),
          detail: i.detail?.trim() || null,
          date: okDate(i.date) ?? okDate(x.date),
          hours: i.kind === "offen" ? null : typeof i.hours === "number" && i.hours > 0 ? Math.min(i.hours, 40) : null,
          code: i.code?.trim() || null,
          is_win: !!i.is_win,
        })),
    }));
}

export async function existingTopicNames() {
  return (await topics.list({})).map((t) => t.name);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9äöüß]+/g, " ").trim();
const noon = (day: string | null) => (day ? new Date(day + "T12:00:00").toISOString() : new Date().toISOString());

export async function applyHandoffs(strands: HandoffStrand[], keep: (s: number, i: number) => boolean) {
  const d = await db();
  const ids = new Map<string, number>();
  let done = 0;
  let open = 0;
  let docs = 0;
  for (const [si, st] of strands.entries()) {
    const k = norm(st.topic);
    let tid = ids.get(k);
    if (!tid) {
      const ex = await topics.findByName(st.topic);
      if (ex) tid = ex.id;
      else {
        const r = await d.execute("INSERT INTO topics(name, area, status, created_at, last_activity) VALUES ($1,$2,'in_arbeit',$3,$4)", [
          st.topic,
          st.area,
          noon(st.date),
          noon(st.date),
        ]);
        tid = r.lastInsertId!;
      }
      ids.set(k, tid);
    }
    if (st.summary) {
      const r = await d.execute(
        "INSERT OR IGNORE INTO entries(original, topic_id, source, ai_state, created_at, source_key) VALUES ($1,$2,'handoff','uebernommen',$3,$4)",
        [`Handoff ${st.topic}${st.date ? " (Stand " + st.date + ")" : ""}\n${st.summary}`, tid, noon(st.date), `handoff-doc:${k}:${st.date ?? "?"}`],
      );
      docs += r.rowsAffected;
    }
    for (const [ii, it] of st.items.entries()) {
      if (!keep(si, ii)) continue;
      // offene Punkte mit Kürzel nur einmal pro Thema, erledigte pro Titel und Tag
      const key = it.kind === "offen" ? `handoff-open:${k}:${it.code ? norm(it.code) : norm(it.title)}` : `handoff-done:${k}:${norm(it.title)}:${it.date ?? "?"}`;
      const at = noon(it.date);
      // Ein offener Punkt (z. B. "AE1"), der jetzt als erledigt auftaucht, wird abgehakt statt doppelt angelegt
      if (it.kind === "erledigt" && it.code) {
        const openKey = `handoff-open:${k}:${norm(it.code)}`;
        const ex = await d.select<{ id: number; done_at: string | null }>("SELECT id, done_at FROM tasks WHERE source_key = $1", [openKey]);
        if (ex[0]) {
          if (!ex[0].done_at) {
            await d.execute("UPDATE tasks SET done_at = $1, effort_hours = coalesce($2, effort_hours) WHERE id = $3", [at, it.hours, ex[0].id]);
            done++;
          }
          continue;
        }
      }
      const r = await d.execute(
        `INSERT OR IGNORE INTO tasks(title, notes, topic_id, is_win, effort_hours, done_at, created_at, source_key) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [it.code ? `${it.code}: ${it.title}` : it.title, it.detail, tid, it.is_win ? 1 : 0, it.hours, it.kind === "erledigt" ? at : null, at, key],
      );
      if (r.rowsAffected) it.kind === "erledigt" ? done++ : open++;
    }
  }
  changed();
  return { done, open, docs };
}
