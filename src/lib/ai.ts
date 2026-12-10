/**
 * Gemini sortiert Notizen ein. Der Originaltext ist zu diesem Zeitpunkt längst gespeichert;
 * die KI macht nur einen Vorschlag, der bestätigt (oder automatisch übernommen) wird.
 * Nur Text verlässt den Rechner, und nur wenn ein Schlüssel hinterlegt ist.
 */
import { format } from "date-fns";
import { de } from "date-fns/locale";
import { entries, joinPath, people, tasks, topics, type Entry, type Suggestion } from "./repo";
import { changed } from "./store";
import { isTauri } from "./utils";
import type { Settings } from "./settings";

export const AI_KEY_NAME = "gemini_api_key";

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export async function hasKey(): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>("secret_exists", { name: AI_KEY_NAME });
}
export const setKey = (value: string) => invoke<void>("secret_set", { name: AI_KEY_NAME, value });
export const deleteKey = () => invoke<void>("secret_delete", { name: AI_KEY_NAME });
export const listModels = () => invoke<string[]>("gemini_models");

export function generate(model: string, system: string, prompt: string, schema?: object) {
  return invoke<string>("gemini_generate", { model, system, prompt, schema: schema ?? null });
}

const SCHEMA = {
  type: "OBJECT",
  properties: {
    topic_id: { type: "INTEGER", nullable: true, description: "id eines vorhandenen Themas, falls die Notiz eindeutig dazu gehört" },
    new_topic: { type: "STRING", nullable: true, description: "kurzer Name für ein neues Thema, nur wenn kein vorhandenes passt" },
    area: { type: "STRING", nullable: true, description: "veraltet, leer lassen" },
    category: { type: "STRING", nullable: true, description: "Hauptordner, z. B. Hardware, Software, Installation, Implementierung, Salesforce" },
    subcategory: { type: "STRING", nullable: true, description: "Unterordner im Hauptordner, z. B. PC-Installation, Drucker, Lizenzen" },
    notes: { type: "STRING", nullable: true, description: "Infos für die Notizen des Themas: Fakten aus der Notiz als kurze Stichpunkte (je Zeile mit '• '), dazu höchstens 1-2 Zeilen Deutung mit 'Vermutlich: ' oder 'Tipp: '" },
    clean: { type: "STRING", description: "die Notiz minimal aufgeräumt" },
    person: { type: "STRING", nullable: true, description: "wer hat angefragt oder ist beteiligt, nur wenn genannt" },
    tasks: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING" },
          due: { type: "STRING", nullable: true, description: "YYYY-MM-DD" },
          due_time: { type: "STRING", nullable: true, description: "HH:MM" },
        },
        required: ["title"],
      },
    },
  },
  required: ["clean", "tasks"],
};

const SYSTEM = `Du hilfst Leander, einem IT-Fachinformatiker, der als Salesforce-Admin und für allgemeine IT arbeitet, seine schnell hingekritzelten Arbeitsnotizen zu sortieren. Er will dabei nicht nachdenken müssen: Du baust für ihn eine saubere Ordnerstruktur auf.
Struktur: Hauptordner › Unterordner › Thema › Aufgaben.
Regeln:
- Ordne die Notiz einem vorhandenen Thema zu, wenn sie klar dazugehört (gib dessen id an). Sonst schlage ein neues Thema vor. Ein Thema ist ein konkreter Vorgang, Name nach dem Muster "Was + für wen/was", 2 bis 6 Wörter, Deutsch, z. B. "PC vorbereiten C. Keppeler", "Drucker 2. OG tauschen", "Flow Angebotsfreigabe". Wenn die Notiz zu allgemein ist, gib weder id noch neues Thema an.
- Ordner: Wähle Hauptordner und Unterordner. Nutze vorhandene Ordner, wenn sie passen (gleiche Schreibweise). Neue Unterordner sind erlaubt, wenn nichts passt. Neue Hauptordner nur, wenn wirklich keiner passt; halte es bei höchstens 8 Hauptordnern. Typische Hauptordner: Hardware, Software, Installation, Implementierung, Salesforce, Schnittstellen, Support, Doku. Unterordner sind Arten von Arbeit, z. B. "PC-Installation", "Drucker", "Lizenzen", "Flows", "Berechtigungen". Auch bei einem vorhandenen Thema gib die Ordner an, in denen es liegt oder liegen sollte.
- "notes": Schreibe alles Wissenswerte aus der Notiz als kurze Stichpunkte für die Notizen des Themas (Namen, Geräte, Termine, Anforderungen, Besonderheiten). Füge höchstens 1-2 Zeilen eigene Deutung hinzu, klar markiert mit "Vermutlich:" oder "Tipp:" (z. B. was typischerweise noch dazugehört). Leer, wenn es nichts Neues gibt.
- "clean": korrigiere Tippfehler und Abkürzungen behutsam, schreibe ganze Sätze. Erfinde nichts dazu, lass nichts weg. Deutsch.
- Aufgaben nur, wenn wirklich etwas zu tun ist. Titel kurz und mit Verb ("Flow-Trigger prüfen"). Leere Liste, wenn nichts zu tun ist.
- Fristen nur, wenn genannt (z. B. "bis Freitag", "morgen", "nächste Woche"). Rechne relativ zum heutigen Datum. "nächste Woche" = Montag der nächsten Woche.
- Person nur, wenn jemand namentlich genannt ist, der etwas angefragt hat oder beteiligt ist.
Antworte ausschließlich im vorgegebenen JSON-Format.`;

export async function structure(e: Entry, s: Settings): Promise<Suggestion> {
  const list = await topics.list({ status: "aktiv" });
  const all = await topics.list();
  const areas = JSON.parse(s.areas || "[]") as string[];
  const folders = [...new Set(all.map((t) => t.area).filter(Boolean) as string[])].sort();
  const today = new Date();
  const prompt = [
    `Heute ist ${format(today, "EEEE, yyyy-MM-dd", { locale: de })}.`,
    `Bisherige Bereiche aus den Einstellungen (als Hauptordner nutzbar): ${areas.join(", ") || "keine"}.`,
    `Vorhandene Ordner (Hauptordner › Unterordner):`,
    ...(folders.length ? folders.slice(0, 120) : ["(noch keine)"]),
    `Vorhandene Themen (id | Name | Ordner):`,
    ...list.slice(0, 80).map((t) => `${t.id} | ${t.name} | ${t.area ?? "-"}`),
    "",
    `Notiz:`,
    e.original,
  ].join("\n");
  const raw = await generate(s.ai_model, SYSTEM, prompt, SCHEMA);
  const j = JSON.parse(raw) as Partial<Suggestion>;
  const valid = j.topic_id && list.some((t) => t.id === j.topic_id) ? j.topic_id : null;
  return {
    topic_id: valid,
    new_topic: valid ? null : j.new_topic?.trim() || null,
    area: joinPath(j.category, j.subcategory) ?? j.area ?? null,
    category: j.category?.trim() || null,
    subcategory: j.subcategory?.trim() || null,
    notes: j.notes?.trim() || null,
    clean: (j.clean ?? "").trim() || e.original,
    person: j.person?.trim() || null,
    tasks: (j.tasks ?? []).filter((t) => t.title?.trim()).map((t) => ({
      title: t.title.trim(),
      due: /^\d{4}-\d{2}-\d{2}$/.test(t.due ?? "") ? t.due! : null,
      due_time: /^\d{2}:\d{2}$/.test(t.due_time ?? "") ? t.due_time! : null,
    })),
  };
}

export interface Undo {
  entryId: number;
  createdTopic: number | null;
  topicBefore?: { id: number; area: string | null; description: string | null } | null;
  taskIds: number[];
  prev: Pick<Entry, "topic_id" | "clean" | "person_id" | "ai_state">;
}

/** Übernimmt einen (ggf. bearbeiteten) Vorschlag. Gibt zurück, was zum Rückgängigmachen nötig ist. */
export async function applySuggestion(e: Entry, sug: Suggestion): Promise<Undo> {
  const prev = { topic_id: e.topic_id, clean: e.clean, person_id: e.person_id, ai_state: e.ai_state };
  let topicId = sug.topic_id ?? e.topic_id;
  let createdTopic: number | null = null;
  if (!topicId && sug.new_topic) {
    const ex = await topics.findByName(sug.new_topic);
    if (ex) topicId = ex.id;
    else topicId = createdTopic = await topics.create({ name: sug.new_topic, area: sug.area, status: "in_arbeit" });
  }
  // Ordner und Notizen am Thema
  let topicBefore: Undo["topicBefore"] = null;
  if (topicId) {
    const tp = await topics.get(topicId);
    if (tp) {
      const patch: { area?: string | null; description?: string | null } = {};
      if (sug.area && (!tp.area || createdTopic)) patch.area = sug.area;
      if (sug.notes) {
        const head = format(new Date(), "d. MMMM", { locale: de });
        patch.description = [tp.description?.trim(), `${head}:\n${sug.notes.trim()}`].filter(Boolean).join("\n\n");
      }
      if (Object.keys(patch).length) {
        if (!createdTopic) topicBefore = { id: tp.id, area: tp.area, description: tp.description };
        await topics.update(tp.id, patch);
      }
    }
  }
  const personId = await people.upsert(sug.person);
  await entries.update(e.id, {
    topic_id: topicId ?? null,
    clean: sug.clean !== e.original ? sug.clean : null,
    person_id: personId,
    ai_state: "uebernommen",
  }, true);
  const taskIds: number[] = [];
  for (const t of sug.tasks) {
    taskIds.push(await tasks.create({ title: t.title, due: t.due, due_time: t.due_time, topic_id: topicId, entry_id: e.id, person_id: personId }));
  }
  changed();
  return { entryId: e.id, createdTopic, taskIds, prev, topicBefore };
}

export async function undoApply(u: Undo) {
  for (const id of u.taskIds) await tasks.remove(id);
  await entries.update(u.entryId, { ...u.prev, ai_state: "vorschlag" });
  if (u.createdTopic) await topics.remove(u.createdTopic);
  if (u.topicBefore) await topics.update(u.topicBefore.id, { area: u.topicBefore.area, description: u.topicBefore.description });
}

/* ---------- Vorhandene Themen in Ordner sortieren ---------- */

const ORDER_SCHEMA = {
  type: "OBJECT",
  properties: {
    topics: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { id: { type: "INTEGER" }, category: { type: "STRING" }, subcategory: { type: "STRING", nullable: true } },
        required: ["id", "category"],
      },
    },
  },
  required: ["topics"],
};

/** Lässt Gemini alle offenen Themen in Hauptordner › Unterordner einsortieren. Gibt die alten Werte zum Rückgängigmachen zurück. */
export async function organizeTopics(s: Settings) {
  const list = (await topics.list({ status: "aktiv" })).slice(0, 200);
  if (!list.length) return { changed: 0, before: [] as { id: number; area: string | null }[] };
  const titles = await Promise.all(list.map((t) => tasks.forTopic(t.id).then((ks) => ks.slice(0, 5).map((k) => k.title))));
  const areas = JSON.parse(s.areas || "[]") as string[];
  const prompt = [
    `Bisherige Bereiche: ${areas.join(", ")}.`,
    `Themen (id | Name | bisheriger Ordner | einige Aufgaben):`,
    ...list.map((t, i) => `${t.id} | ${t.name} | ${t.area ?? "-"} | ${titles[i].join("; ")}`),
  ].join("\n");
  const system = `Du baust für Leander (IT und Salesforce-Admin) eine klare Ordnerstruktur für seine Themen: Hauptordner › Unterordner.
- Höchstens 8 Hauptordner, z. B. Hardware, Software, Installation, Implementierung, Salesforce, Schnittstellen, Support, Doku. Übernimm bisherige Bereiche, wenn sie sinnvoll sind.
- Unterordner sind Arten von Arbeit (z. B. "PC-Installation", "Flows", "Berechtigungen", "Datenqualität", "Setup-Änderungen"). Fasse ähnliche Themen im selben Unterordner zusammen, keine Unterordner mit nur leicht anderem Namen.
- Gib für jedes Thema genau einen Eintrag zurück. Deutsch.`;
  const raw = await generate(s.ai_model, system, prompt, ORDER_SCHEMA);
  const j = JSON.parse(raw) as { topics: { id: number; category: string; subcategory?: string | null }[] };
  const before: { id: number; area: string | null }[] = [];
  for (const r of j.topics ?? []) {
    const t = list.find((x) => x.id === r.id);
    const path = joinPath(r.category, r.subcategory);
    if (!t || !path || path === t.area) continue;
    before.push({ id: t.id, area: t.area });
    await topics.update(t.id, { area: path });
  }
  changed();
  return { changed: before.length, before };
}

export async function undoOrganize(before: { id: number; area: string | null }[]) {
  for (const b of before) await topics.update(b.id, { area: b.area });
  changed();
}

export const parseSuggestion = (e: Entry): Suggestion | null => {
  try {
    return e.ai_suggestion ? (JSON.parse(e.ai_suggestion) as Suggestion) : null;
  } catch {
    return null;
  }
};

/** Kurze Zusammenfassung für den Tagesabschluss. */
export async function summarizeDay(s: Settings, lines: string[]) {
  return generate(
    s.ai_model,
    "Fasse Leanders Arbeitstag in 3 bis 5 kurzen, freundlichen Sätzen auf Deutsch zusammen. Sachlich, ohne Floskeln, in der Du-Form. Hebe hervor, was geschafft wurde, und nenne offene Punkte für morgen.",
    lines.join("\n"),
  );
}
