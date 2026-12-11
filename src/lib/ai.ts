/**
 * Gemini sortiert Notizen ein. Der Originaltext ist zu diesem Zeitpunkt längst gespeichert;
 * die KI macht nur einen Vorschlag, der bestätigt (oder automatisch übernommen) wird.
 * Nur Text verlässt den Rechner, und nur wenn ein Schlüssel hinterlegt ist.
 */
import { format } from "date-fns";
import { de } from "date-fns/locale";
import { entries, joinPath, knowledge, nodePath, nodes, PATH_SEP, people, phaseOf, placements, search, setTopicNode, tasks, topics, type Entry, type Knowledge, type Phase, type Suggestion, type TreeNode } from "./repo";
import { changed } from "./store";
import { isTauri } from "./utils";
import type { Settings } from "./settings";

export const AI_KEY_NAME = "anthropic_api_key";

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
export const listModels = () => invoke<string[]>("claude_models");

/** Mortel-Schemas (Großbuchstaben-Typen, nullable) → JSON Schema für Claudes strukturierte Ausgabe.
 *  Jedes Objekt: alle Felder sind Pflicht (optionale dürfen null sein), keine weiteren Felder. */
export function toJsonSchema(node: any): any {
  if (!node || typeof node !== "object") return node;
  const out: any = {};
  const t = typeof node.type === "string" ? node.type.toLowerCase() : undefined;
  if (t) out.type = t;
  if (node.description) out.description = node.description;
  if (node.enum) out.enum = node.enum;
  if (t === "object") {
    out.properties = {};
    for (const [k, v] of Object.entries(node.properties ?? {})) out.properties[k] = toJsonSchema(v);
    out.required = Object.keys(out.properties);
    out.additionalProperties = false;
  }
  if (t === "array") out.items = toJsonSchema(node.items ?? { type: "STRING" });
  if (node.nullable) {
    const { description, ...rest } = out;
    return description ? { description, anyOf: [rest, { type: "null" }] } : { anyOf: [rest, { type: "null" }] };
  }
  return out;
}

const DEFAULT_MODEL = "claude-opus-5-5";

/** Fragt Claude. Mit `schema` kommt garantiert JSON in dieser Form zurück. */
export function generate(model: string, system: string, prompt: string, schema?: object, effort?: "low" | "medium" | "high") {
  const m = model?.startsWith("claude-") ? model : DEFAULT_MODEL;
  return invoke<string>("claude_generate", { model: m, system, prompt, schema: schema ? toJsonSchema(schema) : null, effort: effort ?? null });
}

const SCHEMA = {
  type: "OBJECT",
  properties: {
    topic_id: { type: "INTEGER", nullable: true, description: "id eines vorhandenen Themas, falls die Notiz eindeutig dazu gehört" },
    new_topic: { type: "STRING", nullable: true, description: "kurzer Name für ein neues Thema, nur wenn kein vorhandenes passt" },
    area: { type: "STRING", nullable: true, description: "veraltet, leer lassen" },
    category: { type: "STRING", nullable: true, description: "Hauptordner, z. B. Hardware, Software, Installation, Implementierung, Salesforce" },
    subcategory: { type: "STRING", nullable: true, description: "Unterordner im Hauptordner, z. B. PC-Installation, Drucker, Lizenzen" },
    path: {
      type: "ARRAY",
      nullable: true,
      items: { type: "STRING" },
      description: "Nur wenn Leanders Baum mit Strängen vorhanden ist: Platz des Themas, beginnt mit genau einem seiner Stränge, z. B. [\"Software\", \"Salesforce\", \"Features\"]",
    },
    notes: { type: "STRING", nullable: true, description: "Infos für die Notizen des Themas: Fakten aus der Notiz als kurze Stichpunkte (je Zeile mit '• '), dazu höchstens 1-2 Zeilen Deutung mit 'Vermutlich: ' oder 'Tipp: '" },
    clean: { type: "STRING", description: "die Notiz minimal aufgeräumt" },
    person: { type: "STRING", nullable: true, description: "wer hat angefragt oder ist beteiligt, nur wenn genannt" },
    questions: {
      type: "ARRAY",
      description: "0 bis 2 Fragen an Leander, deren Antwort bei dieser und künftigen ähnlichen Aufgaben hilft",
      items: {
        type: "OBJECT",
        properties: {
          question: { type: "STRING", description: "kurze, allgemeingültige Frage, z. B. 'Was muss auf Konstruktions-PCs installiert werden?'" },
          why: { type: "STRING", nullable: true, description: "ein halber Satz, wofür die Antwort künftig hilft" },
        },
        required: ["question"],
      },
    },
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
- Wissen: Du bekommst Leanders gesammeltes Wissen (Frage und Antwort). Nutze es aktiv: Wenn es zur Notiz passt, schlage daraus konkrete Teilaufgaben vor (z. B. die Programme, die laut Wissen auf einen Konstruktions-PC gehören) und schreibe Warnungen in "notes" mit "Pass auf: ..." (z. B. Lizenz vorher bestellen, Treiber, Rechte). Erfinde kein Wissen, das nicht dasteht.
- "questions": Stelle 0 bis 2 Fragen, wenn Leander Wissen hat, das du brauchst, um solche Aufgaben künftig selbst vorzubereiten: wiederkehrende Abläufe, Standard-Software, Ansprechpartner, Besonderheiten der Firma. Allgemeingültig formulieren ("Was muss auf Konstruktions-PCs installiert werden?"), nicht zur einzelnen Notiz ("Wann ist der Termin?"). Keine Frage, die das vorhandene Wissen oder die offenen Fragen schon abdecken. Lieber keine Frage als eine unnötige.
Antworte ausschließlich im vorgegebenen JSON-Format.`;

/** Beantwortetes Wissen als Text für Prompts: das Passende zuerst, insgesamt begrenzt. */
export async function knowledgeContext(text: string, max = 40) {
  const all = await knowledge.answered();
  let pick: Knowledge[] = all;
  if (all.length > max) {
    const hits = (await search(text)).filter((h) => h.kind === "knowledge").map((h) => h.ref_id);
    const byHit = hits.map((id) => all.find((k) => k.id === id)).filter(Boolean) as Knowledge[];
    pick = [...new Set([...byHit, ...all])].slice(0, max);
  }
  return pick.map((k) => `F: ${k.question}${k.area ? ` (${k.area})` : ""}\nA: ${(k.answer ?? "").slice(0, 600)}`);
}

/** Leanders Baum und seine letzten Umsortierungen als Prompt-Zeilen */
export async function treeContext() {
  const all = await nodes.list();
  const strands = all.filter((n) => n.parent_id == null);
  if (!strands.length) return null;
  const paths = all.map((n) => nodePath(n.id, all).join(" › ")).sort();
  const moves = await placements.recent(40);
  return {
    all,
    strands: strands.map((n) => n.name),
    lines: [
      `Leanders Stränge (nur diese als erste Ebene, keine neuen erfinden): ${strands.map((n) => n.name).join(", ")}.`,
      `Vorhandene Äste im Baum:`,
      ...paths.slice(0, 200),
      ...(moves.length
        ? [`So hat Leander selbst umsortiert (daraus lernen, ähnliche Themen genauso einordnen):`, ...moves.map((m) => `- "${m.topic_name}": ${m.from_path || "ohne Platz"} → ${m.to_path}`)]
        : []),
    ],
  };
}

const TREE_RULES = `
- Baum: Wenn Leanders Stränge angegeben sind, gib "path" an: zuerst genau einer seiner Stränge, dann vorhandene Äste darunter (gleiche Schreibweise). Neue Äste nur, wenn nichts passt; höchstens 4 Ebenen; Äste sind Systeme oder Arten von Arbeit (z. B. "Salesforce", "Features", "Wartung", "PCs"), keine Themen. Richte dich stark danach, wie Leander selbst umsortiert hat.`;

export async function structure(e: Entry, s: Settings): Promise<Suggestion> {
  const list = await topics.list({ status: "aktiv" });
  const all = await topics.list();
  const areas = JSON.parse(s.areas || "[]") as string[];
  const folders = [...new Set(all.map((t) => t.area).filter(Boolean) as string[])].sort();
  const today = new Date();
  const know = await knowledgeContext(e.original);
  const openQ = await knowledge.open();
  const tree = await treeContext();
  const prompt = [
    `Heute ist ${format(today, "EEEE, yyyy-MM-dd", { locale: de })}.`,
    ...(tree ? tree.lines : []),
    `Bisherige Bereiche aus den Einstellungen (als Hauptordner nutzbar): ${areas.join(", ") || "keine"}.`,
    `Vorhandene Ordner (Hauptordner › Unterordner):`,
    ...(folders.length ? folders.slice(0, 120) : ["(noch keine)"]),
    `Vorhandene Themen (id | Name | Ordner):`,
    ...list.slice(0, 80).map((t) => `${t.id} | ${t.name} | ${t.area ?? "-"}`),
    "",
    `Leanders Wissen:`,
    ...(know.length ? know : ["(noch nichts)"]),
    `Offene Fragen (nicht nochmal stellen):`,
    ...(openQ.length ? openQ.slice(0, 60).map((k) => `- ${k.question}`) : ["(keine)"]),
    "",
    `Notiz:`,
    e.original,
  ].join("\n");
  const raw = await generate(s.claude_model, SYSTEM + TREE_RULES, prompt, SCHEMA);
  const j = JSON.parse(raw) as Partial<Suggestion>;
  const path = tree && j.path?.length && tree.strands.some((n) => n.toLowerCase() === j.path![0].trim().toLowerCase()) ? j.path.map((x) => x.trim()).filter(Boolean).slice(0, 5) : null;
  const valid = j.topic_id && list.some((t) => t.id === j.topic_id) ? j.topic_id : null;
  return {
    topic_id: valid,
    new_topic: valid ? null : j.new_topic?.trim() || null,
    area: path ? path.join(PATH_SEP) : (joinPath(j.category, j.subcategory) ?? j.area ?? null),
    path,
    category: j.category?.trim() || null,
    subcategory: j.subcategory?.trim() || null,
    notes: j.notes?.trim() || null,
    clean: (j.clean ?? "").trim() || e.original,
    person: j.person?.trim() || null,
    questions: (j.questions ?? []).filter((x) => x.question?.trim()).slice(0, 2).map((x) => ({ question: x.question.trim(), why: x.why?.trim() || null })),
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
  knowledgeIds?: number[];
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
  // Platz im Baum: für neue Themen und Themen, die noch keinen haben
  if (topicId) {
    const tp = await topics.get(topicId);
    const path = (sug.area ?? sug.path?.join(PATH_SEP))?.split("›").map((x) => x.trim()).filter(Boolean);
    if (tp && !tp.node_id && path?.length) {
      const nodeId = await nodes.ensurePath(path);
      if (nodeId) await setTopicNode(topicId, nodeId);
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
  // Fragen fürs Wissen
  const knowledgeIds: number[] = [];
  const area = sug.area ?? (topicId ? (await topics.get(topicId))?.area : null) ?? null;
  for (const qq of sug.questions ?? []) {
    const id = await knowledge.ask({ question: qq.question, why: qq.why, area, topic_id: topicId, task_id: taskIds[0] ?? null });
    if (id) knowledgeIds.push(id);
  }
  changed();
  return { entryId: e.id, createdTopic, taskIds, knowledgeIds, prev, topicBefore };
}

export async function undoApply(u: Undo) {
  for (const id of u.knowledgeIds ?? []) await knowledge.remove(id);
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
  const raw = await generate(s.claude_model, system, prompt, ORDER_SCHEMA);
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
    s.claude_model,
    "Fasse Leanders Arbeitstag in 3 bis 5 kurzen, freundlichen Sätzen auf Deutsch zusammen. Sachlich, ohne Floskeln, in der Du-Form. Hebe hervor, was geschafft wurde, und nenne offene Punkte für morgen.",
    lines.join("\n"),
  );
}

/* ---------- Wissen: Fragen sammeln und Fragen beantworten ---------- */

const QUESTIONS_SCHEMA = {
  type: "OBJECT",
  properties: {
    questions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          question: { type: "STRING" },
          why: { type: "STRING", nullable: true },
          topic_id: { type: "INTEGER", nullable: true },
          task_id: { type: "INTEGER", nullable: true },
        },
        required: ["question"],
      },
    },
  },
  required: ["questions"],
};

/** Gemini schaut über die offenen Aufgaben und stellt Fragen, deren Antworten künftig Arbeit sparen. */
export async function collectQuestions(s: Settings, max = 8) {
  const open = (await tasks.open()).slice(0, 150);
  const know = await knowledgeContext("", 60);
  const openQ = await knowledge.open();
  const prompt = [
    `Offene Aufgaben (Aufgaben-id | Titel | Thema-id | Thema | Ordner):`,
    ...open.map((t) => `${t.id} | ${t.title} | ${t.topic_id ?? "-"} | ${t.topic_name ?? "-"} | ${t.topic_area ?? "-"}`),
    "",
    `Schon bekanntes Wissen:`,
    ...(know.length ? know : ["(noch nichts)"]),
    `Schon gestellte offene Fragen:`,
    ...(openQ.length ? openQ.map((k) => `- ${k.question}`) : ["(keine)"]),
  ].join("\n");
  const system = `Du bist Leanders Assistent (IT-Fachinformatiker, Salesforce-Admin und allgemeine IT in einer Firma). Du willst seine Aufgaben künftig selbst vorbereiten können: Teilaufgaben vorschlagen und ihn warnen ("Pass auf: ..."). Dafür fehlt dir Firmenwissen, das nur er hat.
Stelle bis zu ${max} Fragen, deren Antworten bei vielen seiner Aufgaben helfen: wiederkehrende Abläufe (z. B. "Was gehört zur Einrichtung eines neuen Mitarbeiter-PCs?"), Standard-Software je Abteilung (z. B. "Was muss auf Konstruktions-PCs installiert werden?"), Ansprechpartner, Freigaben, Salesforce-Besonderheiten (Sandbox, Deployments, Profile), typische Stolpersteine.
- Allgemeingültig, kurz, eine Sache pro Frage, Deutsch, Du-Form.
- Nichts, was das Wissen oder die offenen Fragen schon abdecken.
- Gib die passende Aufgaben-id und Thema-id an, aus der die Frage entstanden ist.
- "why": halber Satz, wobei die Antwort künftig hilft.`;
  const raw = await generate(s.claude_model, system, prompt, QUESTIONS_SCHEMA);
  const j = JSON.parse(raw) as { questions: { question: string; why?: string | null; topic_id?: number | null; task_id?: number | null }[] };
  let n = 0;
  for (const qq of (j.questions ?? []).slice(0, max)) {
    const task = qq.task_id ? open.find((t) => t.id === qq.task_id) : undefined;
    const topicId = task?.topic_id ?? (qq.topic_id && open.some((t) => t.topic_id === qq.topic_id) ? qq.topic_id : null);
    const area = topicId ? ((await topics.get(topicId))?.area ?? null) : null;
    if (await knowledge.ask({ question: qq.question, why: qq.why, topic_id: topicId, task_id: task?.id ?? null, area })) n++;
  }
  changed();
  return n;
}

export interface AskAnswer {
  answer: string;
  known: boolean;
  sources: { kind: "knowledge" | "task" | "topic" | "entry"; id: number; label: string }[];
}

/** "Frag Mortel": beantwortet eine Frage aus Wissen, Aufgaben, Themen und Notizen. */
export async function askMortel(question: string, s: Settings): Promise<AskAnswer> {
  const hits = (await search(question)).slice(0, 25);
  const ctx: string[] = [];
  const sources: AskAnswer["sources"] = [];
  for (const h of hits) {
    if (h.kind === "knowledge") {
      const k = await knowledge.get(h.ref_id);
      if (k) {
        ctx.push(`[W${k.id}] Wissen: ${k.question}\n${k.answer ?? ""}`);
        sources.push({ kind: "knowledge", id: k.id, label: k.question });
      }
    } else if (h.kind === "task") {
      const t = await tasks.get(h.ref_id);
      if (t) {
        ctx.push(`[A${t.id}] Aufgabe${t.done_at ? " (erledigt)" : " (offen)"}${t.due ? `, fällig ${t.due}` : ""}: ${t.title}${t.topic_name ? ` · Thema ${t.topic_name}` : ""}${t.notes ? `\n${t.notes}` : ""}`);
        sources.push({ kind: "task", id: t.id, label: t.title });
      }
    } else if (h.kind === "topic") {
      const t = await topics.get(h.ref_id);
      if (t) {
        ctx.push(`[T${t.id}] Thema ${t.name} (${t.status}${t.area ? `, ${t.area}` : ""})${t.description ? `\n${t.description.slice(0, 1200)}` : ""}`);
        sources.push({ kind: "topic", id: t.id, label: t.name });
      }
    } else {
      const e = await entries.get(h.ref_id);
      if (e) {
        ctx.push(`[N${e.id}] Notiz vom ${e.created_at.slice(0, 10)}: ${(e.clean || e.original).slice(0, 800)}`);
        sources.push({ kind: "entry", id: e.id, label: (e.clean || e.original).replace(/\s+/g, " ").slice(0, 80) });
      }
    }
  }
  // Allgemeine Fragen ("was muss ich alles machen?") brauchen den Überblick über offene Aufgaben
  const open = (await tasks.open()).slice(0, 60);
  const know = await knowledgeContext(question, 30);
  const prompt = [
    `Heute ist ${format(new Date(), "EEEE, yyyy-MM-dd", { locale: de })}.`,
    `Frage: ${question}`,
    "",
    `Passende Fundstellen:`,
    ...(ctx.length ? ctx : ["(keine)"]),
    "",
    `Leanders Wissen:`,
    ...(know.length ? know : ["(noch nichts)"]),
    "",
    `Offene Aufgaben (Überblick):`,
    ...open.map((t) => `[A${t.id}] ${t.title}${t.due ? ` (fällig ${t.due})` : ""}${t.topic_name ? ` · ${t.topic_name}` : ""}`),
  ].join("\n");
  const system = `Du bist Mortel, Leanders Arbeits-Gedächtnis. Beantworte seine Frage kurz und konkret auf Deutsch, in der Du-Form, nur aus den gegebenen Daten (Wissen, Aufgaben, Themen, Notizen). Stichpunkte mit "• " sind gut. Nenne Fristen. Wenn etwas laut Wissen wichtig ist, schreibe "Pass auf: ...".
Wenn die Daten die Frage nicht beantworten, sag das ehrlich in einem Satz und setze known auf false. Erfinde nichts.`;
  const raw = await generate(s.claude_model, system, prompt, {
    type: "OBJECT",
    properties: { answer: { type: "STRING" }, known: { type: "BOOLEAN" } },
    required: ["answer", "known"],
  });
  const j = JSON.parse(raw) as { answer: string; known: boolean };
  return { answer: (j.answer ?? "").trim(), known: !!j.known, sources: sources.slice(0, 6) };
}

/* ---------- Tagesplan ---------- */

export const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
export const toHHMM = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(Math.round(min % 60)).padStart(2, "0")}`;

export interface PlanProposal {
  note: string;
  blocks: { task_id: number | null; title: string | null; start: string; minutes: number; lane: number; note: string | null }[];
}

/** Startzeit für den Plan: jetzt (auf 15 Minuten aufgerundet), frühestens Arbeitsbeginn */
export function planStart(s: Settings) {
  const now = new Date();
  const n = Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15;
  return Math.max(toMin(s.day_start), n);
}

/** Einfacher Plan ohne KI: Fälliges zuerst, je 45 Minuten, Pause um 12. */
export async function simplePlan(s: Settings, fixed: { start: string; minutes: number }[]): Promise<PlanProposal> {
  const open = (await tasks.open()).filter((t) => !t.done_at);
  const today = format(new Date(), "yyyy-MM-dd");
  const pick = [...open.filter((t) => t.due && t.due <= today), ...open.filter((t) => t.due && t.due > today).slice(0, 3)].slice(0, 6);
  const end = toMin(s.day_end);
  const busy = fixed.map((f) => [toMin(f.start), toMin(f.start) + f.minutes] as const);
  let t = planStart(s);
  const blocks: PlanProposal["blocks"] = [];
  for (const k of pick) {
    const len = Math.min(120, Math.max(30, Math.round(((k.effort_hours ?? 0.75) * 60) / 15) * 15));
    for (const [a, b] of busy) if (t < b && t + len > a) t = b;
    if (t + len > end) break;
    blocks.push({ task_id: k.id, title: null, start: toHHMM(t), minutes: len, lane: 0, note: null });
    t += len + 15;
  }
  return { note: pick.length ? "Fälliges zuerst. Schieb die Blöcke, wie es für dich passt." : "Heute ist nichts fällig. Plane dir ein, was dich weiterbringt.", blocks };
}

const PLAN_SCHEMA = {
  type: "OBJECT",
  properties: {
    note: { type: "STRING", description: "1 bis 2 Sätze: wie der Tag aufgebaut ist und warum, Du-Form" },
    blocks: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          task_id: { type: "INTEGER", nullable: true },
          title: { type: "STRING", nullable: true, description: "nur für Blöcke ohne Aufgabe, z. B. 'Mittagspause' oder 'Puffer'" },
          start: { type: "STRING", description: "HH:MM" },
          minutes: { type: "INTEGER" },
          lane: { type: "INTEGER", description: "0 = Hauptarbeit, 1 = läuft nebenher (z. B. Installation, Upload, Warten auf Rückmeldung)" },
          note: { type: "STRING", nullable: true, description: "kurzer Hinweis, z. B. 'während die Installation läuft' oder 'Pass auf: ...'" },
        },
        required: ["start", "minutes", "lane"],
      },
    },
  },
  required: ["note", "blocks"],
};

/** Gemini schlägt einen Tagesplan vor. Feste Blöcke (Termine) bleiben, wo sie sind. */
export async function planDay(s: Settings, fixed: { title: string | null; start: string; minutes: number }[]): Promise<PlanProposal> {
  const open = (await tasks.open()).slice(0, 90);
  const tl = await topics.list({ status: "aktiv" });
  const tmap = new Map(tl.map((t) => [t.id, t]));
  const know = await knowledgeContext(open.map((t) => t.title).join(" "), 20);
  const start = planStart(s);
  const prompt = [
    `Heute ist ${format(new Date(), "EEEE, yyyy-MM-dd", { locale: de })}. Es ist ${format(new Date(), "HH:mm")}.`,
    `Plane von ${toHHMM(start)} bis ${s.day_end}.`,
    `Feste Termine (nicht verschieben, nichts darüber legen):`,
    ...(fixed.length ? fixed.map((f) => `${f.start} für ${f.minutes} Min: ${f.title ?? "Termin"}`) : ["(keine)"]),
    "",
    `Offene Aufgaben (id | Titel | Frist | Thema | Phase | wartet auf | geschätzte Stunden):`,
    ...open.map((t) => {
      const tp = t.topic_id ? tmap.get(t.topic_id) : undefined;
      return `${t.id} | ${t.title} | ${t.due ?? "-"} | ${tp?.name ?? "-"} | ${tp ? phaseOf(tp) : "-"} | ${tp?.blocker ?? "-"} | ${t.effort_hours ?? "-"}`;
    }),
    "",
    `Leanders Wissen:`,
    ...(know.length ? know : ["(noch nichts)"]),
  ].join("\n");
  const system = `Du planst Leanders Arbeitstag (IT und Salesforce-Admin) als Zeitleiste. Ziel: realistisch, nicht überladen, er soll sich nicht verzetteln.
- Zuerst Überfälliges und heute Fälliges, dann was andere blockiert oder schnell erledigt ist, dann ein größerer Fokusblock für ein Thema in Umsetzung.
- Ähnliches zusammenlegen (z. B. mehrere Salesforce-Kleinigkeiten in einen Block hintereinander).
- Dinge, die von selbst laufen (Installationen, Updates, Datenimporte, Sandbox-Refresh, auf Rückmeldung warten), in lane 1 legen und parallel eine Aufgabe in lane 0 planen. Im note sagen, was währenddessen geht.
- Aufgaben, deren Thema "wartet" ist, nur einplanen, wenn man selbst etwas tun kann (z. B. nachhaken).
- Blöcke 15 bis 120 Minuten, auf 15 Minuten gerundet. Höchstens 70 Prozent der Zeit verplanen, Puffer lassen. Mittagspause um 12 Uhr, 30 Minuten, falls in der Zeit.
- Nutze das Wissen für Hinweise ("Pass auf: ...").
- Keine Überschneidungen in lane 0. Deutsch.`;
  const raw = await generate(s.claude_model, system, prompt, PLAN_SCHEMA);
  const j = JSON.parse(raw) as PlanProposal;
  const ids = new Set(open.map((t) => t.id));
  return {
    note: (j.note ?? "").trim(),
    blocks: (j.blocks ?? [])
      .filter((b) => /^\d{1,2}:\d{2}$/.test(b.start) && (b.task_id ? ids.has(b.task_id) : b.title))
      .map((b) => ({
        task_id: b.task_id ?? null,
        title: b.task_id ? null : b.title,
        start: toHHMM(toMin(b.start)),
        minutes: Math.min(240, Math.max(15, Math.round((b.minutes || 30) / 15) * 15)),
        lane: b.lane === 1 ? 1 : 0,
        note: b.note?.trim() || null,
      })),
  };
}

/* ---------- Lage: wo stehe ich überall? ---------- */

export interface Lage {
  at: string;
  focus: string;
  combos: { title: string; topic_ids: number[]; why: string }[];
  parallel: { text: string; topic_ids: number[] }[];
}

const LAGE_SCHEMA = {
  type: "OBJECT",
  properties: {
    topics: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "INTEGER" },
          phase: { type: "STRING", enum: ["idee", "richtung", "umsetzung", "wartet"] },
          blocker: { type: "STRING", nullable: true, description: "nur bei wartet: worauf oder auf wen, 2 bis 6 Wörter" },
        },
        required: ["id", "phase"],
      },
    },
    focus: { type: "STRING", description: "2 bis 3 kurze Sätze: wo Leander gerade steht und wo die Richtung fehlt. Du-Form." },
    combos: {
      type: "ARRAY",
      description: "Themen, die man zusammen erledigen kann",
      items: {
        type: "OBJECT",
        properties: { title: { type: "STRING" }, topic_ids: { type: "ARRAY", items: { type: "INTEGER" } }, why: { type: "STRING" } },
        required: ["title", "topic_ids", "why"],
      },
    },
    parallel: {
      type: "ARRAY",
      description: "Was nebenher geht: 'X braucht noch A, währenddessen kannst du B'",
      items: {
        type: "OBJECT",
        properties: { text: { type: "STRING" }, topic_ids: { type: "ARRAY", items: { type: "INTEGER" } } },
        required: ["text", "topic_ids"],
      },
    },
  },
  required: ["topics", "focus", "combos", "parallel"],
};

/** Gemini schätzt alle offenen Themen ein: Phase, worauf sie warten, was zusammenpasst, was nebenher geht. */
export async function assessLage(s: Settings): Promise<Lage> {
  const list = (await topics.list({ status: "aktiv" })).slice(0, 150);
  const titles = await Promise.all(list.map((t) => tasks.forTopic(t.id).then((ks) => ks.filter((k) => !k.done_at).slice(0, 5).map((k) => k.title + (k.due ? ` (bis ${k.due})` : "")))));
  const prompt = [
    `Heute ist ${format(new Date(), "yyyy-MM-dd")}.`,
    `Themen (id | Name | Ordner | Status | zuletzt bewegt | Notizen-Anfang | offene Aufgaben):`,
    ...list.map((t, i) => `${t.id} | ${t.name} | ${t.area ?? "-"} | ${t.status} | ${t.last_activity.slice(0, 10)} | ${(t.description ?? "").replace(/\s+/g, " ").slice(0, 160)} | ${titles[i].join("; ") || "-"}`),
  ].join("\n");
  const system = `Du verschaffst Leander (IT und Salesforce-Admin) einen Überblick auf einen Blick über alle seine offenen Themen.
- Phase je Thema: "idee" (nur gedacht, noch keine konkreten Schritte), "richtung" (es fehlt eine Entscheidung, Anforderung oder Klärung, bevor es weitergeht), "umsetzung" (klar, was zu tun ist), "wartet" (hängt an jemand anderem, an Lieferung, Lizenz, Rückmeldung). Bei "wartet" kurz worauf.
- combos: bis zu 5 Gruppen von Themen, die man in einem Rutsch erledigen kann (gleiches System, gleicher Ort, gleiche Person, gleicher Deployment-Schritt). Nur echte Treffer.
- parallel: bis zu 5 Hinweise, was nebenher geht, z. B. "Testrechner: Installation läuft lange, währenddessen kannst du im Flow Angebotsfreigabe weitermachen" oder "Lizenz für X fehlt noch, solange kannst du Y vorbereiten".
- Kurz, konkret, Deutsch, Du-Form.`;
  const raw = await generate(s.claude_model, system, prompt, LAGE_SCHEMA);
  const j = JSON.parse(raw) as { topics: { id: number; phase: Phase; blocker?: string | null }[] } & Omit<Lage, "at">;
  const ids = new Set(list.map((t) => t.id));
  for (const r of j.topics ?? []) {
    if (!ids.has(r.id) || !["idee", "richtung", "umsetzung", "wartet"].includes(r.phase)) continue;
    await topics.setPhase(r.id, r.phase, r.phase === "wartet" ? (r.blocker ?? null) : null);
  }
  const clean = (a: number[]) => (a ?? []).filter((id) => ids.has(id));
  return {
    at: new Date().toISOString(),
    focus: (j.focus ?? "").trim(),
    combos: (j.combos ?? []).map((c) => ({ ...c, topic_ids: clean(c.topic_ids) })).filter((c) => c.topic_ids.length > 1),
    parallel: (j.parallel ?? []).map((p) => ({ ...p, topic_ids: clean(p.topic_ids) })),
  };
}

/* ---------- Workbench: Themen in Leanders Baum einsortieren ---------- */

const TREE_SCHEMA = {
  type: "OBJECT",
  properties: {
    topics: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { id: { type: "INTEGER" }, path: { type: "ARRAY", items: { type: "STRING" } } },
        required: ["id", "path"],
      },
    },
  },
  required: ["topics"],
};

/** Gemini hängt Themen ohne Platz (oder alle) in Leanders Baum. Stränge bleiben, wie er sie angelegt hat. */
export async function sortIntoTree(s: Settings, all = false) {
  const tree = await treeContext();
  if (!tree) return { placed: 0, before: [] as { id: number; node_id: number | null }[] };
  const list = (await topics.list({ status: "aktiv" })).filter((t) => all || !t.node_id).slice(0, 160);
  if (!list.length) return { placed: 0, before: [] };
  const titles = await Promise.all(list.map((t) => tasks.forTopic(t.id).then((ks) => ks.filter((k) => !k.done_at).slice(0, 4).map((k) => k.title))));
  const prompt = [
    ...tree.lines,
    "",
    `Themen zum Einsortieren (id | Name | bisheriger Ordner | einige Aufgaben):`,
    ...list.map((t, i) => `${t.id} | ${t.name} | ${t.area ?? "-"} | ${titles[i].join("; ") || "-"}`),
  ].join("\n");
  const system = `Du sortierst Leanders Themen (IT und Salesforce-Admin) in seinen Arbeitsbaum ein. Der Baum hat oben seine Stränge, darunter Äste, ganz unten hängen die Themen.
- Jeder Pfad beginnt mit genau einem seiner Stränge (gleiche Schreibweise). Keine neuen Stränge.
- Darunter 1 bis 3 Äste: zuerst das System oder der Bereich (z. B. "Salesforce", "proALPHA", "PCs", "Drucker", "Server"), dann wenn sinnvoll die Art der Arbeit (z. B. "Wartung", "Features", "Berechtigungen"). Nutze vorhandene Äste, fasse Ähnliches zusammen, keine Äste mit nur leicht anderem Namen.
- Richte dich stark danach, wie Leander selbst umsortiert hat.
- Für jedes Thema genau ein Eintrag. Deutsch.`;
  const raw = await generate(s.claude_model, system, prompt, TREE_SCHEMA);
  const j = JSON.parse(raw) as { topics: { id: number; path: string[] }[] };
  const nodeList: TreeNode[] = await nodes.list();
  const before: { id: number; node_id: number | null }[] = [];
  for (const r of j.topics ?? []) {
    const t = list.find((x) => x.id === r.id);
    if (!t || !r.path?.length) continue;
    const nodeId = await nodes.ensurePath(r.path, nodeList);
    if (!nodeId || nodeId === t.node_id) continue;
    before.push({ id: t.id, node_id: t.node_id ?? null });
    await setTopicNode(t.id, nodeId);
  }
  changed();
  return { placed: before.length, before };
}
