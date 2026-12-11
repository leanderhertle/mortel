/**
 * Datenbank-Zugriff. In der echten App über tauri-plugin-sql (SQLite-Datei in %APPDATA%),
 * in der Browser-Vorschau (npm run dev ohne Tauri) über SQLite-WASM im Speicher mit Beispieldaten.
 */
import { isTauri } from "./utils";

export type Row = Record<string, any>;
export interface Db {
  select<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  execute(sql: string, params?: unknown[]): Promise<{ rowsAffected: number; lastInsertId?: number }>;
}

export const DB_URL = "sqlite:mortel.db";

let dbPromise: Promise<Db> | null = null;

export function db(): Promise<Db> {
  if (!dbPromise)
    dbPromise = isTauri()
      ? openTauri()
      : import.meta.env.DEV
        ? openBrowser()
        : Promise.reject(new Error("Mortel läuft nur als Desktop-App"));
  return dbPromise;
}

async function openTauri(): Promise<Db> {
  const { default: Database } = await import("@tauri-apps/plugin-sql");
  const d = await Database.load(DB_URL);
  return {
    select: (sql, params = []) => d.select(sql, params),
    execute: async (sql, params = []) => {
      const r = await d.execute(sql, params);
      return { rowsAffected: r.rowsAffected, lastInsertId: r.lastInsertId };
    },
  };
}

async function openBrowser(): Promise<Db> {
  const { default: init } = await import("@sqlite.org/sqlite-wasm");
  const schema = (await import("../../src-tauri/migrations/001_init.sql?raw")).default;
  const schema2 = (await import("../../src-tauri/migrations/002_import.sql?raw")).default;
  const schema3 = (await import("../../src-tauri/migrations/003_effort.sql?raw")).default;
  const schema4 = (await import("../../src-tauri/migrations/004_knowledge.sql?raw")).default;
  const schema5 = (await import("../../src-tauri/migrations/005_plan.sql?raw")).default;
  const schema6 = (await import("../../src-tauri/migrations/006_workbench.sql?raw")).default;
  const schema7 = (await import("../../src-tauri/migrations/007_positions.sql?raw")).default;
  const schema8 = (await import("../../src-tauri/migrations/008_claude.sql?raw")).default;
  const schema9 = (await import("../../src-tauri/migrations/009_colors.sql?raw")).default;
  const schema10 = (await import("../../src-tauri/migrations/010_city.sql?raw")).default;
  const sqlite3 = await init();
  const d = new sqlite3.oo1.DB(":memory:", "c");
  d.exec("PRAGMA foreign_keys = ON;");
  d.exec(schema);
  d.exec(schema2);
  d.exec(schema3);
  d.exec(schema4);
  d.exec(schema5);
  d.exec(schema6);
  d.exec(schema7);
  d.exec(schema8);
  d.exec(schema9);
  d.exec(schema10);
  const bind = (params: unknown[]) => {
    const o: Record<string, any> = {};
    params.forEach((v, i) => {
      o["$" + (i + 1)] = v === undefined ? null : v;
    });
    return o;
  };
  const api: Db = {
    select: async (sql, params = []) =>
      d.exec({
        sql,
        bind: params.length ? bind(params) : undefined,
        rowMode: "object",
        returnValue: "resultRows",
      }) as any,
    execute: async (sql, params = []) => {
      d.exec({ sql, bind: params.length ? bind(params) : undefined });
      const id = d.selectValue("SELECT last_insert_rowid()") as number;
      return { rowsAffected: d.changes(), lastInsertId: id };
    },
  };
  const { seedDemo } = await import("./demo");
  await seedDemo(api);
  return api;
}
