/**
 * Mortel zurücksetzen: alle Inhalte weg, Einstellungen (und auf Wunsch die Stränge) bleiben.
 * Vorher wird immer eine Sicherung angelegt.
 */
import { db } from "./db";
import { changed } from "./store";
import { backupNow } from "./system";

const WIPE = "DELETE FROM ";

export async function resetMortel(keepStrands: boolean) {
  const file = await backupNow(true);
  const d = await db();
  for (const t of ["day_plan", "knowledge", "tasks", "entries", "topics", "day_closings", "placements", "claude_log", "city_pieces", "city_ledger", "people"]) await d.execute(WIPE + t);
  if (keepStrands) {
    await d.execute(WIPE + "nodes WHERE parent_id IS NOT NULL");
    await d.execute("UPDATE nodes SET dx = 0, dy = 0, collapsed = 0");
  } else await d.execute(WIPE + "nodes");
  await d.execute(WIPE + "search");
  changed();
  return file;
}
