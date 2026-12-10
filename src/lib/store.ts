/**
 * Kleiner Änderungs-Bus: Nach jeder Änderung an den Daten wird `changed()` aufgerufen,
 * alle `useQuery`-Abfragen laden dann neu. Die Schnellerfassung (eigenes Fenster)
 * meldet Änderungen über ein Tauri-Ereignis.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isTauri } from "./utils";

let version = 0;
const listeners = new Set<() => void>();

export function changed(fromOtherWindow = false) {
  version++;
  listeners.forEach((l) => l());
  if (!fromOtherWindow && isTauri()) {
    import("@tauri-apps/api/event").then(({ emit }) => emit("data://changed", { v: version })).catch(() => {});
  }
}

export function useDataVersion() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
  );
}

/** Führt eine asynchrone Abfrage aus und lädt sie bei Datenänderungen neu. */
export function useQuery<T>(fn: () => Promise<T>, deps: unknown[] = [], initial?: T) {
  const v = useDataVersion();
  const [data, setData] = useState<T | undefined>(initial);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  useEffect(() => {
    const my = ++seq.current;
    fn()
      .then((r) => {
        if (my === seq.current) setData(r);
      })
      .catch((e) => console.error("Abfrage fehlgeschlagen", e))
      .finally(() => {
        if (my === seq.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, ...deps]);
  return { data, loading };
}

/** Wert dauerhaft im localStorage (für reine Oberflächen-Zustände wie Spaltenbreite). */
export function useLocal<T>(key: string, init: T) {
  const [val, setVal] = useState<T>(() => {
    try {
      const s = localStorage.getItem("mortel:" + key);
      return s ? (JSON.parse(s) as T) : init;
    } catch {
      return init;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("mortel:" + key, JSON.stringify(val));
    } catch {
      /* egal */
    }
  }, [key, val]);
  return [val, setVal] as const;
}
