/**
 * Claude-Verbindung: Claude Desktop trägt über "Mortel.exe --mcp" direkt in die Datenbank ein.
 * Hier: Einrichten, Änderungen bemerken und Claudes Sitzungen rückgängig machen.
 */
import { db } from "./db";
import { changed } from "./store";
import { isTauri } from "./utils";

export interface ClaudeStatus {
  installed: boolean;
  connected: boolean;
  paths: string[];
  snippet: string;
}

export async function claudeStatus(): Promise<ClaudeStatus | null> {
  // In der Browser-Vorschau ein Beispiel, damit man die Einstellungen sieht
  if (!isTauri())
    return {
      installed: true,
      connected: false,
      paths: ["C:\\Users\\leander\\AppData\\Roaming\\Claude\\claude_desktop_config.json"],
      snippet: JSON.stringify({ mcpServers: { mortel: { command: "C:\\Users\\leander\\AppData\\Roaming\\de.leanderhertle.mortel\\claude\\mortel-claude.exe", args: ["--mcp"] } } }, null, 2),
    };
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<ClaudeStatus>("claude_status");
}

export async function claudeConnect(remove = false) {
  if (!isTauri()) throw new Error("Geht nur in der installierten App.");
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<number>("claude_connect", { remove });
}

export interface ClaudeSession {
  session: string;
  first: string;
  last: string;
  n: number;
  topics: number;
  tasks: number;
  entries: number;
  nodes: number;
  undone: number;
}

export async function claudeSessions(): Promise<ClaudeSession[]> {
  const d = await db();
  return d.select<ClaudeSession>(
    `SELECT session, min(at) AS first, max(at) AS last, count(*) AS n,
      count(DISTINCT CASE WHEN tbl = 'topics' THEN row_id END) AS topics,
      count(DISTINCT CASE WHEN tbl = 'tasks' THEN row_id END) AS tasks,
      sum(CASE WHEN tbl = 'entries' THEN 1 ELSE 0 END) AS entries,
      sum(CASE WHEN tbl = 'nodes' THEN 1 ELSE 0 END) AS nodes,
      min(undone) AS undone
     FROM claude_log GROUP BY session ORDER BY session DESC LIMIT 30`,
  );
}

const TABLES = new Set(["topics", "tasks", "entries", "nodes"]);
const COL = /^[a-z_]+$/;
const DEL = "DELETE";

/** Alles einer Sitzung rückgängig machen: Neues entfernen, Geändertes auf den alten Stand setzen (neueste Änderung zuerst). */
export async function undoClaudeSession(session: string) {
  const d = await db();
  const rows = await d.select<{ id: number; action: string; tbl: string; row_id: number; before: string | null }>(
    "SELECT id, action, tbl, row_id, before FROM claude_log WHERE session = $1 AND undone = 0 ORDER BY id DESC",
    [session],
  );
  for (const r of rows) {
    if (!TABLES.has(r.tbl)) continue;
    if (r.action === "neu") {
      if (r.tbl === "nodes") {
        // Was inzwischen darunter hängt, rutscht eine Ebene hoch
        const p = await d.select<{ parent_id: number | null }>("SELECT parent_id FROM nodes WHERE id = $1", [r.row_id]);
        const parent = p[0]?.parent_id ?? null;
        await d.execute("UPDATE nodes SET parent_id = $1 WHERE parent_id = $2", [parent, r.row_id]);
        await d.execute("UPDATE topics SET node_id = $1 WHERE node_id = $2", [parent, r.row_id]);
      }
      await d.execute(`${DEL} FROM ${r.tbl} WHERE id = $1`, [r.row_id]);
    } else if (r.before) {
      const b = JSON.parse(r.before) as Record<string, unknown>;
      const cols = Object.keys(b).filter((k) => COL.test(k));
      if (cols.length)
        await d.execute(`UPDATE ${r.tbl} SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(", ")} WHERE id = $${cols.length + 1}`, [
          ...cols.map((c) => b[c]),
          r.row_id,
        ]);
    }
    await d.execute("UPDATE claude_log SET undone = 1 WHERE id = $1", [r.id]);
  }
  changed();
  return rows.length;
}

/** Bemerkt, wenn Claude etwas eingetragen hat, und lädt dann neu. */
export function watchClaude(onChange: () => void) {
  if (!isTauri()) return () => {};
  let last: string | null = null;
  let stopped = false;
  const tick = async () => {
    try {
      const d = await db();
      const r = await d.select<{ value: string }>("SELECT value FROM settings WHERE key = 'ext_rev'");
      const v = r[0]?.value ?? "";
      if (last !== null && v !== last) {
        changed();
        onChange();
      }
      last = v;
    } catch {
      /* Datenbank kurz belegt */
    }
    if (!stopped) setTimeout(tick, 2000);
  };
  tick();
  return () => {
    stopped = true;
  };
}
