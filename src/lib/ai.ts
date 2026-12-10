/**
 * Gemini sortiert Notizen ein. Der Originaltext ist zu diesem Zeitpunkt längst gespeichert;
 * die KI macht nur einen Vorschlag, der bestätigt (oder automatisch übernommen) wird.
 * Nur Text verlässt den Rechner, und nur wenn ein Schlüssel hinterlegt ist.
 */
import { format } from "date-fns";
import { de } from "date-fns/locale";
import { entries, people, tasks, topics, type Entry, type Suggestion } from "./repo";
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
    area: { type: "STRING", nullable: true, description: "Bereich für ein neues Thema, aus der Liste" },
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

const SYSTEM = `Du hilfst Leander, einem IT-Fachinformatiker, der als Salesforce-Admin arbeitet, seine schnell hingekritzelten Arbeitsnotizen zu sortieren.
Regeln:
- Ordne die Notiz einem vorhandenen Thema zu, wenn sie klar dazugehört (gib dessen id an). Sonst schlage einen kurzen, sprechenden neuen Themennamen vor (2 bis 5 Wörter, Deutsch). Wenn die Notiz zu allgemein ist, gib weder id noch neues Thema an.
- "clean": korrigiere Tippfehler und Abkürzungen behutsam, schreibe ganze Sätze. Erfinde nichts dazu, lass nichts weg. Deutsch.
- Aufgaben nur, wenn wirklich etwas zu tun ist. Titel kurz und mit Verb ("Flow-Trigger prüfen"). Leere Liste, wenn nichts zu tun ist.
- Fristen nur, wenn genannt (z. B. "bis Freitag", "morgen", "nächste Woche"). Rechne relativ zum heutigen Datum. "nächste Woche" = Montag der nächsten Woche.
- Person nur, wenn jemand namentlich genannt ist, der etwas angefragt hat oder beteiligt ist.
Antworte ausschließlich im vorgegebenen JSON-Format.`;

export async function structure(e: Entry, s: Settings): Promise<Suggestion> {
  const list = await topics.list({ status: "aktiv" });
  const areas = JSON.parse(s.areas || "[]") as string[];
  const today = new Date();
  const prompt = [
    `Heute ist ${format(today, "EEEE, yyyy-MM-dd", { locale: de })}.`,
    `Bereiche: ${areas.join(", ") || "keine"}.`,
    `Vorhandene Themen (id | Name | Bereich):`,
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
    area: j.area ?? null,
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
  return { entryId: e.id, createdTopic, taskIds, prev };
}

export async function undoApply(u: Undo) {
  for (const id of u.taskIds) await tasks.remove(id);
  await entries.update(u.entryId, { ...u.prev, ai_state: "vorschlag" });
  if (u.createdTopic) await topics.remove(u.createdTopic);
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
