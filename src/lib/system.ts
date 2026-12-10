/**
 * Alles, was mit Windows zu tun hat: globales Tastenkürzel, Benachrichtigungen,
 * Sicherungen, Updates, Autostart. In der Browser-Vorschau tun diese Funktionen nichts.
 */
import { toast } from "sonner";
import { dayKey } from "./dates";
import { loadSettings, saveSetting, tasks, vacuumInto } from "./repo";
import { DEFAULTS, type Settings } from "./settings";
import { isTauri } from "./utils";

const invoke = async <T>(cmd: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);
const fresh = async () => ({ ...DEFAULTS, ...(await loadSettings()) }) as Settings;

/* ---------------- Tastenkürzel ---------------- */

let currentShortcut: string | null = null;

export async function registerCaptureShortcut(accel: string): Promise<boolean> {
  if (!isTauri()) return true;
  const gs = await import("@tauri-apps/plugin-global-shortcut");
  try {
    if (currentShortcut) await gs.unregister(currentShortcut).catch(() => {});
    await gs.register(accel, (e) => {
      if (e.state === "Pressed") invoke("show_capture");
    });
    currentShortcut = accel;
    return true;
  } catch (err) {
    console.warn("Kürzel nicht registrierbar", err);
    currentShortcut = null;
    return false;
  }
}

/** Taste aus einem KeyboardEvent in Tauri-Schreibweise, z. B. "Ctrl+Shift+N" */
export function accelFromEvent(e: KeyboardEvent): string | null {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push("Ctrl");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  if (e.metaKey) mods.push("Super");
  const code = e.code;
  let key: string | null = null;
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
  else if (/^Digit\d$/.test(code)) key = code.slice(5);
  else if (/^F\d{1,2}$/.test(code)) key = code;
  else if (code === "Space") key = "Space";
  else if (["Period", "Comma", "Minus", "Backquote", "Enter"].includes(code)) key = code;
  if (!key || (!mods.length && !/^F\d/.test(key))) return null;
  return [...mods, key].join("+");
}

export function prettyAccel(a: string) {
  return a
    .split("+")
    .map((p) => ({ Ctrl: "Strg", Space: "Leertaste", Shift: "Umschalt", Super: "Win", Period: ".", Comma: ",", Minus: "-", Backquote: "^", Enter: "Enter" })[p] ?? p);
}

/* ---------------- Benachrichtigungen ---------------- */

const notified = new Set<string>();

async function notify(title: string, body: string) {
  const n = await import("@tauri-apps/plugin-notification");
  let ok = await n.isPermissionGranted();
  if (!ok) ok = (await n.requestPermission()) === "granted";
  if (ok) n.sendNotification({ title, body });
}

/** Läuft jede Minute im Hauptfenster. */
export async function notificationTick() {
  if (!isTauri()) return;
  const s = await fresh();
  const now = new Date();
  const hm = now.toTimeString().slice(0, 5);
  const today = dayKey(now);

  if (s.notify_due === "an") {
    const due = await tasks.dueSoon(0);
    for (const t of due) {
      if (t.due !== today || !t.due_time) continue;
      const [h, m] = t.due_time.split(":").map(Number);
      const mins = h * 60 + m - (now.getHours() * 60 + now.getMinutes());
      const key = `due:${t.id}:${today}`;
      if (mins <= 15 && mins >= -1 && !notified.has(key)) {
        notified.add(key);
        notify("Gleich fällig", `${t.title} · ${t.due_time} Uhr`);
      }
    }
  }
  if (s.notify_morning === "an" && hm >= s.notify_morning_time && (await getFlag("morning")) !== today) {
    await setFlag("morning", today);
    const due = await tasks.dueSoon(0);
    notify("Guten Morgen", due.length ? `Heute ${due.length === 1 ? "ist eine Sache" : `sind ${due.length} Sachen`} fällig.` : "Heute ist nichts fällig. Guter Tag, um Liegengebliebenes anzugehen.");
  }
  if (s.notify_evening === "an" && hm >= s.notify_evening_time && (await getFlag("evening")) !== today) {
    await setFlag("evening", today);
    notify("Feierabend in Sicht", "Magst du kurz den Tag abschließen? Das hilft dir morgen beim Einstieg.");
  }
}
const getFlag = async (k: string) => (await loadSettings())["flag_" + k];
const setFlag = (k: string, v: string) => saveSetting("flag_" + k, v);

/* ---------------- Sicherung ---------------- */

export async function backupNow(manual = false) {
  if (!isTauri()) return null;
  const { join } = await import("@tauri-apps/api/path");
  const dir = await invoke<string>("backup_dir", { keep: 14 });
  const file = await join(dir, `mortel-${dayKey()}.db`);
  if (await invoke<boolean>("file_exists", { path: file })) {
    if (!manual) return file;
    const alt = await join(dir, `mortel-${dayKey()}-${Date.now()}.db`);
    await vacuumInto(alt);
    return alt;
  }
  await vacuumInto(file);
  return file;
}

export async function dailyBackup() {
  const s = await fresh();
  if (s.backup_auto !== "an") return;
  try {
    await backupNow(false);
  } catch (e) {
    console.warn("Sicherung fehlgeschlagen", e);
  }
}

/* ---------------- Updates ---------------- */

export async function appVersion() {
  if (!isTauri()) return "Vorschau";
  return (await import("@tauri-apps/api/app")).getVersion();
}

export async function checkForUpdate() {
  if (!isTauri()) return null;
  const { check } = await import("@tauri-apps/plugin-updater");
  return check();
}

export async function installUpdate(update: NonNullable<Awaited<ReturnType<typeof checkForUpdate>>>, onProgress?: (pct: number) => void) {
  let total = 0;
  let got = 0;
  await update.downloadAndInstall((ev) => {
    if (ev.event === "Started") total = ev.data.contentLength ?? 0;
    if (ev.event === "Progress") {
      got += ev.data.chunkLength;
      if (total) onProgress?.(Math.round((got / total) * 100));
    }
  });
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}

export async function autoUpdateCheck() {
  const s = await fresh();
  if (s.update_auto !== "an") return;
  try {
    const u = await checkForUpdate();
    if (u)
      toast(`Mortel ${u.version} ist da`, {
        description: "Installieren dauert nur einen Moment, danach startet Mortel neu.",
        duration: 15000,
        action: { label: "Installieren", onClick: () => installUpdate(u) },
      });
  } catch (e) {
    console.info("Update-Prüfung nicht möglich", e);
  }
}

/* ---------------- Autostart ---------------- */

export async function setAutostart(on: boolean) {
  if (!isTauri()) return;
  const a = await import("@tauri-apps/plugin-autostart");
  if (on) await a.enable();
  else await a.disable();
}
