import { ChevronDown, ChevronRight, FileUp, Sparkles, Star } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Checkbox, Dialog, Textarea } from "@/components/ui";
import { hasKey, sortIntoTree } from "@/lib/ai";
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
import { analyzeChunk, analyzeDoc, applyHandoffs, chunkPages, existingTopicNames, pdfToPages, removeHandoffImports, strandFromDoc, type HandoffStrand } from "@/lib/handoffs";
import { assignPoints, mergeDocs, splitDocs, type HandoffDoc } from "@/lib/handoffParse";
import { useNav } from "@/lib/nav";
import { topics } from "@/lib/repo";
import { useSettings } from "@/lib/settings";
import { useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Vergangene Wochen nachtragen: Freitext (Claude) oder Salesforce Setup Audit Trail. */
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
              ["handoffs", "Claude-Handoffs"],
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
      <div className="min-h-0 flex-1 overflow-y-auto px-7 py-5">{tab === "nachtragen" ? <Backfill /> : tab === "audit" ? <Audit /> : <Handoffs />}</div>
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
      if (!r.length) toast("Claude hat nichts Verwertbares gefunden.");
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
        Dafür braucht Mortel einen Claude-Schlüssel.{" "}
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
        November“, „letzte Woche“). Claude macht daraus einzelne Punkte, du prüfst vor dem Speichern.
      </p>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"z. B.\n- KW 46: Profile für Außendienst neu gebaut, Feldrechte aufgeräumt\n- Andrea Opp-Produkte erklärt\n- Schnittstelle proALPHA: Mapping Lieferbedingung fehlt noch\n- 3 neue User angelegt Anfang Dezember"}
        className="font-hand min-h-[300px] text-[1.35rem] leading-[1.3]"
      />
      <div className="mt-4 flex items-center justify-between">
        <small className="text-dim">Nur dieser Text geht an Claude.</small>
        <Button variant="primary" onClick={analyze} disabled={busy || text.trim().length < 5}>
          <Sparkles size={15} /> {busy ? "Claude sortiert …" : "Auswerten"}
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
      toast(`${n} erledigte Einträge aus dem Audit Trail übernommen`, { description: "Doppelte Einträge werden beim nächsten Import übersprungen." });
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
        <li>Die Datei hier auswählen. Mortel fasst pro Tag und Setup-Bereich zu einem Eintrag zusammen.</li>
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
              {groups.length} Einträge aus {groups.reduce((a, g) => a + g.actions.length, 0)} Änderungen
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

function Handoffs() {
  const nav = useNav();
  const { s } = useSettings();
  const { data: key } = useQuery(() => hasKey(), []);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pages, setPages] = useState(0);
  const [docs, setDocs] = useState<HandoffDoc[] | null>(null);
  const [own, setOwn] = useState<boolean[]>([]);
  const [chunks, setChunks] = useState<string[] | null>(null);
  const [replace, setReplace] = useState(true);
  const [progress, setProgress] = useState<{ at: number; total: number; failed: number } | null>(null);
  const [strands, setStrands] = useState<HandoffStrand[] | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [openStrand, setOpenStrand] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const stop = useRef(false);

  // Handoffs nach dem Zusammenlegen, mit ihren Punkten
  const merged = useMemo(() => {
    if (!docs) return null;
    const m = mergeDocs(docs, (_d, i) => own[i] ?? true);
    return { docs: m, points: assignPoints(m) };
  }, [docs, own]);

  async function onFile(f: File) {
    try {
      const buf = await f.arrayBuffer();
      let text: string;
      if (/\.pdf$/i.test(f.name) || f.type === "application/pdf") {
        const p = await pdfToPages(buf);
        setPages(p.length);
        text = p.join("\n");
      } else {
        text = decodeText(buf);
        setPages(0);
      }
      const d = splitDocs(text);
      setStrands(null);
      if (d.length >= 3) {
        setDocs(d);
        setOwn(d.map((x) => x.own));
        setChunks(null);
      } else {
        setDocs(null);
        setChunks(chunkPages(text.split(/\n(?=\S)/)));
      }
    } catch (e) {
      toast.error("Datei ließ sich nicht lesen", { description: String(e) });
    }
  }

  async function runPool<T>(n: number, work: (i: number) => Promise<T>) {
    stop.current = false;
    const res: (T | null)[] = Array(n).fill(null);
    let next = 0;
    let finished = 0;
    let failed = 0;
    setProgress({ at: 0, total: n, failed: 0 });
    // drei gleichzeitig, das ist schneller und bleibt unter den Grenzen eines kostenlosen Schlüssels
    const worker = async () => {
      while (!stop.current && next < n) {
        const i = next++;
        try {
          res[i] = await work(i);
        } catch (e) {
          failed++;
          console.warn("Handoff fehlgeschlagen", i, e);
        }
        finished++;
        setProgress({ at: finished, total: n, failed });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setProgress(null);
    return { res, failed };
  }

  async function analyze() {
    if (merged) {
      const { res, failed } = await runPool(merged.docs.length, (i) => analyzeDoc(merged.docs[i], merged.points[i], s));
      // Was Claude nicht geschafft hat, kommt trotzdem mit seinen Punkten rein
      setStrands(res.map((r, i) => r ?? strandFromDoc(merged.docs[i], merged.points[i])));
      if (failed) toast.warning(`${failed} Handoffs konnte Claude nicht auswerten.`, { description: "Sie kommen trotzdem als Thema mit ihren offenen Punkten rein, nur ohne Zusammenfassung." });
    } else if (chunks) {
      const known = await existingTopicNames();
      const { res, failed } = await runPool(chunks.length, (i) => analyzeChunk(chunks[i], s, known));
      const all = res.flatMap((r) => r ?? []);
      all.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
      setStrands(all);
      if (failed) toast.warning(`${failed} von ${chunks.length} Teilen konnte Claude nicht auswerten.`);
    }
  }

  function withoutAi() {
    if (!merged) return;
    setStrands(merged.docs.map((d, i) => strandFromDoc(d, merged.points[i])));
  }

  async function apply() {
    setBusy(true);
    try {
      let removed = { tasks: 0, entries: 0, topics: 0 };
      if (replace) removed = await removeHandoffImports();
      const r = await applyHandoffs(strands!, (si, ii) => !off.has(si + ":" + ii));
      let placed = 0;
      if (key) {
        try {
          placed = (await sortIntoTree(s)).placed;
        } catch (e) {
          console.warn("Einsortieren ging nicht", e);
        }
      }
      toast(`${r.topics} Themen übernommen: ${r.open} offene und ${r.done} erledigte Punkte`, {
        description: [
          removed.tasks || removed.topics ? `Alter Import ersetzt (${removed.topics} alte Themen entfernt).` : "",
          placed ? `${placed} Themen in deine Workbench einsortiert.` : "Neue Themen liegen in der Workbench unter „Noch ohne Platz“.",
        ]
          .filter(Boolean)
          .join(" "),
      });
      nav.setImportOpen(null);
      nav.go("aufgaben");
    } catch (e) {
      toast.error("Übernehmen ging nicht", { description: String(e) });
    } finally {
      setBusy(false);
    }
  }

  if (strands) {
    const items = strands.flatMap((st, si) => st.items.map((it, ii) => ({ it, on: !off.has(si + ":" + ii) })));
    const doneOn = items.filter((x) => x.on && x.it.kind === "erledigt");
    const hours = doneOn.reduce((a, x) => a + (x.it.hours ?? 0), 0);
    const toggle = (k: string) => {
      const n = new Set(off);
      n.has(k) ? n.delete(k) : n.add(k);
      setOff(n);
    };
    return (
      <div>
        <div className="mb-3 rounded-xl bg-card px-4 py-3">
          <div className="serif text-[1.25rem]">
            {strands.length} Themen · {items.filter((x) => x.on && x.it.kind === "offen").length} offene Punkte · {doneOn.length} erledigte
            {hours > 0 && ` (~${Math.round(hours)} Std.)`}
          </div>
          <div className="text-[0.88rem] text-dim">Jeder Handoff wird ein Thema, die Punkte hängen darunter. Klick auf ein Thema, um einzelne Punkte abzuwählen.</div>
        </div>
        {strands.map((st, si) => (
          <div key={si} className="border-b border-line">
            <button onClick={() => setOpenStrand(openStrand === si ? null : si)} className="flex w-full items-center gap-2 py-2.5 text-left hover:text-ink">
              {openStrand === si ? <ChevronDown size={15} className="text-dim" /> : <ChevronRight size={15} className="text-dim" />}
              <span className="flex-1 truncate">{st.topic}</span>
              <span className="text-[0.84rem] text-dim">
                {st.date ? fmtDate(st.date, "d. MMM") : "ohne Datum"} · {st.items.filter((i) => i.kind === "offen").length} offen · {st.items.filter((i) => i.kind === "erledigt").length} erledigt
              </span>
            </button>
            {openStrand === si && (
              <div className="pb-3 pl-6">
                {st.summary && <p className="serif mb-2 text-[0.98rem] text-mute">{st.summary}</p>}
                {!st.items.length && <p className="text-[0.9rem] text-dim">Keine einzelnen Punkte gefunden. Der Handoff kommt als Doku ans Thema.</p>}
                {st.items.map((it, ii) => (
                  <div key={ii} className={cn("flex items-center gap-2.5 py-1", off.has(si + ":" + ii) && "opacity-45")}>
                    <Checkbox checked={!off.has(si + ":" + ii)} onChange={() => toggle(si + ":" + ii)} label="Übernehmen" />
                    <span className={cn("w-[62px] text-[0.82rem]", it.kind === "erledigt" ? "text-ok" : "text-acc")}>{it.kind === "erledigt" ? "Erledigt" : "Offen"}</span>
                    <span className="min-w-0 flex-1 truncate" title={it.detail ?? undefined}>
                      {it.code ? it.code + ": " : ""}
                      {it.title}
                    </span>
                    {it.is_win && <Star size={13} className="fill-acc text-acc" />}
                    {it.hours != null && <span className="text-[0.82rem] tabular-nums text-dim">{it.hours} Std.</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        <div className="mt-4 flex items-center justify-between gap-3">
          <Button variant="ghost" size="sm" onClick={() => setStrands(null)}>
            Zurück
          </Button>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-[0.9rem] text-mute">
              <Checkbox checked={replace} onChange={setReplace} label="Früheren Handoff-Import ersetzen" />
              Früheren Handoff-Import ersetzen
            </label>
            <Button variant="primary" onClick={apply} disabled={busy}>
              {busy ? "Übernehme …" : "Übernehmen"}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <p className="mb-3 text-[0.94rem] text-mute">
        Wähl die PDF (oder Text-Datei) mit deinen Claude-Handoffs. Jeder Handoff wird <b className="font-medium text-ink">ein Thema</b>, seine offenen Punkte (AE2, Checkboxen usw.) hängen als
        Aufgaben darunter, der ganze Text kommt als Doku ans Thema. Mit Claude gibt es dazu eine kurze Zusammenfassung und die erledigte Arbeit mit Aufwand für den Werkbericht.
      </p>
      <p className="mb-4 text-[0.86rem] text-dim">Nur beim Auswerten mit Claude geht der Text an Anthropic.</p>
      <input ref={fileRef} type="file" accept=".pdf,application/pdf,.txt,.md,text/plain,text/markdown" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      <Button onClick={() => fileRef.current?.click()} disabled={!!progress}>
        <FileUp size={15} /> Datei auswählen
      </Button>
      {(merged || chunks) && (
        <div className="mt-5 rounded-xl bg-card px-4 py-3">
          <div className="serif text-[1.2rem]">
            {pages ? `${pages} Seiten gelesen, ` : ""}
            {merged ? `${merged.docs.length} Handoffs erkannt, das werden ${merged.docs.length} Themen` : `keine Handoff-Überschriften gefunden, ${chunks!.length} Teile für Claude`}
          </div>
          {merged && docs && (
            <>
              <div className="mt-0.5 text-[0.86rem] text-dim">
                {merged.points.reduce((a, p) => a + p.length, 0)} Punkte gefunden. Ein Haken weg heißt: gehört zum Handoff darüber.
              </div>
              <div className="mt-2 max-h-[300px] overflow-auto pr-1">
                {docs.map((d, i) => {
                  const on = own[i] ?? true;
                  const mi = own.slice(0, i + 1).filter(Boolean).length - 1;
                  return (
                    <div key={i} className={cn("flex items-center gap-2.5 py-1 text-[0.92rem]", !on && "pl-6 text-dim")}>
                      {i === 0 ? (
                        <span className="w-[17px]" />
                      ) : (
                        <Checkbox checked={on} onChange={(v) => setOwn(own.map((x, j) => (j === i ? v : x)))} label="Eigenes Thema" />
                      )}
                      <span className="min-w-0 flex-1 truncate" title={d.heading}>
                        {on ? d.name : `↳ ${d.name}`}
                        {d.code && <span className="ml-1.5 text-dim">{d.code}</span>}
                      </span>
                      {on && <span className="shrink-0 text-[0.82rem] tabular-nums text-dim">{merged.points[mi]?.length ?? 0} Punkte</span>}
                      <span className="w-[54px] shrink-0 text-right text-[0.82rem] text-dim">{d.date ? fmtDate(d.date, "d. MMM") : ""}</span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {progress ? (
            <div className="mt-3">
              <div className="h-1.5 overflow-hidden rounded-full bg-line">
                <div className="h-full bg-acc transition-all" style={{ width: `${(progress.at / progress.total) * 100}%` }} />
              </div>
              <div className="mt-1.5 flex justify-between text-[0.86rem] text-dim">
                <span>
                  Claude hat {progress.at} von {progress.total} gelesen{progress.failed ? ` (${progress.failed} fehlgeschlagen)` : ""} …
                </span>
                <button onClick={() => (stop.current = true)} className="hover:text-ink">
                  Abbrechen
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex items-center justify-end gap-2">
              {merged && (
                <Button onClick={withoutAi} variant={key ? "ghost" : "primary"}>
                  Ohne Claude weiter
                </Button>
              )}
              {key ? (
                <Button variant="primary" onClick={analyze}>
                  <Sparkles size={15} /> Mit Claude auswerten
                </Button>
              ) : (
                <button className="text-[0.88rem] text-acc underline" onClick={() => nav.openSettings("ki")}>
                  Claude-Schlüssel hinterlegen
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
