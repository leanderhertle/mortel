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
import { type HandoffDoc, type HandoffPoint } from "./handoffParse";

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
  /** ganzer Text des Handoffs, wird als Doku-Eintrag am Thema gespeichert */
  text?: string;
  code?: string | null;
  finished?: boolean;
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
    raw = await generate(s.claude_model, SYSTEM, prompt, SCHEMA);
  } catch (e) {
    // Zu viele Anfragen auf einmal (kostenloser Schlüssel): kurz warten, einmal nochmal
    if (!/429|RESOURCE_EXHAUSTED|quota|überlastet|503/i.test(String(e))) throw e;
    await new Promise((r) => setTimeout(r, 25000));
    raw = await generate(s.claude_model, SYSTEM, prompt, SCHEMA);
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

const okDay = (d: string | null | undefined) => (/^\d{4}-\d{2}-\d{2}$/.test(d ?? "") && d! <= dayKey() ? d! : null);

async function generateRetry(s: Settings, system: string, prompt: string, schema: object) {
  try {
    return await generate(s.claude_model, system, prompt, schema);
  } catch (e) {
    // Zu viele Anfragen auf einmal (kostenloser Schlüssel): kurz warten, einmal nochmal
    if (!/429|RESOURCE_EXHAUSTED|quota|überlastet|503/i.test(String(e))) throw e;
    await new Promise((r) => setTimeout(r, 25000));
    return await generate(s.claude_model, system, prompt, schema);
  }
}

/** Ein Handoff ohne KI: Thema aus der Überschrift, Punkte aus dem Text */
export function strandFromDoc(doc: HandoffDoc, points: HandoffPoint[]): HandoffStrand {
  return {
    topic: doc.name,
    area: null,
    date: okDay(doc.date),
    summary: "",
    text: doc.text,
    code: doc.code,
    finished: doc.finished,
    items: points.map((p) => ({
      kind: p.done || doc.finished ? "erledigt" : "offen",
      title: p.title,
      detail: p.detail,
      date: okDay(doc.date),
      hours: null,
      code: p.code,
      is_win: false,
    })),
  };
}

const DOC_SCHEMA = {
  type: "OBJECT",
  properties: {
    name: { type: "STRING", description: "Themenname, kurz (2 bis 6 Wörter), nah an der Überschrift, Tippfehler und abgeschnittene Buchstaben korrigiert" },
    summary: { type: "STRING", description: "Doku: Stand, wichtigste Befunde, Bewertung. 3 bis 6 Sätze, Deutsch." },
    done: {
      type: "ARRAY",
      description: "abgeschlossene Arbeit",
      items: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING" },
          detail: { type: "STRING", nullable: true },
          date: { type: "STRING", nullable: true, description: "YYYY-MM-DD" },
          hours: { type: "NUMBER", description: "Aufwand, den ein externer Salesforce-Berater abrechnen würde (0.5 bis 16)" },
          code: { type: "STRING", nullable: true },
          is_win: { type: "BOOLEAN" },
        },
        required: ["title", "hours", "is_win"],
      },
    },
    open: {
      type: "ARRAY",
      description: "offene Punkte, die NICHT schon in der mitgegebenen Liste stehen",
      items: {
        type: "OBJECT",
        properties: { title: { type: "STRING" }, detail: { type: "STRING", nullable: true }, code: { type: "STRING", nullable: true } },
        required: ["title"],
      },
    },
  },
  required: ["name", "summary", "done", "open"],
};

const DOC_SYSTEM = `Du liest EINE Übergabe-Notiz (Handoff), die Claude für Leander geschrieben hat. Leander ist seit einigen Wochen Salesforce-Admin. Der Handoff wird zu genau EINEM Thema in seiner Aufgaben-App. Teile ihn nicht auf.
- name: kurzer Themenname nah an der Überschrift.
- summary: knappe Doku, was ist der Stand, was wurde festgestellt.
- done: jede abgeschlossene Arbeit (Analysen, Klärungen, Umsetzungen, Imports), Titel kurz mit Verb, Deutsch, mit realistischem Aufwand in Stunden. Steht ein Punkt aus der mitgegebenen Liste offener Punkte im Text als erledigt, gib ihn mit seinem Kürzel hier an.
- open: nur offene Punkte, die in der mitgegebenen Liste fehlen. Meist leer.
- is_win nur für wirklich große Meilensteine.
Erfinde nichts.`;

/** Ein Handoff mit Gemini: Name, Doku, erledigte Arbeit mit Aufwand. Die offenen Punkte kommen aus dem Text. */
export async function analyzeDoc(doc: HandoffDoc, points: HandoffPoint[], s: Settings): Promise<HandoffStrand> {
  const base = strandFromDoc(doc, points);
  const pieces = chunkPages(doc.text.split(/\n(?=\S)/), 24000);
  const list = points.length ? points.map((p) => `- ${p.done ? "[erledigt] " : ""}${p.code ? p.code + " " : ""}${p.title}`).join("\n") : "(keine gefunden)";
  let name = "";
  let summary = "";
  const done: HandoffItem[] = [];
  const extra: HandoffItem[] = [];
  for (const [n, piece] of pieces.entries()) {
    const prompt = [
      `Heute ist ${format(new Date(), "EEEE, yyyy-MM-dd", { locale: de })}.`,
      `Überschrift: ${doc.heading}`,
      pieces.length > 1 ? `Das ist Teil ${n + 1} von ${pieces.length} dieses Handoffs.` : "",
      "Offene Punkte, die schon erkannt sind:",
      list,
      "",
      "Handoff-Text:",
      piece,
    ].join("\n");
    const j = JSON.parse(await generateRetry(s, DOC_SYSTEM, prompt, DOC_SCHEMA)) as {
      name?: string;
      summary?: string;
      done?: { title: string; detail?: string | null; date?: string | null; hours?: number; code?: string | null; is_win?: boolean }[];
      open?: { title: string; detail?: string | null; code?: string | null }[];
    };
    if (!name && j.name?.trim()) name = j.name.trim();
    if (j.summary?.trim()) summary = summary ? summary + "\n\n" + j.summary.trim() : j.summary.trim();
    for (const i of j.done ?? [])
      if (i.title?.trim())
        done.push({
          kind: "erledigt",
          title: i.title.trim(),
          detail: i.detail?.trim() || null,
          date: okDay(i.date) ?? base.date,
          hours: typeof i.hours === "number" && i.hours > 0 ? Math.min(i.hours, 40) : null,
          code: i.code?.trim() || null,
          is_win: !!i.is_win,
        });
    for (const i of j.open ?? [])
      if (i.title?.trim()) extra.push({ kind: "offen", title: i.title.trim(), detail: i.detail?.trim() || null, date: base.date, hours: null, code: i.code?.trim() || null, is_win: false });
  }
  const sameCode = (a: string | null, b: string | null) => !!a && !!b && a.replace(/-/g, "").toUpperCase() === b.replace(/-/g, "").toUpperCase();
  const items = [...base.items];
  for (const it of done) {
    const hit = items.find((x) => sameCode(x.code, it.code));
    if (hit) {
      hit.kind = "erledigt";
      hit.hours = it.hours;
      hit.date = it.date;
      continue;
    }
    items.push(it);
  }
  // Zusätzliche offene Punkte von Gemini nur, wenn im Text selbst keine Liste gefunden wurde
  if (!points.length) for (const it of extra) if (!items.some((x) => sameCode(x.code, it.code))) items.push(it);
  return { ...base, topic: name && name.length <= 70 ? name : base.topic, summary, items };
}

/**
 * Frühere Handoff-Importe entfernen (Aufgaben und Doku-Einträge aus dem Import). Themen, die
 * danach leer sind und nur aus dem Import stammten, verschwinden auch. Alles andere bleibt.
 */
export async function removeHandoffImports() {
  const d = await db();
  const t1 = await d.select<{ topic_id: number }>("SELECT DISTINCT topic_id FROM tasks WHERE source_key LIKE 'handoff-%' AND topic_id IS NOT NULL", []);
  const t2 = await d.select<{ topic_id: number }>("SELECT DISTINCT topic_id FROM entries WHERE source = 'handoff' AND topic_id IS NOT NULL", []);
  const ids = [...new Set([...t1, ...t2].map((x) => x.topic_id))];
  const rt = await d.execute(["DELETE", "FROM tasks WHERE source_key LIKE 'handoff-%'"].join(" "), []);
  const re = await d.execute(["DELETE", "FROM entries WHERE source = 'handoff'"].join(" "), []);
  let removedTopics = 0;
  for (const id of ids) {
    const left = await d.select<{ n: number }>(
      "SELECT (SELECT count(*) FROM tasks WHERE topic_id = $1) + (SELECT count(*) FROM entries WHERE topic_id = $1) + (SELECT count(*) FROM knowledge WHERE topic_id = $1) AS n",
      [id],
    );
    if ((left[0]?.n ?? 0) === 0) {
      await d.execute(["DELETE", "FROM topics WHERE id = $1"].join(" "), [id]);
      removedTopics++;
    }
  }
  changed();
  return { tasks: rt.rowsAffected, entries: re.rowsAffected, topics: removedTopics };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9äöüß]+/g, " ").trim();
const noon = (day: string | null) => (day ? new Date(day + "T12:00:00").toISOString() : new Date().toISOString());

export async function applyHandoffs(strands: HandoffStrand[], keep: (s: number, i: number) => boolean) {
  const d = await db();
  const ids = new Map<string, number>();
  const created: number[] = [];
  let done = 0;
  let open = 0;
  let docs = 0;
  for (const [si, st] of strands.entries()) {
    const k = norm(st.topic);
    let tid = ids.get(k);
    const hasOpen = st.items.some((it, ii) => it.kind === "offen" && keep(si, ii));
    if (!tid) {
      const ex = await topics.findByName(st.topic);
      if (ex) {
        tid = ex.id;
        if (st.summary && !ex.description) await d.execute("UPDATE topics SET description = $1 WHERE id = $2", [st.summary, tid]);
      } else {
        const r = await d.execute("INSERT INTO topics(name, area, status, description, created_at, last_activity, done_at) VALUES ($1,$2,$3,$4,$5,$6,$7)", [
          st.topic,
          st.area,
          st.finished && !hasOpen ? "erledigt" : "in_arbeit",
          st.summary || null,
          noon(st.date),
          noon(st.date),
          st.finished && !hasOpen ? noon(st.date) : null,
        ]);
        tid = r.lastInsertId!;
        created.push(tid);
      }
      ids.set(k, tid);
    }
    if (st.text || st.summary) {
      // Ganzer Handoff als Doku am Thema (durchsuchbar), Gemini-Zusammenfassung als aufgeräumte Fassung
      const head = `Handoff ${st.topic}${st.code ? " (Strang " + st.code + ")" : ""}${st.date ? ", Stand " + st.date : ""}`;
      const r = await d.execute(
        "INSERT OR IGNORE INTO entries(original, clean, topic_id, source, ai_state, created_at, source_key) VALUES ($1,$2,$3,'handoff','uebernommen',$4,$5)",
        [st.text ? `${head}\n\n${st.text}` : `${head}\n${st.summary}`, st.summary || null, tid, noon(st.date), `handoff-doc:${k}:${st.date ?? "?"}`],
      );
      docs += r.rowsAffected;
    }
    for (const [ii, it] of st.items.entries()) {
      if (!keep(si, ii)) continue;
      const key = `handoff-${it.kind === "offen" || it.code ? "open" : "done"}:${k}:${it.code ? norm(it.code) : norm(it.title)}${it.kind === "erledigt" && !it.code ? ":" + (it.date ?? "?") : ""}`;
      const at = noon(it.date);
      // Gleicher Punkt schon da (früherer Import): erledigt nachziehen statt doppelt anlegen
      const ex = await d.select<{ id: number; done_at: string | null }>("SELECT id, done_at FROM tasks WHERE source_key = $1", [key]);
      if (ex[0]) {
        if (it.kind === "erledigt" && !ex[0].done_at) {
          await d.execute("UPDATE tasks SET done_at = $1, effort_hours = coalesce($2, effort_hours) WHERE id = $3", [at, it.hours, ex[0].id]);
          done++;
        }
        continue;
      }
      const r = await d.execute(
        `INSERT OR IGNORE INTO tasks(title, notes, topic_id, is_win, effort_hours, done_at, created_at, source_key) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [it.code ? `${it.code}: ${it.title}` : it.title, it.detail, tid, it.is_win ? 1 : 0, it.hours, it.kind === "erledigt" ? at : null, at, key],
      );
      if (r.rowsAffected) it.kind === "erledigt" ? done++ : open++;
    }
  }
  changed();
  return { done, open, docs, topics: ids.size, created: created.length };
}
