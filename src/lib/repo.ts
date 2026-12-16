/** Alle Lese- und Schreibzugriffe auf die Daten an einer Stelle. */
import { db } from "./db";
import { dayKey, nowIso, plusDays } from "./dates";
import { changed } from "./store";

export type Status = "offen" | "in_arbeit" | "wartet" | "erledigt";
export const STATUS: { id: Status; label: string; color: string }[] = [
  { id: "offen", label: "Offen", color: "var(--color-dim)" },
  { id: "in_arbeit", label: "In Arbeit", color: "var(--acc)" },
  { id: "wartet", label: "Wartet", color: "var(--color-warn)" },
  { id: "erledigt", label: "Erledigt", color: "var(--color-ok)" },
];
export const statusOf = (s: Status) => STATUS.find((x) => x.id === s) ?? STATUS[0];

export interface Topic {
  id: number;
  name: string;
  area: string | null;
  status: Status;
  description: string | null;
  is_win: number;
  created_at: string;
  last_activity: string;
  done_at: string | null;
  open_tasks?: number;
  entry_count?: number;
  phase?: Phase | null;
  blocker?: string | null;
  node_id?: number | null;
  wb_dx?: number;
  wb_dy?: number;
}

export type Phase = "idee" | "richtung" | "umsetzung" | "wartet";
export const PHASES: { id: Phase; label: string; hint: string }[] = [
  { id: "idee", label: "Idee", hint: "erst mal gedacht, noch nichts entschieden" },
  { id: "richtung", label: "Richtung fehlt", hint: "da braucht es eine Entscheidung oder Klärung" },
  { id: "umsetzung", label: "In Umsetzung", hint: "klar, was zu tun ist" },
  { id: "wartet", label: "Wartet", hint: "hängt an jemand anderem oder an etwas" },
];
/** Phase eines Themas; ohne Einschätzung grob aus dem Status abgeleitet */
export const phaseOf = (t: Pick<Topic, "phase" | "status">): Phase =>
  t.phase ?? (t.status === "wartet" ? "wartet" : t.status === "in_arbeit" ? "umsetzung" : "idee");

export type AiState = "neu" | "vorschlag" | "uebernommen" | "verworfen" | "aus" | "fehler";
export interface Suggestion {
  topic_id: number | null;
  new_topic: string | null;
  area: string | null;
  clean: string;
  person: string | null;
  tasks: { title: string; due: string | null; due_time: string | null }[];
  /** Ordner: Hauptordner und Unterordner, z. B. Hardware › PC-Installation */
  category?: string | null;
  subcategory?: string | null;
  /** Infos und Deutung für die Notizen des Themas */
  notes?: string | null;
  /** Fragen an Leander, deren Antwort künftig hilft (landen im Wissen) */
  questions?: { question: string; why?: string | null }[];
  /** Platz im Workbench-Baum, beginnt mit einem Strang */
  path?: string[] | null;
  error?: string;
}

export const PATH_SEP = " › ";
export const joinPath = (a?: string | null, b?: string | null) => [a?.trim(), b?.trim()].filter(Boolean).join(PATH_SEP) || null;
export const splitPath = (p?: string | null): [string, string | null] => {
  const [a, ...rest] = (p ?? "").split(PATH_SEP);
  return [a?.trim() || "Ohne Bereich", rest.join(PATH_SEP).trim() || null];
};
export interface Entry {
  id: number;
  original: string;
  clean: string | null;
  topic_id: number | null;
  person_id: number | null;
  source: string;
  ai_state: AiState;
  ai_suggestion: string | null;
  created_at: string;
  topic_name?: string | null;
  topic_status?: Status | null;
  person_name?: string | null;
}

export interface Task {
  id: number;
  title: string;
  notes: string | null;
  due: string | null;
  due_time: string | null;
  done_at: string | null;
  topic_id: number | null;
  entry_id: number | null;
  person_id: number | null;
  is_win: number;
  created_at: string;
  effort_hours?: number | null;
  source_key?: string | null;
  topic_name?: string | null;
  topic_area?: string | null;
  person_name?: string | null;
}

export interface Person {
  id: number;
  name: string;
  phone: string | null;
  department: string | null;
}

const q = async <T>(sql: string, p: unknown[] = []) => (await db()).select<T>(sql, p);
const x = async (sql: string, p: unknown[] = []) => (await db()).execute(sql, p);
const one = async <T>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0] ?? null;

/* ---------------- Einstellungen ---------------- */

export async function loadSettings(): Promise<Record<string, string>> {
  const rows = await q<{ key: string; value: string }>("SELECT key, value FROM settings");
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
export async function saveSetting(key: string, value: string) {
  await x(
    "INSERT INTO settings(key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}

/* ---------------- Themen ---------------- */

const TOPIC_COLS = `t.*,
  (SELECT count(*) FROM tasks k WHERE k.topic_id = t.id AND k.done_at IS NULL) AS open_tasks,
  (SELECT count(*) FROM entries e WHERE e.topic_id = t.id) AS entry_count`;

export const topics = {
  list: (filter: { status?: Status | "aktiv"; area?: string } = {}) => {
    const where: string[] = [];
    const p: unknown[] = [];
    if (filter.status === "aktiv") where.push("t.status <> 'erledigt'");
    else if (filter.status) {
      p.push(filter.status);
      where.push(`t.status = $${p.length}`);
    }
    if (filter.area) {
      p.push(filter.area);
      where.push(`t.area = $${p.length}`);
    }
    return q<Topic>(
      `SELECT ${TOPIC_COLS} FROM topics t ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY (t.status = 'erledigt'), t.last_activity DESC`,
      p,
    );
  },
  get: (id: number) => one<Topic>(`SELECT ${TOPIC_COLS} FROM topics t WHERE t.id = $1`, [id]),
  recent: (limit = 6) =>
    q<Topic>(
      `SELECT ${TOPIC_COLS} FROM topics t WHERE t.status <> 'erledigt' ORDER BY t.last_activity DESC LIMIT $1`,
      [limit],
    ),
  /** Angefangen und seit X Tagen nicht angefasst */
  stale: (days: number) =>
    q<Topic>(
      `SELECT ${TOPIC_COLS} FROM topics t
       WHERE t.status IN ('in_arbeit','offen') AND julianday('now') - julianday(t.last_activity) >= $1
       ORDER BY t.last_activity ASC LIMIT 6`,
      [days],
    ),
  areas: async () =>
    (await q<{ area: string }>("SELECT DISTINCT area FROM topics WHERE area IS NOT NULL AND area <> '' ORDER BY area")).map(
      (r) => r.area,
    ),
  findByName: (name: string) => one<Topic>("SELECT * FROM topics WHERE lower(name) = lower($1)", [name.trim()]),
  async create(t: { name: string; area?: string | null; status?: Status; description?: string | null }) {
    const r = await x("INSERT INTO topics(name, area, status, description, created_at, last_activity) VALUES ($1,$2,$3,$4,$5,$6)", [
      t.name.trim(),
      t.area || null,
      t.status ?? "in_arbeit",
      t.description ?? null,
      nowIso(),
      nowIso(),
    ]);
    changed();
    return r.lastInsertId!;
  },
  async update(id: number, patch: Partial<Pick<Topic, "name" | "area" | "status" | "description" | "is_win">>) {
    const sets: string[] = [];
    const p: unknown[] = [];
    for (const [k, v] of Object.entries(patch)) {
      p.push(v);
      sets.push(`${k} = $${p.length}`);
    }
    if (patch.status) {
      p.push(patch.status === "erledigt" ? nowIso() : null);
      sets.push(`done_at = $${p.length}`);
    }
    p.push(nowIso());
    sets.push(`last_activity = $${p.length}`);
    p.push(id);
    await x(`UPDATE topics SET ${sets.join(", ")} WHERE id = $${p.length}`, p);
    changed();
  },
  async remove(id: number) {
    await x("DELETE FROM topics WHERE id = $1", [id]);
    changed();
  },
  /** Phase setzen, ohne das Thema als "gerade bearbeitet" zu markieren */
  async setPhase(id: number, phase: Phase | null, blocker?: string | null) {
    if (blocker === undefined) await x("UPDATE topics SET phase = $1 WHERE id = $2", [phase, id]);
    else await x("UPDATE topics SET phase = $1, blocker = $2 WHERE id = $3", [phase, blocker || null, id]);
    changed();
  },
};

/* ---------------- Tagesplan ---------------- */

export interface PlanBlock {
  id: number;
  day: string;
  task_id: number | null;
  title: string | null;
  start: string;
  minutes: number;
  lane: number;
  note: string | null;
  task_title?: string | null;
  done_at?: string | null;
  topic_name?: string | null;
  due?: string | null;
}

export const plan = {
  forDay: (day: string) =>
    q<PlanBlock>(
      `SELECT b.*, k.title AS task_title, k.done_at, k.due, t.name AS topic_name FROM day_plan b
       LEFT JOIN tasks k ON k.id = b.task_id LEFT JOIN topics t ON t.id = k.topic_id
       WHERE b.day = $1 ORDER BY b.start, b.lane`,
      [day],
    ),
  async add(b: { day: string; task_id?: number | null; title?: string | null; start: string; minutes: number; lane?: number; note?: string | null }) {
    const r = await x("INSERT INTO day_plan(day, task_id, title, start, minutes, lane, note, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [
      b.day,
      b.task_id ?? null,
      b.title ?? null,
      b.start,
      Math.max(15, Math.round(b.minutes)),
      b.lane ?? 0,
      b.note ?? null,
      nowIso(),
    ]);
    changed();
    return r.lastInsertId!;
  },
  async update(id: number, patch: Partial<Pick<PlanBlock, "start" | "minutes" | "lane" | "title" | "note">>) {
    const sets: string[] = [];
    const p: unknown[] = [];
    for (const [k, v] of Object.entries(patch)) {
      p.push(v);
      sets.push(`${k} = $${p.length}`);
    }
    p.push(id);
    await x(`UPDATE day_plan SET ${sets.join(", ")} WHERE id = $${p.length}`, p);
    changed();
  },
  async remove(id: number) {
    await x("DELETE FROM day_plan WHERE id = $1", [id]);
    changed();
  },
  async clear(day: string) {
    await x("DELETE FROM day_plan WHERE day = $1", [day]);
    changed();
  },
};

/* ---------------- Einträge (Logbuch) ---------------- */

const ENTRY_SELECT = `SELECT e.*, t.name AS topic_name, t.status AS topic_status, p.name AS person_name
  FROM entries e LEFT JOIN topics t ON t.id = e.topic_id LEFT JOIN people p ON p.id = e.person_id`;

export const entries = {
  async create(e: { original: string; topic_id?: number | null; source?: string; clean?: string | null; ai_state?: AiState }) {
    const r = await x("INSERT INTO entries(original, clean, topic_id, source, ai_state, created_at) VALUES ($1,$2,$3,$4,$5,$6)", [
      e.original,
      e.clean ?? null,
      e.topic_id ?? null,
      e.source ?? "erfassen",
      e.ai_state ?? "neu",
      nowIso(),
    ]);
    changed();
    return r.lastInsertId!;
  },
  get: (id: number) => one<Entry>(`${ENTRY_SELECT} WHERE e.id = $1`, [id]),
  list: (opt: { day?: string; topicId?: number; unsorted?: boolean; limit?: number } = {}) => {
    const where: string[] = [];
    const p: unknown[] = [];
    if (opt.day) {
      p.push(opt.day);
      where.push(`date(e.created_at, 'localtime') = $${p.length}`);
    }
    if (opt.topicId) {
      p.push(opt.topicId);
      where.push(`e.topic_id = $${p.length}`);
    }
    if (opt.unsorted) where.push("e.topic_id IS NULL");
    p.push(opt.limit ?? 300);
    return q<Entry>(
      `${ENTRY_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY e.created_at DESC LIMIT $${p.length}`,
      p,
    );
  },
  suggestions: () => q<Entry>(`${ENTRY_SELECT} WHERE e.ai_state = 'vorschlag' ORDER BY e.created_at DESC`),
  waitingForAi: () => q<Entry>(`${ENTRY_SELECT} WHERE e.ai_state = 'neu' ORDER BY e.created_at ASC LIMIT 20`),
  async update(id: number, patch: Partial<Pick<Entry, "clean" | "topic_id" | "person_id" | "ai_state" | "ai_suggestion">>, silent = false) {
    const sets: string[] = [];
    const p: unknown[] = [];
    for (const [k, v] of Object.entries(patch)) {
      p.push(v);
      sets.push(`${k} = $${p.length}`);
    }
    p.push(id);
    await x(`UPDATE entries SET ${sets.join(", ")} WHERE id = $${p.length}`, p);
    if (!silent) changed();
  },
  async remove(id: number) {
    await x("DELETE FROM entries WHERE id = $1", [id]);
    changed();
  },
};

/* ---------------- Aufgaben ---------------- */

const TASK_SELECT = `SELECT k.*, t.name AS topic_name, t.area AS topic_area, p.name AS person_name
  FROM tasks k LEFT JOIN topics t ON t.id = k.topic_id LEFT JOIN people p ON p.id = k.person_id`;

export const tasks = {
  get: (id: number) => one<Task>(`${TASK_SELECT} WHERE k.id = $1`, [id]),
  byIds: async (ids: number[]) => (ids.length ? q<Task>(`${TASK_SELECT} WHERE k.id IN (${ids.map((i) => Number(i) | 0).join(",")})`) : []),
  open: () =>
    q<Task>(`${TASK_SELECT} WHERE k.done_at IS NULL ORDER BY k.due IS NULL, k.due, k.due_time IS NULL, k.due_time, k.created_at`),
  done: (limit = 50) => q<Task>(`${TASK_SELECT} WHERE k.done_at IS NOT NULL ORDER BY k.done_at DESC LIMIT $1`, [limit]),
  /** Überfällig, heute und in den nächsten Tagen fällig */
  dueSoon: (days = 3) =>
    q<Task>(`${TASK_SELECT} WHERE k.done_at IS NULL AND k.due IS NOT NULL AND k.due <= $1 ORDER BY k.due, k.due_time IS NULL, k.due_time`, [
      plusDays(days),
    ]),
  /** Setup-Änderungen (Audit Trail) am selben Tag */
  auditSameDay: (iso: string) =>
    q<Task>(
      `${TASK_SELECT} WHERE k.source_key LIKE 'audit:%' AND date(k.done_at, 'localtime') = date($1, 'localtime') ORDER BY k.done_at`,
      [iso],
    ),
  forTopic: (topicId: number) =>
    q<Task>(`${TASK_SELECT} WHERE k.topic_id = $1 ORDER BY k.done_at IS NOT NULL, k.due IS NULL, k.due, k.created_at`, [topicId]),
  async create(t: { title: string; due?: string | null; due_time?: string | null; topic_id?: number | null; entry_id?: number | null; person_id?: number | null; notes?: string | null }) {
    const r = await x(
      "INSERT INTO tasks(title, due, due_time, topic_id, entry_id, person_id, notes, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [t.title.trim(), t.due || null, t.due_time || null, t.topic_id ?? null, t.entry_id ?? null, t.person_id ?? null, t.notes ?? null, nowIso()],
    );
    changed();
    return r.lastInsertId!;
  },
  async update(id: number, patch: Partial<Pick<Task, "title" | "notes" | "due" | "due_time" | "topic_id" | "person_id" | "is_win" | "done_at" | "effort_hours">>) {
    const sets: string[] = [];
    const p: unknown[] = [];
    for (const [k, v] of Object.entries(patch)) {
      p.push(v);
      sets.push(`${k} = $${p.length}`);
    }
    p.push(id);
    await x(`UPDATE tasks SET ${sets.join(", ")} WHERE id = $${p.length}`, p);
    changed();
  },
  setDone: (id: number, done: boolean) => tasks.update(id, { done_at: done ? nowIso() : null }),
  async remove(id: number) {
    await x("DELETE FROM tasks WHERE id = $1", [id]);
    changed();
  },
  counts: () =>
    one<{ open: number; today: number }>(
      `SELECT count(*) AS open, coalesce(sum(CASE WHEN due IS NOT NULL AND due <= $1 THEN 1 ELSE 0 END), 0) AS today
       FROM tasks WHERE done_at IS NULL`,
      [dayKey()],
    ),
};

/* ---------------- Personen ---------------- */

export const people = {
  list: () => q<Person>("SELECT * FROM people ORDER BY name"),
  async upsert(name: string | null | undefined) {
    const n = name?.trim();
    if (!n) return null;
    const ex = await one<Person>("SELECT * FROM people WHERE name = $1 COLLATE NOCASE", [n]);
    if (ex) return ex.id;
    const r = await x("INSERT INTO people(name) VALUES ($1)", [n]);
    return r.lastInsertId!;
  },
};

/* ---------------- Suche ---------------- */

export interface Hit {
  kind: "entry" | "topic" | "task" | "knowledge";
  ref_id: number;
  title: string;
  snip: string;
}

/** Füllwörter, die bei Fragen in ganzen Sätzen die Suche nur verhindern */
const STOP = new Set(
  "a an am auf aus bei bin bis da das dass dem den der des die doch du ein eine einem einen einer es für gibt hab habe hat ich ihr im in ist ja kann man mein meine mir mit muss müssen nach noch nicht nur ob oder sich sie sind so soll und uns vom von vor war was wer wie wo wir zu zum zur alles alle denn eigentlich mal machen mache gerade schon welche welcher welches".split(" "),
);

export async function search(term: string): Promise<Hit[]> {
  const all = term
    .replace(/["'*()^:{}\[\]?!.,;-]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 12);
  if (!all.length) return [];
  const run = (words: string[], op: string) =>
    q<Hit>(
      `SELECT kind, ref_id, title, snippet(search, 3, '«', '»', '…', 14) AS snip
       FROM search WHERE search MATCH $1 ORDER BY rank LIMIT 40`,
      [words.map((w) => `"${w}"*`).join(op)],
    );
  let rows = await run(all, " ");
  // Ganze Sätze: Füllwörter weglassen, und wenn alles zusammen nichts findet, reicht ein Wort
  const key = all.filter((w) => !STOP.has(w.toLowerCase()) && w.length > 1);
  if (!rows.length && key.length) rows = await run(key, " ");
  if (!rows.length && key.length > 1) rows = await run(key, " OR ");
  return rows.map((r) => ({ ...r, ref_id: Number(r.ref_id) }));
}

/* ---------------- Wissen ---------------- */

export interface Knowledge {
  id: number;
  question: string;
  answer: string | null;
  why: string | null;
  area: string | null;
  topic_id: number | null;
  task_id: number | null;
  status: "offen" | "beantwortet" | "verworfen";
  source: string;
  created_at: string;
  answered_at: string | null;
  topic_name?: string | null;
  task_title?: string | null;
}

const K_SELECT = `SELECT n.*, t.name AS topic_name, k.title AS task_title FROM knowledge n
  LEFT JOIN topics t ON t.id = n.topic_id LEFT JOIN tasks k ON k.id = n.task_id`;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9äöüß]+/g, " ").trim();

export const knowledge = {
  open: () => q<Knowledge>(`${K_SELECT} WHERE n.status = 'offen' ORDER BY n.created_at DESC`),
  answered: () => q<Knowledge>(`${K_SELECT} WHERE n.status = 'beantwortet' ORDER BY coalesce(n.area, 'zzz'), n.answered_at DESC`),
  get: (id: number) => one<Knowledge>(`${K_SELECT} WHERE n.id = $1`, [id]),
  countOpen: async () => (await one<{ n: number }>("SELECT count(*) AS n FROM knowledge WHERE status = 'offen'"))?.n ?? 0,
  /** Legt eine Frage an, außer es gibt sie (fast wörtlich) schon. Gibt die id oder null zurück. */
  async ask(k: { question: string; why?: string | null; area?: string | null; topic_id?: number | null; task_id?: number | null; source?: string }) {
    const qn = k.question.trim();
    if (qn.length < 6) return null;
    const ex = await q<{ question: string }>("SELECT question FROM knowledge");
    if (ex.some((e) => norm(e.question) === norm(qn))) return null;
    const r = await x("INSERT INTO knowledge(question, why, area, topic_id, task_id, source, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)", [
      qn,
      k.why?.trim() || null,
      k.area || null,
      k.topic_id ?? null,
      k.task_id ?? null,
      k.source ?? "ki",
      nowIso(),
    ]);
    changed();
    return r.lastInsertId!;
  },
  /** Selbst etwas Wissenswertes festhalten (gleich beantwortet). */
  async add(question: string, answer: string, area?: string | null) {
    const r = await x("INSERT INTO knowledge(question, answer, area, status, source, created_at, answered_at) VALUES ($1,$2,$3,'beantwortet','selbst',$4,$4)", [
      question.trim(),
      answer.trim(),
      area || null,
      nowIso(),
    ]);
    changed();
    return r.lastInsertId!;
  },
  async answer(id: number, answer: string) {
    await x("UPDATE knowledge SET answer = $1, status = 'beantwortet', answered_at = $2 WHERE id = $3", [answer.trim(), nowIso(), id]);
    changed();
  },
  async update(id: number, patch: Partial<Pick<Knowledge, "question" | "answer" | "area" | "status">>) {
    const sets: string[] = [];
    const p: unknown[] = [];
    for (const [k, v] of Object.entries(patch)) {
      p.push(v);
      sets.push(`${k} = $${p.length}`);
    }
    p.push(id);
    await x(`UPDATE knowledge SET ${sets.join(", ")} WHERE id = $${p.length}`, p);
    changed();
  },
  async remove(id: number) {
    await x("DELETE FROM knowledge WHERE id = $1", [id]);
    changed();
  },
};

/* ---------------- Aktivität & Werkbericht ---------------- */

export async function activityByDay(from: string, to: string) {
  const rows = await q<{ day: string; n: number }>(
    `SELECT day, sum(n) AS n FROM (
       SELECT date(created_at, 'localtime') AS day, count(*) AS n FROM entries GROUP BY 1
       UNION ALL
       SELECT date(done_at, 'localtime') AS day, count(*) * 2 AS n FROM tasks WHERE done_at IS NOT NULL GROUP BY 1
       UNION ALL
       SELECT date(done_at, 'localtime') AS day, count(*) * 3 AS n FROM topics WHERE done_at IS NOT NULL GROUP BY 1
     ) WHERE day BETWEEN $1 AND $2 GROUP BY day`,
    [from, to],
  );
  return Object.fromEntries(rows.map((r) => [r.day, Number(r.n)]));
}

/** Offene Aufgaben mit Frist im Zeitraum, je Tag */
export async function dueByDay(from: string, to: string) {
  const rows = await q<{ day: string; title: string }>(
    "SELECT substr(due, 1, 10) AS day, title FROM tasks WHERE done_at IS NULL AND due IS NOT NULL AND substr(due, 1, 10) BETWEEN $1 AND $2 ORDER BY due, id",
    [from, to],
  );
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.day] ??= []).push(r.title);
  return out;
}

export interface Stone {
  kind: "task" | "topic" | "help";
  id: number;
  label: string;
  at: string;
  is_win: number;
  effort: number | null;
  topic_id: number | null;
  topic_name: string | null;
  area: string | null;
}

/** Jede erledigte Sache ist ein Stein: erledigte Aufgaben, abgeschlossene Themen, geholfene Leute. */
export async function stones(fromDay: string): Promise<Stone[]> {
  return q<Stone>(
    `SELECT * FROM (
       SELECT 'task' AS kind, k.id, k.title AS label, k.done_at AS at, k.is_win, k.effort_hours AS effort, t.id AS topic_id, t.name AS topic_name, t.area AS area
         FROM tasks k LEFT JOIN topics t ON t.id = k.topic_id
         WHERE k.done_at IS NOT NULL AND date(k.done_at, 'localtime') >= $1
       UNION ALL
       SELECT 'topic', id, name, done_at, is_win, NULL, id, name, area FROM topics
         WHERE done_at IS NOT NULL AND date(done_at, 'localtime') >= $1
       UNION ALL
       SELECT 'help', e.id, 'Frage von ' || p.name || ' geklärt', e.created_at, 0, NULL, t.id, t.name, t.area
         FROM entries e JOIN people p ON p.id = e.person_id LEFT JOIN topics t ON t.id = e.topic_id
         WHERE date(e.created_at, 'localtime') >= $1
     ) ORDER BY at ASC`,
    [fromDay],
  );
}

export async function werkStats(fromDay: string) {
  return one<{ topics_moved: number; people: number; entries: number }>(
    `SELECT
       (SELECT count(DISTINCT topic_id) FROM entries WHERE topic_id IS NOT NULL AND date(created_at,'localtime') >= $1) AS topics_moved,
       (SELECT count(DISTINCT person_id) FROM entries WHERE person_id IS NOT NULL AND date(created_at,'localtime') >= $1) AS people,
       (SELECT count(*) FROM entries WHERE date(created_at,'localtime') >= $1) AS entries`,
    [fromDay],
  );
}

/* ---------------- Tagesabschluss ---------------- */

export const closings = {
  get: (day: string) => one<{ day: string; summary: string }>("SELECT * FROM day_closings WHERE day = $1", [day]),
  async save(day: string, summary: string) {
    await x(
      "INSERT INTO day_closings(day, summary, created_at) VALUES ($1,$2,$3) ON CONFLICT(day) DO UPDATE SET summary = excluded.summary",
      [day, summary, nowIso()],
    );
    changed();
  },
};

/* ---------------- Export ---------------- */

export async function exportAll() {
  const [t, e, k, p, c] = await Promise.all([
    q("SELECT * FROM topics"),
    q("SELECT * FROM entries"),
    q("SELECT * FROM tasks"),
    q("SELECT * FROM people"),
    q("SELECT * FROM day_closings"),
  ]);
  const w = await q("SELECT * FROM knowledge");
  return { app: "Mortel", exported_at: nowIso(), topics: t, entries: e, tasks: k, people: p, day_closings: c, knowledge: w };
}

export async function vacuumInto(path: string) {
  await x(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
}

/* ---------------- Stadt ---------------- */

export interface CityTopic {
  id: number;
  name: string;
  area: string | null;
  status: Status;
  created_at: string;
  is_win: number;
  done_count: number;
  hours: number;
  open_count: number;
  overdue: number;
  task_win: number | null;
  titles: string | null;
}

export async function cityData(perStone: number) {
  const today = dayKey();
  const [ts, extra] = await Promise.all([
    q<CityTopic>(
      `SELECT t.id, t.name, t.area, t.status, t.created_at, t.is_win,
         (SELECT count(*) FROM tasks k WHERE k.topic_id = t.id AND k.done_at IS NOT NULL) AS done_count,
         (SELECT coalesce(sum(coalesce(k.effort_hours, $1)), 0) FROM tasks k WHERE k.topic_id = t.id AND k.done_at IS NOT NULL) AS hours,
         (SELECT count(*) FROM tasks k WHERE k.topic_id = t.id AND k.done_at IS NULL) AS open_count,
         (SELECT count(*) FROM tasks k WHERE k.topic_id = t.id AND k.done_at IS NULL AND k.due IS NOT NULL AND k.due < $2) AS overdue,
         (SELECT max(k.is_win) FROM tasks k WHERE k.topic_id = t.id AND k.done_at IS NOT NULL) AS task_win,
         (SELECT group_concat(title, ' | ') FROM (SELECT title FROM tasks k WHERE k.topic_id = t.id ORDER BY k.id DESC LIMIT 25)) AS titles
       FROM topics t ORDER BY t.created_at`,
      [perStone, today],
    ),
    one<{ helped: number; recent: number; loose_done: number; loose_overdue: number; today_done: number }>(
      `SELECT
         (SELECT count(*) FROM entries WHERE person_id IS NOT NULL) AS helped,
         (SELECT count(*) FROM tasks WHERE done_at IS NOT NULL AND julianday('now') - julianday(done_at) <= 7) AS recent,
         (SELECT count(*) FROM tasks WHERE done_at IS NOT NULL AND topic_id IS NULL) AS loose_done,
         (SELECT count(*) FROM tasks WHERE done_at IS NULL AND topic_id IS NULL AND due IS NOT NULL AND due < $1) AS loose_overdue,
         (SELECT count(*) FROM tasks WHERE done_at IS NOT NULL AND date(done_at, 'localtime') = $1) AS today_done`,
      [today],
    ),
  ]);
  return { topics: ts.map((t) => ({ ...t, hours: Number(t.hours) })), extra: extra ?? { helped: 0, recent: 0, loose_done: 0, loose_overdue: 0, today_done: 0 } };
}

/* ---------------- Aufgabenbaum ---------------- */

export async function taskTreeData() {
  const [open, tops, doneCounts] = await Promise.all([
    tasks.open(),
    q<Topic>(`SELECT ${TOPIC_COLS} FROM topics t`),
    q<{ topic_id: number; n: number }>(`SELECT topic_id, count(*) AS n FROM tasks WHERE done_at IS NOT NULL AND topic_id IS NOT NULL GROUP BY topic_id`),
  ]);
  return { open, topics: tops, done: new Map(doneCounts.map((d) => [d.topic_id, Number(d.n)])) };
}

/* ---------------- Reparatur: "�" in Themennamen aus alten CSV-Importen ---------------- */

const FIXES: [RegExp, string][] = [
  [/�nder/g, "Änder"],
  [/�ber/g, "Über"],
  [/�ffentlich/g, "Öffentlich"],
  [/�bersetz/g, "Übersetz"],
  [/f�r/g, "für"],
  [/�ber/g, "über"],
  [/Gr��e/g, "Größe"],
  [/gr��e/g, "größe"],
  [/Schl�ssel/g, "Schlüssel"],
  [/Benutzeroberfl�che/g, "Benutzeroberfläche"],
  [/Oberfl�che/g, "Oberfläche"],
  [/Pr�f/g, "Prüf"],
  [/pr�f/g, "prüf"],
  [/L�sch/g, "Lösch"],
  [/l�sch/g, "lösch"],
  [/Eintr�ge/g, "Einträge"],
  [/Auftr�ge/g, "Aufträge"],
  [/Vertr�ge/g, "Verträge"],
  [/Gesch�ft/g, "Geschäft"],
  [/gesch�ft/g, "geschäft"],
  [/Zust�nd/g, "Zuständ"],
  [/W�hrung/g, "Währung"],
  [/Erg�nz/g, "Ergänz"],
  [/erg�nz/g, "ergänz"],
];

export async function repairBrokenTopicNames() {
  const broken = await q<{ id: number; name: string }>(`SELECT id, name FROM topics WHERE name LIKE '%' || char(65533) || '%'`);
  if (!broken.length) return 0;
  let n = 0;
  for (const b of broken) {
    let name = b.name;
    for (const [re, rep] of FIXES) name = name.replace(re, rep);
    // Gibt es das Thema schon richtig geschrieben? Dann zusammenführen.
    const cands = name.includes("�") ? ["Ä", "Ö", "Ü", "ä", "ö", "ü", "ß"].map((c) => name.replace(/�/g, c)) : [name];
    let target: { id: number } | null = null;
    for (const c of cands) {
      target = await one<{ id: number }>(`SELECT id FROM topics WHERE name = $1 AND id <> $2`, [c, b.id]);
      if (target) break;
    }
    if (target) {
      await x(`UPDATE tasks SET topic_id = $1 WHERE topic_id = $2`, [target.id, b.id]);
      await x(`UPDATE entries SET topic_id = $1 WHERE topic_id = $2`, [target.id, b.id]);
      await x(`DELETE FROM topics WHERE id = $1`, [b.id]);
      n++;
    } else if (!name.includes("�")) {
      await x(`UPDATE topics SET name = $1 WHERE id = $2`, [name, b.id]);
      n++;
    }
  }
  if (n) changed();
  return n;
}

/* ---------------- Workbench: Baum aus Strängen und Ästen ---------------- */

export interface TreeNode {
  id: number;
  name: string;
  parent_id: number | null;
  sort: number;
  collapsed: number;
  dx?: number;
  dy?: number;
  color?: string | null;
}

/** Pfad eines Knotens als Namen, vom Strang abwärts */
export function nodePath(id: number | null | undefined, all: TreeNode[]): string[] {
  const out: string[] = [];
  const seen = new Set<number>();
  let cur = all.find((n) => n.id === id);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.unshift(cur.name);
    cur = all.find((n) => n.id === cur!.parent_id);
  }
  return out;
}

/** Ist `id` gleich `anc` oder liegt darunter? */
export function isInside(id: number, anc: number, all: TreeNode[]) {
  let cur: TreeNode | undefined = all.find((n) => n.id === id);
  const seen = new Set<number>();
  while (cur && !seen.has(cur.id)) {
    if (cur.id === anc) return true;
    seen.add(cur.id);
    cur = all.find((n) => n.id === cur!.parent_id);
  }
  return false;
}

export const nodes = {
  list: () => q<TreeNode>("SELECT * FROM nodes ORDER BY sort, id"),
  async create(name: string, parent_id: number | null) {
    const mx = await one<{ m: number }>("SELECT coalesce(max(sort), 0) AS m FROM nodes WHERE parent_id IS $1", [parent_id]);
    const r = await x("INSERT INTO nodes(name, parent_id, sort, created_at) VALUES ($1,$2,$3,$4)", [name.trim(), parent_id, (mx?.m ?? 0) + 1, nowIso()]);
    changed();
    return r.lastInsertId!;
  },
  /** Findet oder legt einen Pfad unter einem Strang an. Gibt die id des letzten Knotens zurück. */
  async ensurePath(path: string[], all?: TreeNode[]) {
    const list = all ?? (await nodes.list());
    const strand = list.find((n) => n.parent_id == null && n.name.toLowerCase() === path[0]?.trim().toLowerCase());
    if (!strand) return null;
    let cur = strand.id;
    for (const raw of path.slice(1, 5)) {
      const name = raw.trim();
      if (!name) continue;
      const ex = list.find((n) => n.parent_id === cur && n.name.toLowerCase() === name.toLowerCase());
      if (ex) cur = ex.id;
      else {
        const id = await nodes.create(name, cur);
        list.push({ id, name, parent_id: cur, sort: 999, collapsed: 0 });
        cur = id;
      }
    }
    return cur;
  },
  async setColor(id: number, color: string | null) {
    await x("UPDATE nodes SET color = $1 WHERE id = $2", [color, id]);
    changed();
  },
  async rename(id: number, name: string) {
    await x("UPDATE nodes SET name = $1 WHERE id = $2", [name.trim(), id]);
    await syncAreas();
    changed();
  },
  async move(id: number, parent_id: number | null) {
    await x("UPDATE nodes SET parent_id = $1, dx = 0, dy = 0 WHERE id = $2", [parent_id, id]);
    await syncAreas();
    changed();
  },
  async setOffset(id: number, dx: number, dy: number) {
    await x("UPDATE nodes SET dx = $1, dy = $2 WHERE id = $3", [Math.round(dx), Math.round(dy), id]);
    changed();
  },
  async resetOffsets() {
    await x("UPDATE nodes SET dx = 0, dy = 0");
    await x("UPDATE topics SET wb_dx = 0, wb_dy = 0");
    changed();
  },
  async setCollapsed(id: number, v: boolean) {
    await x("UPDATE nodes SET collapsed = $1 WHERE id = $2", [v ? 1 : 0, id]);
    changed();
  },
  /** Löscht einen Knoten; Unteräste und Themen rutschen eine Ebene hoch (bei einem Strang: ohne Platz). */
  async remove(id: number) {
    const n = await one<TreeNode>("SELECT * FROM nodes WHERE id = $1", [id]);
    if (!n) return;
    await x("UPDATE nodes SET parent_id = $1 WHERE parent_id = $2", [n.parent_id, id]);
    await x("UPDATE topics SET node_id = $1 WHERE node_id = $2", [n.parent_id, id]);
    await x("DELETE FROM nodes WHERE id = $1", [id]);
    await syncAreas();
    changed();
  },
};

/** topics.area folgt dem Platz im Baum, damit Suche und KI-Prompts weiter stimmen */
export async function syncAreas() {
  const all = await nodes.list();
  const ts = await q<{ id: number; node_id: number | null; area: string | null }>("SELECT id, node_id, area FROM topics WHERE node_id IS NOT NULL");
  for (const t of ts) {
    const area = nodePath(t.node_id, all).join(PATH_SEP) || null;
    if (area !== t.area) await x("UPDATE topics SET area = $1 WHERE id = $2", [area, t.id]);
  }
}

export async function setTopicOffset(topicId: number, dx: number, dy: number) {
  await x("UPDATE topics SET wb_dx = $1, wb_dy = $2 WHERE id = $3", [Math.round(dx), Math.round(dy), topicId]);
  changed();
}

export async function setTopicNode(topicId: number, nodeId: number | null) {
  const all = await nodes.list();
  const area = nodeId ? nodePath(nodeId, all).join(PATH_SEP) : null;
  await x("UPDATE topics SET node_id = $1, area = coalesce($2, area), wb_dx = 0, wb_dy = 0 WHERE id = $3", [nodeId, area, topicId]);
  changed();
}

export const placements = {
  add: (topic_name: string, from_path: string | null, to_path: string) =>
    x("INSERT INTO placements(topic_name, from_path, to_path, created_at) VALUES ($1,$2,$3,$4)", [topic_name, from_path, to_path, nowIso()]),
  recent: (n = 40) => q<{ topic_name: string; from_path: string | null; to_path: string }>("SELECT * FROM placements ORDER BY id DESC LIMIT $1", [n]),
  removeLast: () => x("DELETE FROM placements WHERE id = (SELECT max(id) FROM placements)"),
};

export async function workbenchData() {
  const [ns, tops, open] = await Promise.all([
    nodes.list(),
    q<Topic>(`SELECT ${TOPIC_COLS} FROM topics t WHERE t.status <> 'erledigt' ORDER BY t.name`),
    tasks.open(),
  ]);
  return { nodes: ns, topics: tops, open };
}

/** Erledigte Aufgaben je Thema: insgesamt und seit Montag (für die Strang-Ansicht) */
export async function doneByTopic(weekStart: string) {
  return q<{ topic_id: number; total: number; week: number }>(
    "SELECT topic_id, count(*) AS total, sum(CASE WHEN done_at >= $1 THEN 1 ELSE 0 END) AS week FROM tasks WHERE done_at IS NOT NULL AND topic_id IS NOT NULL GROUP BY topic_id",
    [weekStart],
  );
}

/* ---------------- Stadt-Builder ---------------- */

export interface CityPiece {
  id: number;
  kind: string;
  i: number;
  j: number;
  stage: number;
  flip: number;
  topic_id: number | null;
  spent: number;
}

/** Steine für erledigte Sachen. Gleiche Regel wie stonesFor() in cityCatalog. */
const EARN_SQL = (when: string) => `
  (SELECT coalesce(sum(CAST(max(2, min(40, round(coalesce(effort_hours, $1) * 2))) AS INTEGER)), 0) FROM tasks WHERE done_at IS NOT NULL ${when.replace(/AT/g, "done_at")})
  + (SELECT count(*) * 10 FROM topics WHERE done_at IS NOT NULL ${when.replace(/AT/g, "done_at")})
  + (SELECT count(*) * 2 FROM entries WHERE person_id IS NOT NULL ${when.replace(/AT/g, "created_at")})
  + (SELECT count(*) FROM entries WHERE source_key LIKE 'audit:%' ${when.replace(/AT/g, "created_at")})`;

/** Mitte des Bauplatzes (Koordinaten bleiben positiv, 2 … 120) */
export const CITY_MID = 40;

/** Startausstattung: eine kleine Kreuzung, damit gleich Autos fahren */
const STARTER: [number, number][] = [];
for (let k = -4; k <= 4; k++) STARTER.push([CITY_MID + k, CITY_MID], [CITY_MID, CITY_MID + k]);

export const city = {
  pieces: () => q<CityPiece>("SELECT * FROM city_pieces ORDER BY id"),
  async wallet(perStone: number) {
    const today = dayKey();
    const r = await one<{ earned: number; today: number; spent: number }>(
      `SELECT ${EARN_SQL("")} AS earned,
              ${EARN_SQL("AND date(AT, 'localtime') = $2")} AS today,
              (SELECT coalesce(sum(delta), 0) FROM city_ledger) AS spent`,
      [perStone, today],
    );
    const earned = Number(r?.earned ?? 0);
    return { earned, today: Number(r?.today ?? 0), balance: earned + Number(r?.spent ?? 0) };
  },
  /** Beim ersten Öffnen: Startkreuzung hinlegen (einmalig) */
  async ensureStarted() {
    const n = await one<{ n: number }>("SELECT count(*) AS n FROM city_ledger");
    if (Number(n?.n ?? 0) > 0) return;
    const at = nowIso();
    await x("INSERT INTO city_ledger(delta, reason, at) VALUES (0, 'Start', $1)", [at]);
    for (const [i, j] of STARTER)
      await x("INSERT OR IGNORE INTO city_pieces(kind, i, j, stage, created_at) VALUES ('strasse', $1, $2, 4, $3)", [i, j, at]);
    changed();
  },
  async place(kind: string, i: number, j: number, cost: number, stage: number, flip = 0) {
    const at = nowIso();
    await x("INSERT INTO city_pieces(kind, i, j, stage, flip, spent, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)", [kind, i, j, stage, flip, cost, at]);
    if (cost) await x("INSERT INTO city_ledger(delta, reason, at) VALUES ($1, $2, $3)", [-cost, "Bau " + kind, at]);
    changed();
  },
  async upgrade(id: number, cost: number) {
    await x("UPDATE city_pieces SET stage = min(4, stage + 1), spent = spent + $2 WHERE id = $1", [id, cost]);
    await x("INSERT INTO city_ledger(delta, reason, at) VALUES ($1, 'Ausbau', $2)", [-cost, nowIso()]);
    changed();
  },
  async move(id: number, i: number, j: number) {
    await x("UPDATE city_pieces SET i = $2, j = $3 WHERE id = $1", [id, i, j]);
    changed();
  },
  async flip(id: number) {
    await x("UPDATE city_pieces SET flip = 1 - flip WHERE id = $1", [id]);
    changed();
  },
  async dedicate(id: number, topicId: number | null) {
    await x("UPDATE city_pieces SET topic_id = $2 WHERE id = $1", [id, topicId]);
    changed();
  },
  /** Abreißen: die Hälfte der Steine kommt zurück */
  async demolish(id: number) {
    const p = await one<CityPiece>("SELECT * FROM city_pieces WHERE id = $1", [id]);
    if (!p) return 0;
    const back = Math.floor(p.spent / 2);
    await x("DELETE FROM city_pieces WHERE id = $1", [id]);
    if (back) await x("INSERT INTO city_ledger(delta, reason, at) VALUES ($1, 'Abriss', $2)", [back, nowIso()]);
    changed();
    return back;
  },
};
