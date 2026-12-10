import { FileUp, Sparkles, Star } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Checkbox, Dialog, Textarea } from "@/components/ui";
import { hasKey } from "@/lib/ai";
import { fmtDate } from "@/lib/dates";
import {
  analyzeBackfill,
  decodeText,
  applyBackfill,
  groupAudit,
  importAudit,
  parseAuditTrail,
  type AuditRow,
  type BackfillItem,
} from "@/lib/importer";
import { useNav } from "@/lib/nav";
import { topics } from "@/lib/repo";
import { useSettings } from "@/lib/settings";
import { useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Vergangene Wochen nachtragen: Freitext (Gemini) oder Salesforce Setup Audit Trail. */
export function ImportDialog() {
  const nav = useNav();
  const tab = nav.importOpen ?? "nachtragen";
  return (
    <Dialog
      open={!!nav.importOpen}
      onOpenChange={(v) => !v && nav.setImportOpen(null)}
      title="Vergangenes nachtragen"
      className="flex h-[min(680px,92vh)] w-[min(860px,94vw)] flex-col overflow-hidden"
    >
      <div className="border-b border-line px-7 pb-0 pt-6">
        <h2 className="serif text-[1.6rem] font-medium">Vergangenes nachtragen</h2>
        <div className="mb-3 text-mute">Damit dein Werkbericht von Anfang an zeigt, was du alles geschafft hast.</div>
        <div className="flex gap-1">
          {(
            [
              ["nachtragen", "Aus dem Kopf / Freitext"],
              ["audit", "Salesforce Setup Audit Trail"],
            ] as const
          ).map(([id, l]) => (
            <button
              key={id}
              onClick={() => nav.setImportOpen(id)}
              className={cn("-mb-px border-b-2 px-3 pb-2.5 pt-1", tab === id ? "border-acc text-ink" : "border-transparent text-mute hover:text-ink")}
            >
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-7 py-5">{tab === "nachtragen" ? <Backfill /> : <Audit />}</div>
    </Dialog>
  );
}

const KIND_LABEL = { erledigt: "Erledigt", offen: "Offen", notiz: "Notiz" } as const;

function Backfill() {
  const nav = useNav();
  const { s } = useSettings();
  const { data: key } = useQuery(() => hasKey(), []);
  const { data: tl = [] } = useQuery(() => topics.list({}), []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<(BackfillItem & { keep: boolean })[] | null>(null);

  async function analyze() {
    setBusy(true);
    try {
      const r = await analyzeBackfill(text, s);
      setItems(r.map((x) => ({ ...x, keep: true })));
      if (!r.length) toast("Gemini hat nichts Verwertbares gefunden.");
    } catch (e) {
      toast.error("Auswerten ging nicht", { description: String(e) });
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    const sel = items!.filter((x) => x.keep);
    const c = await applyBackfill(sel);
    toast(`Nachgetragen: ${c.erledigt} erledigt, ${c.offen} offen, ${c.notiz} Notizen`, { description: "Schau mal in den Werkbericht." });
    setItems(null);
    setText("");
    nav.setImportOpen(null);
    nav.go("werkbericht");
  }
  const upd = (i: number, p: Partial<BackfillItem & { keep: boolean }>) => setItems(items!.map((x, j) => (j === i ? { ...x, ...p } : x)));

  if (!key)
    return (
      <div className="text-mute">
        Dafür braucht Mortel einen Gemini-Schlüssel.{" "}
        <button className="text-acc underline" onClick={() => nav.openSettings("ki")}>
          In den Einstellungen hinterlegen
        </button>
      </div>
    );

  if (items)
    return (
      <div>
        <div className="mb-3 flex items-center justify-between">
          <span className="text-mute">
            {items.filter((x) => x.keep).length} von {items.length} Punkten werden übernommen. Passe an, was nicht stimmt.
          </span>
          <Button variant="ghost" size="sm" onClick={() => setItems(null)}>
            Zurück zum Text
          </Button>
        </div>
        <datalist id="bf-topics">
          {[...new Set([...tl.map((t) => t.name), ...items.map((x) => x.topic).filter(Boolean)])].map((n) => (
            <option key={n!} value={n!} />
          ))}
        </datalist>
        <div className="flex flex-col">
          {items.map((it, i) => (
            <div key={i} className={cn("grid grid-cols-[20px_86px_1fr_190px_128px_24px] items-center gap-2 border-b border-line py-2", !it.keep && "opacity-45")}>
              <Checkbox checked={it.keep} onChange={(v) => upd(i, { keep: v })} label="Übernehmen" />
              <select
                value={it.kind}
                onChange={(e) => upd(i, { kind: e.target.value as BackfillItem["kind"] })}
                className={cn("rounded-md bg-side px-1.5 py-1 text-[0.84rem] outline-none", it.kind === "erledigt" ? "text-ok" : it.kind === "offen" ? "text-acc" : "text-mute")}
              >
                {Object.entries(KIND_LABEL).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
              <input value={it.title} onChange={(e) => upd(i, { title: e.target.value })} className="min-w-0 bg-transparent outline-none" title={it.text ?? undefined} />
              <input list="bf-topics" value={it.topic ?? ""} onChange={(e) => upd(i, { topic: e.target.value || null })} placeholder="ohne Thema" className="min-w-0 rounded-md bg-side px-2 py-1 text-[0.86rem] text-mute outline-none" />
              <input type="date" value={it.date ?? ""} onChange={(e) => upd(i, { date: e.target.value || null })} className="rounded-md bg-side px-1.5 py-1 text-[0.84rem] text-mute outline-none [color-scheme:dark]" />
              <button onClick={() => upd(i, { is_win: !it.is_win })} aria-label="Großer Erfolg" title="Großer Erfolg">
                <Star size={15} className={it.is_win ? "fill-acc text-acc" : "text-dim"} />
              </button>
            </div>
          ))}
        </div>
        <div className="mt-4 flex justify-end">
          <Button variant="primary" onClick={apply} disabled={!items.some((x) => x.keep)}>
            Übernehmen
          </Button>
        </div>
      </div>
    );

  return (
    <div>
      <p className="mb-3 text-[0.94rem] text-mute">
        Schreib oder kopier einfach alles rein, was dir einfällt: alte To-do-Listen, Mail-Betreffs, Stichpunkte. Unsortiert ist okay. Ungefähre Daten helfen („Anfang
        November“, „letzte Woche“). Gemini macht daraus einzelne Punkte, du prüfst vor dem Speichern.
      </p>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"z. B.\n- KW 46: Profile für Außendienst neu gebaut, Feldrechte aufgeräumt\n- Andrea Opp-Produkte erklärt\n- Schnittstelle proALPHA: Mapping Lieferbedingung fehlt noch\n- 3 neue User angelegt Anfang Dezember"}
        className="font-hand min-h-[300px] text-[1.35rem] leading-[1.3]"
      />
      <div className="mt-4 flex items-center justify-between">
        <small className="text-dim">Nur dieser Text geht an Gemini.</small>
        <Button variant="primary" onClick={analyze} disabled={busy || text.trim().length < 5}>
          <Sparkles size={15} /> {busy ? "Gemini sortiert …" : "Auswerten"}
        </Button>
      </div>
    </div>
  );
}

function Audit() {
  const nav = useNav();
  const fileRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<{ rows: AuditRow[]; users: { name: string; n: number }[] } | null>(null);
  const [user, setUser] = useState("");
  const [busy, setBusy] = useState(false);

  const groups = useMemo(() => (parsed ? groupAudit(parsed.rows.filter((r) => !user || r.user === user)) : []), [parsed, user]);
  const sections = useMemo(() => {
    const m = new Map<string, number>();
    groups.forEach((g) => m.set(g.section, (m.get(g.section) ?? 0) + g.actions.length));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [groups]);

  async function onFile(f: File) {
    const text = decodeText(await f.arrayBuffer());
    const p = parseAuditTrail(text);
    if (!p.rows.length) {
      toast.error("In der Datei habe ich keine Audit-Trail-Einträge gefunden.");
      return;
    }
    setParsed(p);
    setUser(p.users[0]?.name ?? "");
  }

  async function run() {
    setBusy(true);
    try {
      const n = await importAudit(groups);
      toast(`${n} Steine aus dem Audit Trail übernommen`, { description: "Doppelte Einträge werden beim nächsten Import übersprungen." });
      nav.setImportOpen(null);
      nav.go("werkbericht");
    } catch (e) {
      toast.error("Import fehlgeschlagen", { description: String(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <ol className="mb-4 list-decimal space-y-1 pl-5 text-[0.94rem] text-mute">
        <li>
          In Salesforce: Setup → im Schnellsuche-Feld <b className="font-medium text-ink">Audit-Trail anzeigen</b> (engl. „View Setup Audit Trail“).
        </li>
        <li>
          Auf <b className="font-medium text-ink">Herunterladen</b> klicken. Du bekommst eine CSV mit den Änderungen der letzten 6 Monate.
        </li>
        <li>Die Datei hier auswählen. Mortel macht pro Tag und Setup-Bereich einen Stein daraus.</li>
      </ol>
      <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      <Button onClick={() => fileRef.current?.click()}>
        <FileUp size={15} /> CSV-Datei auswählen
      </Button>

      {parsed && (
        <div className="mt-5">
          <div className="mb-3 flex items-center gap-3">
            <span className="text-mute">Nur Änderungen von</span>
            <select value={user} onChange={(e) => setUser(e.target.value)} className="rounded-md bg-side px-2 py-1 outline-none">
              {parsed.users.map((u) => (
                <option key={u.name} value={u.name}>
                  {u.name} ({u.n})
                </option>
              ))}
              <option value="">alle Benutzer</option>
            </select>
          </div>
          <div className="rounded-xl bg-card px-4 py-3">
            <div className="serif text-[1.25rem]">
              {groups.length} Steine aus {groups.reduce((a, g) => a + g.actions.length, 0)} Änderungen
            </div>
            {groups.length > 0 && (
              <div className="text-[0.88rem] text-dim">
                {fmtDate(groups[0].day, "d. MMMM")} bis {fmtDate(groups[groups.length - 1].day, "d. MMMM yyyy")}
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {sections.slice(0, 18).map(([sec, n]) => (
                <span key={sec} className="rounded-full bg-hover px-2.5 py-0.5 text-[0.84rem] text-mute">
                  {sec} <span className="text-dim">{n}</span>
                </span>
              ))}
            </div>
          </div>
          <div className="mt-4 flex justify-end">
            <Button variant="primary" onClick={run} disabled={busy || !groups.length}>
              {busy ? "Übernehme …" : "Übernehmen"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
