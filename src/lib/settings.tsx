import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { loadSettings, saveSetting } from "./repo";
import { isTauri } from "./utils";

export const ACCENTS = ["#d97757", "#e0a458", "#8fae7a", "#6fa8a0", "#7c9fd9", "#a98bd6", "#d67ba0", "#c9c4b8"];

export const DEFAULTS = {
  name: "Leander",
  accent: ACCENTS[0],
  playful: "an",
  font_size: "normal", // klein | normal | gross
  remember_width: "an",
  close_to_tray: "an",
  autostart: "aus",
  stale_days: "5",
  bundesland: "",
  areas: JSON.stringify(["Salesforce", "Schnittstellen", "Anwender-Support", "Doku", "IT allgemein"]),
  capture_shortcut: "Alt+Space",
  ai_enabled: "an",
  ai_model: "gemini-flash-latest",
  ai_auto_accept: "aus",
  sf_org_url: "",
  werk_start: "2026-11-05",
  werk_hours_per_stone: "2.5",
  werk_day_rate: "950",
  notify_due: "an",
  notify_morning: "an",
  notify_morning_time: "08:00",
  notify_evening: "an",
  notify_evening_time: "16:30",
  backup_auto: "an",
  update_auto: "an",
  last_seen_version: "",
  day_start: "08:00",
  day_end: "16:30",
  plan_note: "",
  lage: "",
};
export type SettingKey = keyof typeof DEFAULTS;
export type Settings = typeof DEFAULTS;

interface Ctx {
  s: Settings;
  set: (k: SettingKey, v: string) => Promise<void>;
  ready: boolean;
}
const SettingsCtx = createContext<Ctx>({ s: DEFAULTS, set: async () => {}, ready: false });

export function applyLook(s: Settings) {
  const r = document.documentElement;
  r.style.setProperty("--acc", s.accent);
  r.dataset.playful = s.playful;
  r.dataset.size = s.font_size;
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<Settings>(DEFAULTS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadSettings()
      .then((raw) => {
        const merged = { ...DEFAULTS, ...raw } as Settings;
        setS(merged);
        applyLook(merged);
        if (isTauri())
          import("@tauri-apps/api/core").then(({ invoke }) => invoke("set_close_to_tray", { enabled: merged.close_to_tray === "an" }));
      })
      .finally(() => setReady(true));
  }, []);

  const set = useCallback(async (k: SettingKey, v: string) => {
    setS((prev) => {
      const next = { ...prev, [k]: v };
      applyLook(next);
      return next;
    });
    await saveSetting(k, v);
    if (k === "close_to_tray" && isTauri()) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("set_close_to_tray", { enabled: v === "an" });
    }
  }, []);

  return <SettingsCtx.Provider value={{ s, set, ready }}>{children}</SettingsCtx.Provider>;
}

export const useSettings = () => useContext(SettingsCtx);
export const on = (v: string) => v === "an";
export function areasOf(s: Settings): string[] {
  try {
    return JSON.parse(s.areas);
  } catch {
    return [];
  }
}
