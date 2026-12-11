import { STATES } from "@/lib/holidays";
import { FolderOpen, KeyRound, Plus, RefreshCw, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { CHANGELOG } from "@/changelog";
import { Button, Dialog, Input, Kbd, Select, Switch } from "@/components/ui";
import { deleteKey, generate, hasKey, listModels, setKey } from "@/lib/ai";
import { processQueue } from "@/lib/aiQueue";
import { useNav, type SettingsSection } from "@/lib/nav";
import { exportAll } from "@/lib/repo";
import { resetMortel } from "@/lib/reset";
import { claudeConnect, claudeSessions, claudeStatus, undoClaudeSession, type ClaudeSession, type ClaudeStatus } from "@/lib/claudeLink";
import { fmtWhen } from "@/lib/dates";
import { useQuery } from "@/lib/store";
import { ACCENTS, areasOf, on, useSettings, type SettingKey } from "@/lib/settings";
import { accelFromEvent, appVersion, backupNow, checkForUpdate, installUpdate, prettyAccel, registerCaptureShortcut, setAutostart } from "@/lib/system";
import { cn, isTauri } from "@/lib/utils";

const SECTIONS: [SettingsSection, string][] = [
  ["aussehen", "Aussehen"],
  ["allgemein", "Allgemein"],
  ["erfassen", "Erfassen & Tastenkürzel"],
  ["ki", "KI (Claude)"],
  ["claude", "Claude-Verbindung"],
  ["salesforce", "Salesforce"],
  ["werkbericht", "Werkbericht"],
  ["benachrichtigungen", "Benachrichtigungen"],
  ["daten", "Daten & Sicherung"],
  ["neu", "Was ist neu"],
  ["updates", "Nach Updates suchen"],
];

function Row({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-line py-3.5">
      <div className="min-w-0">
        <b className="font-medium">{title}</b>
        {sub && <small className="block text-[0.84rem] text-dim">{sub}</small>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({ k, title, sub, after }: { k: SettingKey; title: string; sub?: string; after?: (v: boolean) => void }) {
  const { s, set } = useSettings();
  return (
    <Row title={title} sub={sub}>
      <Switch
        checked={on(s[k])}
        onChange={(v) => {
          set(k, v ? "an" : "aus");
          after?.(v);
        }}
        label={title}
      />
    </Row>
  );
}

function Seg<V extends string>({ value, options, onChange }: { value: V; options: [V, string][]; onChange: (v: V) => void }) {
  return (
    <span className="flex rounded-lg bg-hover p-0.5">
      {options.map(([v, l]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={cn("rounded-md px-2.5 py-1 text-[0.88rem]", value === v ? "bg-press text-ink" : "text-mute hover:text-ink")}
        >
          {l}
        </button>
      ))}
    </span>
  );
}

export function SettingsDialog() {
  const nav = useNav();
  const sec = nav.settings ?? "aussehen";
  return (
    <Dialog
      open={!!nav.settings}
      onOpenChange={(v) => !v && nav.openSettings(null)}
      title="Einstellungen"
      className="grid h-[min(600px,90vh)] w-[min(880px,94vw)] grid-cols-[230px_1fr] overflow-hidden"
    >
      <nav className="flex flex-col gap-0.5 overflow-y-auto bg-side px-2.5 py-5">
        <div className="serif px-2.5 pb-3.5 text-[1.3rem] font-semibold">Einstellungen</div>
        {SECTIONS.map(([id, l]) => (
          <button
            key={id}
            onClick={() => nav.openSettings(id)}
            className={cn("rounded-lg px-2.5 py-2 text-left", sec === id ? "bg-hover text-ink" : "text-mute hover:text-ink")}
          >
            {l}
          </button>
        ))}
      </nav>
      <div className="overflow-y-auto px-8 py-7">
        <h2 className="serif mb-3 text-[1.7rem] font-medium">{SECTIONS.find((x) => x[0] === sec)?.[1]}</h2>
        {sec === "aussehen" && <Look />}
        {sec === "allgemein" && <General />}
        {sec === "erfassen" && <Capture />}
        {sec === "ki" && <Ai />}
        {sec === "claude" && <ClaudeLink />}
        {sec === "salesforce" && <Salesforce />}
        {sec === "werkbericht" && <Werk />}
        {sec === "benachrichtigungen" && <Notifications />}
        {sec === "daten" && <Data />}
        {sec === "neu" && <News />}
        {sec === "updates" && <Updates />}
      </div>
    </Dialog>
  );
}

function Look() {
  const { s, set } = useSettings();
  return (
    <>
      <Row title="Hauptfarbe" sub="Färbt Akzente, Kalender und Mauer">
        <div className="flex gap-2">
          {ACCENTS.map((c) => (
            <button
              key={c}
              onClick={() => set("accent", c)}
              aria-label={"Farbe " + c}
              className={cn("h-6 w-6 rounded-full border-2", s.accent === c ? "border-ink" : "border-transparent")}
              style={{ background: c }}
            />
          ))}
        </div>
      </Row>
      <Toggle k="playful" title="Verspielte Details" sub="Handschrift, Kringel, Klebezettel" />
      <Row title="Schriftgröße" sub="Für die ganze App">
        <Seg
          value={s.font_size as "klein" | "normal" | "gross"}
          onChange={(v) => set("font_size", v)}
          options={[
            ["klein", "Klein"],
            ["normal", "Normal"],
            ["gross", "Groß"],
          ]}
        />
      </Row>
      <Toggle k="remember_width" title="Breite der rechten Spalte merken" sub="Bleibt nach dem Neustart gleich" />
    </>
  );
}

function General() {
  const { s, set } = useSettings();
  const [newArea, setNewArea] = useState("");
  const areas = areasOf(s);
  return (
    <>
      <Row title="Dein Name" sub="Für die Begrüßung">
        <Input value={s.name} onChange={(e) => set("name", e.target.value)} className="h-8 w-[200px]" />
      </Row>
      <Toggle
        k="autostart"
        title="Mit Windows starten"
        sub="Mortel startet unsichtbar im Infobereich, damit das Tastenkürzel immer geht"
        after={(v) => setAutostart(v).catch((e) => toast.error(String(e)))}
      />
      <Toggle k="close_to_tray" title="Beim Schließen im Infobereich bleiben" sub="Das X versteckt Mortel nur. Beenden über das Symbol unten rechts." />
      <Row title="Liegt rum nach" sub="Ab wann ein angefangenes Thema als Klebezettel auf Heute erscheint">
        <Select
          value={s.stale_days}
          onChange={(v) => set("stale_days", v)}
          options={["3", "5", "7", "10", "14"].map((d) => ({ value: d, label: d + " Tagen" }))}
        />
      </Row>
      <Row title="Feiertage" sub="Welche Feiertage der Kalender unten links blau zeigt">
        <Select value={s.bundesland} onChange={(v) => set("bundesland", v)} options={STATES.map(([value, label]) => ({ value, label }))} />
      </Row>
      <div className="border-b border-line py-3.5">
        <b className="font-medium">Bereiche</b>
        <small className="block text-[0.84rem] text-dim">Grobe Schubladen für Themen</small>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {areas.map((a) => (
            <span key={a} className="flex items-center gap-1 rounded-full bg-hover py-1 pl-3 pr-1.5 text-[0.88rem]">
              {a}
              <button
                onClick={() => set("areas", JSON.stringify(areas.filter((x) => x !== a)))}
                className="rounded-full p-0.5 text-dim hover:text-ink"
                aria-label={a + " entfernen"}
              >
                <X size={13} />
              </button>
            </span>
          ))}
          <span className="flex items-center gap-1">
            <Input
              value={newArea}
              onChange={(e) => setNewArea(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newArea.trim() && !areas.includes(newArea.trim())) {
                  set("areas", JSON.stringify([...areas, newArea.trim()]));
                  setNewArea("");
                }
              }}
              placeholder="Neuer Bereich"
              className="h-7 w-[150px] rounded-full"
            />
            <Plus size={14} className="text-dim" />
          </span>
        </div>
      </div>
    </>
  );
}

function Capture() {
  const { s, set } = useSettings();
  const [rec, setRec] = useState(false);
  const [status, setStatus] = useState<"ok" | "belegt" | null>(null);

  useEffect(() => {
    if (!rec) return;
    const h = async (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRec(false);
      const a = accelFromEvent(e);
      if (!a) return;
      setRec(false);
      const ok = await registerCaptureShortcut(a);
      if (ok) {
        await set("capture_shortcut", a);
        setStatus("ok");
      } else {
        setStatus("belegt");
        await registerCaptureShortcut(s.capture_shortcut);
      }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [rec, s.capture_shortcut, set]);

  return (
    <>
      <Row
        title="Schnellerfassung"
        sub={
          status === "belegt" ? (
            <span className="text-warn">Dieses Kürzel ist schon von einem anderen Programm belegt. Nimm ein anderes.</span>
          ) : (
            "Öffnet überall in Windows das kleine Kritzelfeld"
          )
        }
      >
        <button
          onClick={() => setRec(true)}
          className={cn(
            "flex min-w-[150px] items-center justify-center gap-1 rounded-lg border px-3 py-1.5",
            rec ? "border-acc text-acc" : "border-line hover:bg-hover",
          )}
        >
          {rec ? "Tasten drücken …" : prettyAccel(s.capture_shortcut).map((p) => <Kbd key={p}>{p}</Kbd>)}
        </button>
      </Row>
      <div className="mt-2 text-[0.84rem] text-dim">
        Tipp: Alt+Leertaste öffnet in Windows normalerweise das Fenstermenü, und PowerToys Run nutzt es auch. Falls es nicht klappt, nimm z. B. Strg+Alt+N.
      </div>
      <Row title="Suchen" sub="Innerhalb von Mortel">
        <span className="flex gap-1">
          <Kbd>Strg</Kbd>
          <Kbd>K</Kbd>
        </span>
      </Row>
      <Row title="Neu notieren" sub="Innerhalb von Mortel">
        <span className="flex gap-1">
          <Kbd>Strg</Kbd>
          <Kbd>N</Kbd>
        </span>
      </Row>
      <Toggle k="ai_auto_accept" title="Vorschläge automatisch übernehmen" sub="Ohne Nachfrage einsortieren. Du kannst jedes Mal rückgängig machen." />
    </>
  );
}

function Ai() {
  const { s, set } = useSettings();
  const [key, setKeyState] = useState<boolean | null>(null);
  const [input, setInput] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [test, setTest] = useState<string | null>(null);

  const refresh = () => hasKey().then(setKeyState);
  useEffect(() => {
    refresh();
  }, []);
  useEffect(() => {
    if (key)
      listModels()
        .then(setModels)
        .catch(() => setModels([]));
  }, [key]);

  if (!isTauri()) return <p className="text-mute">In der Vorschau nicht verfügbar.</p>;

  return (
    <>
      <p className="mb-2 text-[0.92rem] text-mute">
        Claude sortiert deine Notizen in Themen und erkennt Aufgaben und Fristen. Es wird nur der Text der Notiz und die Liste deiner Themennamen an Anthropic geschickt.
        Ohne Schlüssel funktioniert Mortel trotzdem, du sortierst dann selbst.
      </p>
      <Toggle k="ai_enabled" title="KI verwenden" />
      <Row
        title="API-Schlüssel"
        sub={
          key ? (
            <span className="text-ok">Hinterlegt in der Windows-Anmeldeinformationsverwaltung</span>
          ) : (
            <>
              Anlegen unter{" "}
              <a className="text-acc underline" href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">
                platform.claude.com → API Keys
              </a>{" "}
              (kostet pro Nutzung, Guthaben dort aufladen)
            </>
          )
        }
      >
        {key ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={async () => {
              await deleteKey();
              refresh();
            }}
          >
            Entfernen
          </Button>
        ) : (
          <div className="flex gap-2">
            <Input type="password" value={input} onChange={(e) => setInput(e.target.value)} placeholder="sk-ant-…" className="h-8 w-[220px]" />
            <Button
              size="sm"
              variant="primary"
              disabled={!input.trim()}
              onClick={async () => {
                await setKey(input.trim());
                setInput("");
                await refresh();
                processQueue();
                toast("Schlüssel gespeichert");
              }}
            >
              <KeyRound size={14} /> Speichern
            </Button>
          </div>
        )}
      </Row>
      <Row title="Modell" sub="Opus ist am klügsten, Sonnet günstiger, Haiku am günstigsten">
        <div className="flex items-center gap-2">
          <Input list="claude-models" value={s.claude_model} onChange={(e) => set("claude_model", e.target.value)} className="h-8 w-[230px]" />
          <datalist id="claude-models">
            {(models.length ? models : ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]).map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </div>
      </Row>
      <Row title="Verbindung testen" sub={test ?? "Schickt eine kurze Testanfrage"}>
        <Button
          size="sm"
          disabled={!key}
          onClick={async () => {
            setTest("Teste …");
            try {
              const r = await generate(s.claude_model, "Antworte mit genau einem Wort.", "Sag Hallo auf Deutsch.");
              setTest("✓ Claude antwortet: " + r.trim().slice(0, 40));
            } catch (e) {
              setTest("✗ " + String(e));
            }
          }}
        >
          Testen
        </Button>
      </Row>
    </>
  );
}

function Salesforce() {
  const { s, set } = useSettings();
  const nav = useNav();
  return (
    <>
      <Row title="Org-Adresse" sub="Für Links aus Mortel direkt ins Setup, z. B. https://firma.my.salesforce.com">
        <Input value={s.sf_org_url} onChange={(e) => set("sf_org_url", e.target.value)} placeholder="https://…my.salesforce.com" className="h-8 w-[280px]" />
      </Row>
      <Row
        title="Setup Audit Trail importieren"
        sub="CSV aus Salesforce: jede Änderung wird ein Fenster in deiner Werkbericht-Stadt. Mehrfach importieren ist kein Problem."
      >
        <Button
          size="sm"
          onClick={() => {
            nav.openSettings(null);
            nav.setImportOpen("audit");
          }}
        >
          Importieren
        </Button>
      </Row>
    </>
  );
}

function Werk() {
  const { s, set } = useSettings();
  return (
    <>
      <Row title="Seit wann machst du Salesforce?" sub="Ab hier zählt „Seit Start“">
        <input
          type="date"
          value={s.werk_start}
          onChange={(e) => set("werk_start", e.target.value)}
          className="rounded-md bg-side px-2 py-1 text-ink outline-none [color-scheme:dark]"
        />
      </Row>
      <Row title="Stunden pro erledigter Sache" sub="Was ein Dienstleister grob pro erledigter Sache abrechnen würde">
        <Input
          type="number"
          step="0.5"
          min="0.25"
          value={s.werk_hours_per_stone}
          onChange={(e) => set("werk_hours_per_stone", e.target.value)}
          className="h-8 w-[100px]"
        />
      </Row>
      <Row title="Tagessatz in €" sub="Typisch für Salesforce-Berater: 900 bis 1.400 €">
        <Input type="number" step="50" min="0" value={s.werk_day_rate} onChange={(e) => set("werk_day_rate", e.target.value)} className="h-8 w-[100px]" />
      </Row>
    </>
  );
}

function Notifications() {
  const { s, set } = useSettings();
  return (
    <>
      <p className="mb-2 text-[0.92rem] text-mute">Mortel meldet sich sparsam. Alles einzeln abschaltbar.</p>
      <Toggle k="notify_due" title="Fällige Aufgaben" sub="15 Minuten vorher, wenn eine Uhrzeit eingetragen ist" />
      <Toggle k="notify_morning" title="Tagesstart" sub="Was heute fällig ist" />
      <Row title="Tagesstart um">
        <input
          type="time"
          value={s.notify_morning_time}
          onChange={(e) => set("notify_morning_time", e.target.value)}
          className="rounded-md bg-side px-2 py-1 text-ink outline-none [color-scheme:dark]"
        />
      </Row>
      <Toggle k="notify_evening" title="Tagesabschluss" sub="Erinnert an den kurzen Rückblick" />
      <Row title="Tagesabschluss um">
        <input
          type="time"
          value={s.notify_evening_time}
          onChange={(e) => set("notify_evening_time", e.target.value)}
          className="rounded-md bg-side px-2 py-1 text-ink outline-none [color-scheme:dark]"
        />
      </Row>
    </>
  );
}

function Data() {
  const nav = useNav();
  const [dir, setDir] = useState("");
  useEffect(() => {
    if (isTauri()) import("@tauri-apps/api/core").then(({ invoke }) => invoke<string>("data_dir").then(setDir));
  }, []);
  return (
    <>
      <Row title="Speicherort" sub={<span className="selectable break-all">{dir || "–"}</span>}>
        <Button
          size="sm"
          disabled={!dir}
          onClick={async () => {
            const { openPath } = await import("@tauri-apps/plugin-opener");
            openPath(dir);
          }}
        >
          <FolderOpen size={14} /> Öffnen
        </Button>
      </Row>
      <Toggle k="backup_auto" title="Tägliche Sicherung" sub="Beim ersten Start am Tag, die letzten 14 bleiben im Ordner „Sicherungen“" />
      <Row title="Jetzt sichern">
        <Button
          size="sm"
          onClick={async () => {
            try {
              const f = await backupNow(true);
              toast("Gesichert", { description: f ?? undefined });
            } catch (e) {
              toast.error("Sicherung fehlgeschlagen", { description: String(e) });
            }
          }}
        >
          Sichern
        </Button>
      </Row>
      <ResetRow />
      <Row title="Vergangenes nachtragen" sub="Aus dem Kopf (Claude sortiert) oder aus dem Salesforce Audit Trail">
        <Button
          size="sm"
          onClick={() => {
            nav.openSettings(null);
            nav.setImportOpen("nachtragen");
          }}
        >
          Nachtragen
        </Button>
      </Row>
      <Row title="Alles exportieren" sub="Als JSON-Datei, z. B. zum Mitnehmen">
        <Button
          size="sm"
          onClick={async () => {
            const { save } = await import("@tauri-apps/plugin-dialog");
            const path = await save({
              defaultPath: `mortel-export-${new Date().toISOString().slice(0, 10)}.json`,
              filters: [{ name: "JSON", extensions: ["json"] }],
            });
            if (!path) return;
            const { invoke } = await import("@tauri-apps/api/core");
            await invoke("write_text_file", { path, contents: JSON.stringify(await exportAll(), null, 2) });
            toast("Exportiert", { description: path });
          }}
        >
          Exportieren
        </Button>
      </Row>
    </>
  );
}

function News() {
  return (
    <div className="flex flex-col gap-6">
      {CHANGELOG.map((c) => (
        <div key={c.version}>
          <div className="mb-1.5 flex items-baseline gap-2">
            <b className="serif text-[1.2rem] font-semibold">Version {c.version}</b>
            <small className="text-dim">{new Date(c.date).toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" })}</small>
          </div>
          <ul className="flex list-none flex-col gap-1 p-0">
            {c.items.map((i) => (
              <li key={i} className="flex gap-2 text-mute">
                <span className="text-acc">✦</span>
                {i}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Updates() {
  const [v, setV] = useState("");
  const [state, setState] = useState<"idle" | "checking" | "none" | "found" | "installing" | "error">("idle");
  const [upd, setUpd] = useState<Awaited<ReturnType<typeof checkForUpdate>>>(null);
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState("");
  useEffect(() => {
    appVersion().then(setV);
  }, []);
  return (
    <>
      <Toggle k="update_auto" title="Beim Start nach Updates suchen" sub="Mortel fragt, bevor etwas installiert wird" />
      <Row
        title={`Installiert: Version ${v}`}
        sub={
          state === "checking" ? (
            "Suche …"
          ) : state === "none" ? (
            "Du hast die neueste Version."
          ) : state === "found" ? (
            `Version ${upd?.version} ist verfügbar.`
          ) : state === "installing" ? (
            `Wird installiert … ${pct ? pct + " %" : ""}`
          ) : state === "error" ? (
            <span className="text-warn">Konnte nicht prüfen: {err}</span>
          ) : (
            "Updates kommen direkt von GitHub."
          )
        }
      >
        {state === "found" && upd ? (
          <Button
            size="sm"
            variant="primary"
            onClick={async () => {
              setState("installing");
              try {
                await installUpdate(upd, setPct);
              } catch (e) {
                setErr(String(e));
                setState("error");
              }
            }}
          >
            Jetzt installieren
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={state === "checking" || state === "installing" || !isTauri()}
            onClick={async () => {
              setState("checking");
              try {
                const u = await checkForUpdate();
                setUpd(u);
                setState(u ? "found" : "none");
              } catch (e) {
                setErr(String(e));
                setState("error");
              }
            }}
          >
            <RefreshCw size={14} /> Nach Updates suchen
          </Button>
        )}
      </Row>
      {state === "found" && upd?.body && <p className="mt-3 whitespace-pre-wrap text-[0.92rem] text-mute">{upd.body}</p>}
    </>
  );
}

function ClaudeLink() {
  const [st, setSt] = useState<ClaudeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: sessions = [] } = useQuery(() => claudeSessions(), []);
  const refresh = () =>
    claudeStatus()
      .then(setSt)
      .catch(() => setSt(null));
  useEffect(() => {
    refresh();
  }, []);

  async function connect(remove = false) {
    setBusy(true);
    try {
      await claudeConnect(remove);
      await refresh();
      toast(remove ? "Verbindung entfernt" : "Mortel ist in Claude Desktop eingetragen", {
        description: "Beende Claude Desktop einmal ganz (auch unten rechts im Infobereich) und starte es neu.",
        duration: 10000,
      });
    } catch (e) {
      toast.error("Hat nicht geklappt", { description: String(e) });
    } finally {
      setBusy(false);
    }
  }

  const label = (x: ClaudeSession) =>
    [x.topics && `${x.topics} Themen`, x.tasks && `${x.tasks} Punkte`, x.entries && `${x.entries} Notizen`, x.nodes && `${x.nodes} Äste`]
      .filter(Boolean)
      .join(", ") || `${x.n} Änderungen`;

  return (
    <>
      <p className="mb-2 text-[0.92rem] text-mute">
        Damit kann Claude Desktop auf diesem Rechner direkt in Mortel lesen und eintragen: Themen mit Doku, Punkte mit Aufwand, Äste unter deinen Strängen. Sag
        Claude zum Beispiel: „Lies die Handoffs in meinem Salesforce-Ordner und trag sie ordentlich in Mortel ein.“ Claude kann nichts löschen und keine Stränge
        anlegen.
      </p>
      {
        <>
          <Row
            title="Claude Desktop"
            sub={
              !st ? (
                "wird geprüft …"
              ) : st.connected ? (
                <span className="text-ok">Verbunden. Nach dem Eintragen Claude Desktop einmal neu starten.</span>
              ) : st.installed ? (
                "Gefunden, aber noch nicht verbunden"
              ) : (
                "Nicht gefunden. Ist Claude Desktop auf diesem Rechner installiert?"
              )
            }
          >
            {st?.connected ? (
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => connect(true)} disabled={busy}>
                  Trennen
                </Button>
                <Button size="sm" onClick={() => connect(false)} disabled={busy}>
                  Neu eintragen
                </Button>
              </div>
            ) : (
              <Button size="sm" variant="primary" onClick={() => connect(false)} disabled={busy || !st?.installed}>
                Mit Claude Desktop verbinden
              </Button>
            )}
          </Row>
          {st && (
            <details className="border-b border-line py-3 text-[0.88rem]">
              <summary className="cursor-pointer text-mute hover:text-ink">Von Hand einrichten</summary>
              <p className="mt-2 text-dim">In Claude Desktop: Einstellungen → Entwickler → Konfiguration bearbeiten, dann diesen Eintrag ergänzen:</p>
              <pre className="selectable mt-2 overflow-x-auto rounded-lg bg-side p-3 text-[0.8rem]">{st.snippet}</pre>
              {st.paths.length > 0 && <p className="mt-2 text-dim">Datei: {st.paths.join(" · ")}</p>}
            </details>
          )}
        </>
      }
      <h3 className="serif mb-1 mt-6 text-[1.2rem] font-medium">Was Claude eingetragen hat</h3>
      {sessions.length === 0 ? (
        <p className="text-[0.92rem] text-dim">Noch nichts.</p>
      ) : (
        sessions.map((x) => (
          <Row key={x.session} title={fmtWhen(x.first)} sub={label(x)}>
            {x.undone ? (
              <span className="text-[0.88rem] text-dim">rückgängig gemacht</span>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  const n = await undoClaudeSession(x.session);
                  toast(`${n} Änderungen von Claude rückgängig gemacht`);
                }}
              >
                Rückgängig
              </Button>
            )}
          </Row>
        ))
      )}
    </>
  );
}

function ResetRow() {
  const [ask, setAsk] = useState(false);
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  return (
    <div className="border-b border-line py-3.5">
      <div className="flex items-center justify-between gap-6">
        <div className="min-w-0">
          <b className="font-medium">Mortel zurücksetzen</b>
          <small className="block text-[0.84rem] text-dim">Alle Themen, Aufgaben, Notizen, Wissen und der Tagesplan sind danach weg. Einstellungen bleiben. Vorher wird automatisch gesichert.</small>
        </div>
        {!ask && (
          <Button size="sm" variant="ghost" onClick={() => setAsk(true)}>
            Zurücksetzen …
          </Button>
        )}
      </div>
      {ask && (
        <div className="mt-3 flex items-center justify-between gap-4 rounded-lg bg-[#3a2622] px-3.5 py-2.5">
          <label className="flex items-center gap-2 text-[0.9rem]">
            <Switch checked={keep} onChange={setKeep} label="Stränge behalten" /> Meine Stränge behalten
          </label>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setAsk(false)}>
              Abbrechen
            </Button>
            <Button
              size="sm"
              className="!bg-[#c42b1c] !text-white"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const f = await resetMortel(keep);
                  toast("Mortel ist zurückgesetzt", { description: f ? `Sicherung: ${f}` : undefined, duration: 10000 });
                  setAsk(false);
                } catch (e) {
                  toast.error("Zurücksetzen ging nicht", { description: String(e) });
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Setze zurück …" : "Ja, alles löschen"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
