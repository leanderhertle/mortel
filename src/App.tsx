import { useEffect, useRef } from "react";
import { watchClaude } from "@/lib/claudeLink";
import { toast, Toaster } from "sonner";
import { CHANGELOG } from "./changelog";
import { CaptureBox } from "./components/CaptureBox";
import { DayClosing } from "./components/DayClosing";
import { ImportDialog } from "./components/ImportDialog";
import { SearchPalette } from "./components/SearchPalette";
import { Sidebar } from "./components/Sidebar";
import { WindowBar } from "./components/WindowBar";
import { TipProvider } from "./components/ui";
import { DetailPane } from "./details/Details";
import { processQueue, retryFailed } from "./lib/aiQueue";
import { NavProvider, useNav } from "./lib/nav";
import { entries, repairBrokenTopicNames } from "./lib/repo";
import { useSettings } from "./lib/settings";
import { changed } from "./lib/store";
import { appVersion, autoUpdateCheck, dailyBackup, notificationTick, registerCaptureShortcut } from "./lib/system";
import { isTauri } from "./lib/utils";
import { SettingsDialog } from "./settings/SettingsDialog";
import { Logbook } from "./views/Logbook";
import { Tasks } from "./views/Tasks";
import { Today } from "./views/Today";
import { Topics } from "./views/Topics";
import { Werkbericht } from "./views/Werkbericht";
import { Knowledge } from "./views/Knowledge";

export default function App() {
  return (
    <NavProvider>
      <TipProvider>
        <Shell />
      </TipProvider>
    </NavProvider>
  );
}

function Shell() {
  const nav = useNav();
  const { s, ready, set } = useSettings();
  const started = useRef(false);

  // Einmal beim Start: Kürzel, Sicherung, KI-Warteschlange, Update-Prüfung, "Was ist neu"
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    (async () => {
      if (!(await registerCaptureShortcut(s.capture_shortcut)))
        toast.warning("Tastenkürzel für die Schnellerfassung ist belegt", {
          description: "Ein anderes Programm nutzt es schon. Such dir in den Einstellungen ein anderes aus.",
          action: { label: "Ändern", onClick: () => nav.openSettings("erfassen") },
          duration: 12000,
        });
      dailyBackup();
      repairBrokenTopicNames().catch(() => {});
      processQueue();
      setTimeout(autoUpdateCheck, 4000);
      const v = await appVersion();
      if (isTauri() && s.last_seen_version !== v) {
        if (s.last_seen_version && CHANGELOG.some((c) => c.version === v)) nav.openSettings("neu");
        set("last_seen_version", v);
      }
    })();
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Claude-Verbindung: Änderungen von Claude sofort zeigen
  useEffect(() => {
    if (!ready) return;
    let lastToast = 0;
    return watchClaude(() => {
      if (Date.now() - lastToast < 60_000) return;
      lastToast = Date.now();
      toast("Claude trägt gerade in Mortel ein", {
        description: "Rückgängig machen kannst du das unter Einstellungen → Claude-Verbindung.",
        action: { label: "Ansehen", onClick: () => nav.openSettings("claude") },
      });
    });
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Regelmäßig: Benachrichtigungen jede Minute, fehlgeschlagene KI alle 10 Minuten
  useEffect(() => {
    if (!ready) return;
    notificationTick();
    const a = setInterval(notificationTick, 60_000);
    const b = setInterval(async () => {
      const failed = (await entries.list({ limit: 100 })).filter((e) => e.ai_state === "fehler").map((e) => e.id);
      if (failed.length) retryFailed(failed);
      else processQueue();
    }, 600_000);
    return () => {
      clearInterval(a);
      clearInterval(b);
    };
  }, [ready]);

  // Notizen aus der Schnellerfassung (anderes Fenster)
  useEffect(() => {
    if (!isTauri()) return;
    let un: (() => void)[] = [];
    import("@tauri-apps/api/event").then(async ({ listen }) => {
      un.push(await listen("data://changed", () => changed(true)));
      un.push(
        await listen("capture://saved", () => {
          changed(true);
          processQueue();
        }),
      );
    });
    return () => un.forEach((f) => f());
  }, []);

  // Tastatur: Strg+K Suche, Strg+N notieren, Esc schließt Details
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        nav.setSearchOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        nav.setCapture(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        nav.openSettings("aussehen");
      } else if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("[role=dialog],[role=menu]") && !(e.target as HTMLElement).closest?.("input,textarea,[contenteditable]")) {
        nav.select(null);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [nav]);

  // Externe Links im Browser öffnen statt im App-Fenster
  useEffect(() => {
    const h = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest("a[href^='http']") as HTMLAnchorElement | null;
      if (!a || !isTauri()) return;
      e.preventDefault();
      import("@tauri-apps/plugin-opener").then(({ openUrl }) => openUrl(a.href));
    };
    document.addEventListener("click", h);
    return () => document.removeEventListener("click", h);
  }, []);

  // Kein Kontextmenü des Browsers (außer in Textfeldern)
  useEffect(() => {
    const h = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest("input, textarea, .selectable") && !import.meta.env.DEV) e.preventDefault();
    };
    document.addEventListener("contextmenu", h);
    return () => document.removeEventListener("contextmenu", h);
  }, []);

  const View = { heute: Today, logbuch: Logbook, aufgaben: Tasks, themen: Topics, wissen: Knowledge, werkbericht: Werkbericht }[nav.view];

  return (
    <div className="flex h-full">
      <WindowBar />
      <Sidebar />
      <main className="h-full min-w-0 flex-1 overflow-y-auto" key={nav.view}>
        <View />
      </main>
      <DetailPane key={nav.sel ? nav.sel.kind + nav.sel.id : "none"} sel={nav.sel} />

      {nav.capture && (
        <div className="fixed inset-0 z-30 grid content-start justify-items-center bg-black/40 pt-[18vh]" onMouseDown={(e) => e.target === e.currentTarget && nav.setCapture(false)}>
          <div className="w-[min(640px,92vw)]">
            <CaptureBox
              variant="float"
              autoFocus
              onCancel={() => nav.setCapture(false)}
              onSaved={() => {
                processQueue();
                setTimeout(() => nav.setCapture(false), 700);
              }}
            />
          </div>
        </div>
      )}

      <SearchPalette />
      <SettingsDialog />
      <DayClosing />
      <ImportDialog />
      <Toaster
        position="bottom-right"
        theme="dark"
        toastOptions={{
          style: { background: "#363532", border: "1px solid #3a3936", color: "#f0eee6", borderRadius: 12, fontFamily: "var(--font-sans)" },
          actionButtonStyle: { background: "transparent", color: "var(--acc)", fontWeight: 500 },
        }}
      />
    </div>
  );
}
