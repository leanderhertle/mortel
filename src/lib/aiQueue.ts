/** Arbeitet neue Einträge nacheinander mit Gemini ab (nur im Hauptfenster). */
import { toast } from "sonner";
import { applySuggestion, hasKey, structure, undoApply } from "./ai";
import { entries, loadSettings } from "./repo";
import { DEFAULTS, type Settings } from "./settings";
import { changed } from "./store";

let running = false;
let again = false;

export async function processQueue() {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    do {
      again = false;
      const s = { ...DEFAULTS, ...(await loadSettings()) } as Settings;
      if (s.ai_enabled !== "an" || !(await hasKey())) return;
      const waiting = await entries.waitingForAi();
      for (const e of waiting) {
        try {
          const sug = await structure(e, s);
          await entries.update(e.id, { ai_state: "vorschlag", ai_suggestion: JSON.stringify(sug) }, true);
          if (s.ai_auto_accept === "an") {
            const fresh = await entries.get(e.id);
            if (fresh) {
              const undo = await applySuggestion(fresh, sug);
              const where = sug.new_topic ?? (sug.topic_id ? "Thema" : null);
              toast("Einsortiert", {
                description: [where && `→ ${where}`, sug.tasks.length && `${sug.tasks.length} Aufgabe(n)`].filter(Boolean).join(" · ") || "ins Logbuch",
                action: { label: "Rückgängig", onClick: () => undoApply(undo) },
              });
            }
          }
          changed();
        } catch (err) {
          const msg = String(err);
          await entries.update(e.id, { ai_state: "fehler", ai_suggestion: JSON.stringify({ error: msg }) });
          // Bei Netzwerk- oder Schlüsselproblemen nicht weiter versuchen
          if (/nicht erreichbar|401|403|Schlüssel/i.test(msg)) {
            toast.error("Gemini gerade nicht erreichbar", { description: "Deine Notiz ist gespeichert. Ich versuche es später nochmal." });
            return;
          }
        }
      }
    } while (again);
  } finally {
    running = false;
  }
}

/** Fehlgeschlagene Einträge wieder in die Warteschlange stellen. */
export async function retryFailed(ids: number[]) {
  for (const id of ids) await entries.update(id, { ai_state: "neu", ai_suggestion: null }, true);
  changed();
  processQueue();
}
