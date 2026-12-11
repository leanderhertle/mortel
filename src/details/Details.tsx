import { ArrowUpRight, Check, MoreHorizontal, PanelRightClose, Plus, Star, Trash2, User } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { CaptureBox } from "@/components/CaptureBox";
import { Fireworks } from "@/components/Doodles";
import { DueLabel, FailedNote, SuggestionCard, TaskRow, toggleTask } from "@/components/Rows";
import { Button, Checkbox, Input, Menu, Select, Textarea, Tip } from "@/components/ui";
import { fmtWhen } from "@/lib/dates";
import { useNav, type Selection } from "@/lib/nav";
import { entries, people, PHASES, phaseOf, STATUS, tasks, topics, type Phase, type Status } from "@/lib/repo";
import { areasOf, useSettings } from "@/lib/settings";
import { useLocal, useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Rechte Spalte, per Ziehen in der Breite verstellbar. */
export function DetailPane({ sel }: { sel: Selection }) {
  const { s } = useSettings();
  const nav = useNav();
  const [width, setWidth] = useLocal("detailWidth", 440);
  const [w, setW] = useState(s.remember_width === "an" ? width : 440);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (s.remember_width === "an") setWidth(w);
  }, [w, s.remember_width, setWidth]);

  if (!sel) return null;
  return (
    <section ref={ref} style={{ width: w }} className="relative h-full shrink-0 overflow-y-auto border-l border-line">
      <div
        className="group fixed z-10 h-full w-2 cursor-col-resize"
        style={{ marginLeft: -4 }}
        title="Ziehen zum Anpassen"
        onPointerDown={(e) => {
          const el = e.currentTarget;
          el.setPointerCapture(e.pointerId);
          const right = ref.current!.getBoundingClientRect().right;
          el.onpointermove = (m) => setW(Math.round(Math.min(Math.max(right - m.clientX, 320), window.innerWidth - 640)));
          el.onpointerup = () => {
            el.onpointermove = null;
          };
        }}
      >
        <span className="absolute left-[3px] top-1/2 -mt-5 h-10 w-0.5 rounded bg-line transition-all group-hover:-mt-10 group-hover:h-20 group-hover:bg-acc" />
      </div>
      <div className="sticky top-0 z-50 h-0">
        <button
          onClick={() => nav.select(null)}
          title="Details einklappen (Esc)"
          aria-label="Details einklappen"
          className="absolute left-3 top-2 grid h-7 w-7 place-items-center rounded-md text-dim hover:bg-hover hover:text-ink"
        >
          <PanelRightClose size={16} />
        </button>
      </div>
      {sel.kind === "topic" && <TopicDetail id={sel.id} />}
      {sel.kind === "task" && <TaskDetail id={sel.id} />}
      {sel.kind === "entry" && <EntryDetail id={sel.id} />}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_1fr] items-center gap-3 py-1.5 text-[0.92rem]">
      <span className="text-dim">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Titel, der sich direkt bearbeiten lässt */
function EditableTitle({ value, onSave, className }: { value: string; onSave: (v: string) => void; className?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <textarea
      value={v}
      rows={1}
      onChange={(e) => setV(e.target.value.replace(/\n/g, ""))}
      onBlur={() => v.trim() && v !== value && onSave(v.trim())}
      onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLTextAreaElement).blur()}
      className={cn("serif w-full resize-none bg-transparent font-medium leading-[1.2] outline-none [field-sizing:content]", className)}
    />
  );
}

function NotesBox({ value, onSave, placeholder }: { value: string | null; onSave: (v: string | null) => void; placeholder: string }) {
  const [v, setV] = useState(value ?? "");
  useEffect(() => setV(value ?? ""), [value]);
  return (
    <Textarea
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== (value ?? "") && onSave(v.trim() || null)}
      placeholder={placeholder}
      className="serif min-h-[70px] border-transparent bg-transparent px-0 text-[1.02rem] [field-sizing:content] hover:border-line focus:bg-side focus:px-3"
    />
  );
}

/* ---------------- Thema ---------------- */

function TopicDetail({ id }: { id: number }) {
  const nav = useNav();
  const { s } = useSettings();
  const { data: t } = useQuery(() => topics.get(id), [id]);
  const { data: es = [] } = useQuery(() => entries.list({ topicId: id }), [id]);
  const { data: ts = [] } = useQuery(() => tasks.forTopic(id), [id]);
  const [newTask, setNewTask] = useState("");
  const [fire, setFire] = useState(0);
  const prevOpen = useRef<number | null>(null);
  const open = ts.filter((x) => !x.done_at);
  const done = ts.filter((x) => x.done_at);

  useEffect(() => {
    if (prevOpen.current && prevOpen.current > 0 && open.length === 0 && done.length > 0) setFire(Date.now());
    prevOpen.current = open.length;
  }, [open.length, done.length]);

  if (!t) return null;

  // Zeitleiste: Einträge und erledigte Aufgaben gemischt
  const timeline = [
    ...es.map((e) => ({ at: e.created_at, key: "e" + e.id, node: <EntryText text={e.clean || e.original} />, onClick: () => nav.select({ kind: "entry", id: e.id }) })),
    ...done.map((k) => ({ at: k.done_at!, key: "k" + k.id, node: <p className="text-mute"><Check size={14} className="mr-1.5 inline text-ok" />{k.title}</p>, onClick: () => nav.select({ kind: "task", id: k.id }) })),
    { at: t.created_at, key: "c", node: <p className="text-dim">Thema angelegt</p>, onClick: undefined },
  ].sort((a, b) => b.at.localeCompare(a.at));

  async function addTask() {
    if (!newTask.trim()) return;
    await tasks.create({ title: newTask, topic_id: id });
    setNewTask("");
  }

  return (
    <div className="relative px-7 pb-12 pt-11">
      <Fireworks fire={fire} />
      <div className="flex items-start gap-2">
        <EditableTitle value={t.name} onSave={(v) => topics.update(id, { name: v })} className="text-[1.7rem]" />
        <Tip text={t.is_win ? "Großer Erfolg (im Werkbericht)" : "Als großen Erfolg markieren"}>
          <button onClick={() => topics.update(id, { is_win: t.is_win ? 0 : 1 })} className="mt-1.5 rounded-lg p-1.5 text-dim hover:bg-hover hover:text-acc" aria-label="Großer Erfolg">
            <Star size={17} className={t.is_win ? "fill-acc text-acc" : ""} />
          </button>
        </Tip>
        <Menu
          trigger={
            <button className="mt-1.5 rounded-lg p-1.5 text-dim hover:bg-hover hover:text-ink" aria-label="Mehr">
              <MoreHorizontal size={18} />
            </button>
          }
          items={[
            {
              label: "Thema löschen",
              danger: true,
              icon: <Trash2 size={14} />,
              onSelect: async () => {
                await topics.remove(id);
                nav.select(null);
                toast("Thema gelöscht. Notizen und Aufgaben bleiben erhalten, nur ohne Thema.");
              },
            },
          ]}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Select<Status>
          value={t.status}
          onChange={(v) => {
            topics.update(id, { status: v });
            if (v === "erledigt") toast("Thema abgeschlossen. Dein Haus in der Stadt ist fertig.");
          }}
          options={STATUS.map((x) => ({ value: x.id, label: x.label }))}
          className="h-7 rounded-full border-0 px-3 text-[0.86rem]"
        />
        <Select<Phase>
          value={phaseOf(t)}
          onChange={(v) => topics.setPhase(id, v, v === "wartet" ? undefined : null)}
          options={PHASES.map((x) => ({ value: x.id, label: x.label }))}
          className="h-7 rounded-full border-0 px-3 text-[0.86rem]"
        />
        <Select
          value={t.area ?? ""}
          onChange={(v) => topics.update(id, { area: v })}
          placeholder="Bereich wählen"
          options={areasOf(s).map((a) => ({ value: a, label: a }))}
          className="h-7 rounded-full border-0 px-3 text-[0.86rem]"
        />
        <small className="text-dim">zuletzt {fmtWhen(t.last_activity, false).toLowerCase()}</small>
      </div>

      <div className="mt-4">
        <NotesBox value={t.description} onSave={(v) => topics.update(id, { description: v })} placeholder="Worum geht's? Doku, Links, Ansprechpartner …" />
      </div>

      <h3 className="mb-1 mt-5 text-[0.93rem] font-medium text-mute">Offene Aufgaben</h3>
      {open.map((k) => (
        <TaskRow key={k.id} t={k} showTopic={false} />
      ))}
      <div className="flex items-center gap-2.5 px-3 py-1.5">
        <Plus size={16} className="text-dim" />
        <input
          value={newTask}
          onChange={(e) => setNewTask(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addTask()}
          placeholder="Aufgabe hinzufügen"
          className="flex-1 bg-transparent outline-none placeholder:text-dim"
        />
      </div>
      {!open.length && done.length > 0 && <div className="font-hand playful px-3 text-[1.3rem] text-dim">↳ alles abgehakt ✦</div>}

      <h3 className="mb-2 mt-6 text-[0.93rem] font-medium text-mute">Zeitleiste</h3>
      <CaptureBox topicId={id} placeholder="Notiz zu diesem Thema …" />
      <div className="ml-1 mt-5 border-l border-line pl-5">
        {timeline.map((it, i) => (
          <div key={it.key} onClick={it.onClick} className={cn("relative mb-5 min-w-0 rounded-lg [overflow-wrap:anywhere]", it.onClick && "cursor-default hover:bg-hover/50")}>
            <span className="absolute -left-[24.5px] top-[7px] h-[7px] w-[7px] rounded-full" style={{ background: i === 0 ? "var(--acc)" : "var(--color-dim)" }} />
            <small className="text-dim">{fmtWhen(it.at)}</small>
            {it.node}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Eintrag im Verlauf: kurze als ruhige Serifenschrift, lange kleiner und eingeklappt */
function EntryText({ text }: { text: string }) {
  const [more, setMore] = useState(false);
  const long = text.length > 280;
  if (!long) return <p className="serif selectable whitespace-pre-wrap text-[1.05rem] leading-[1.45] [overflow-wrap:anywhere]">{text}</p>;
  return (
    <div>
      <p className={cn("selectable whitespace-pre-wrap text-[0.93rem] leading-[1.55] text-ink/90 [overflow-wrap:anywhere]", !more && "line-clamp-5")}>{text}</p>
      <button
        onClick={(ev) => {
          ev.stopPropagation();
          setMore(!more);
        }}
        className="mt-0.5 text-[0.84rem] text-dim hover:text-ink"
      >
        {more ? "Weniger" : "Ganzen Eintrag zeigen"}
      </button>
    </div>
  );
}

/* ---------------- Aufgabe ---------------- */

function TaskDetail({ id }: { id: number }) {
  const nav = useNav();
  const { data: t } = useQuery(() => tasks.get(id), [id]);
  const { data: sameDay = [] } = useQuery(
    async () => (t?.done_at && !t.source_key?.startsWith("audit:") ? tasks.auditSameDay(t.done_at) : []),
    [t?.done_at, t?.source_key],
  );
  const { data: tl = [] } = useQuery(() => topics.list({ status: "aktiv" }), []);
  const [person, setPerson] = useState("");
  useEffect(() => setPerson(t?.person_name ?? ""), [t?.person_name]);
  if (!t) return null;
  return (
    <div className="px-7 pb-12 pt-11">
      <div className="flex items-start gap-3">
        <span className="mt-3">
          <Checkbox checked={!!t.done_at} onChange={(v) => toggleTask(t, v)} label="Erledigt" />
        </span>
        <EditableTitle value={t.title} onSave={(v) => tasks.update(id, { title: v })} className={cn("text-[1.55rem]", t.done_at && "text-mute line-through")} />
        <Tip text={t.is_win ? "Großer Erfolg (im Werkbericht)" : "Als großen Erfolg markieren"}>
          <button onClick={() => tasks.update(id, { is_win: t.is_win ? 0 : 1 })} className="mt-1 rounded-lg p-1.5 text-dim hover:bg-hover hover:text-acc" aria-label="Großer Erfolg">
            <Star size={17} className={t.is_win ? "fill-acc text-acc" : ""} />
          </button>
        </Tip>
      </div>
      <div className="mt-4">
        <Field label="Frist">
          <div className="flex items-center gap-2">
            <input type="date" value={t.due ?? ""} onChange={(e) => tasks.update(id, { due: e.target.value || null })} className="rounded-md bg-side px-2 py-1 text-mute outline-none [color-scheme:dark]" />
            <input type="time" value={t.due_time ?? ""} onChange={(e) => tasks.update(id, { due_time: e.target.value || null })} className="rounded-md bg-side px-2 py-1 text-mute outline-none [color-scheme:dark]" />
            {!t.done_at && <DueLabel due={t.due} time={t.due_time} />}
          </div>
        </Field>
        <Field label="Thema">
          <div className="flex items-center gap-2">
            <Select
              value={t.topic_id ? String(t.topic_id) : ""}
              onChange={(v) => tasks.update(id, { topic_id: v === "0" ? null : Number(v) })}
              placeholder="ohne Thema"
              options={[{ value: "0", label: "ohne Thema" }, ...tl.map((x) => ({ value: String(x.id), label: x.name }))]}
              className="max-w-[240px]"
            />
            {t.topic_id && (
              <button onClick={() => nav.select({ kind: "topic", id: t.topic_id! })} className="text-dim hover:text-acc" aria-label="Zum Thema">
                <ArrowUpRight size={16} />
              </button>
            )}
          </div>
        </Field>
        <Field label="Angefragt von">
          <Input
            value={person}
            onChange={(e) => setPerson(e.target.value)}
            onBlur={async () => {
              if (person !== (t.person_name ?? "")) await tasks.update(id, { person_id: await people.upsert(person) });
            }}
            placeholder="Name (optional)"
            className="h-8 max-w-[240px]"
          />
        </Field>
        {t.done_at && <Field label="Erledigt">{fmtWhen(t.done_at)}</Field>}
        <Field label="Aufwand">
          <div className="flex items-center gap-2">
            <Input
              type="number"
              step="0.5"
              min="0"
              defaultValue={t.effort_hours ?? ""}
              key={"eff" + t.id + (t.effort_hours ?? "")}
              onBlur={(e) => {
                const v = e.target.value ? Number(e.target.value) : null;
                if (v !== (t.effort_hours ?? null)) tasks.update(id, { effort_hours: v });
              }}
              placeholder="–"
              className="h-8 w-[80px]"
            />
            <span className="text-dim">Std. (für den Werkbericht)</span>
          </div>
        </Field>
        <Field label="Angelegt">{fmtWhen(t.created_at)}</Field>
      </div>
      <h3 className="mb-1 mt-5 text-[0.93rem] font-medium text-mute">Notizen</h3>
      <NotesBox value={t.notes} onSave={(v) => tasks.update(id, { notes: v })} placeholder="Details, Schritte, Links …" />
      {sameDay.length > 0 && (
        <>
          <h3 className="mb-1 mt-5 text-[0.93rem] font-medium text-mute">Am selben Tag im Setup geändert</h3>
          {sameDay.map((k) => (
            <button key={k.id} onClick={() => nav.select({ kind: "task", id: k.id })} className="block w-full truncate py-1 text-left text-[0.9rem] text-mute hover:text-ink">
              {k.title} <span className="text-dim">· {k.topic_name}</span>
            </button>
          ))}
        </>
      )}
      {t.entry_id && (
        <button onClick={() => nav.select({ kind: "entry", id: t.entry_id! })} className="mt-4 flex items-center gap-1.5 text-[0.9rem] text-dim hover:text-acc">
          <ArrowUpRight size={15} /> Ursprüngliche Notiz ansehen
        </button>
      )}
      <Button
        variant="danger"
        size="sm"
        className="mt-8"
        onClick={async () => {
          await tasks.remove(id);
          nav.select(null);
          toast("Aufgabe gelöscht.");
        }}
      >
        <Trash2 size={14} /> Aufgabe löschen
      </Button>
    </div>
  );
}

/* ---------------- Eintrag ---------------- */

function EntryDetail({ id }: { id: number }) {
  const nav = useNav();
  const { data: e } = useQuery(() => entries.get(id), [id]);
  const { data: tl = [] } = useQuery(() => topics.list({ status: "aktiv" }), []);
  const { data: related = [] } = useQuery(async () => (await tasks.open()).filter((k) => k.entry_id === id), [id]);
  const [person, setPerson] = useState("");
  const [newTopic, setNewTopic] = useState<string | null>(null);
  useEffect(() => setPerson(e?.person_name ?? ""), [e?.person_name]);
  if (!e) return null;

  return (
    <div className="px-7 pb-12 pt-11">
      <small className="text-dim">{fmtWhen(e.created_at)} · {e.source === "schnellerfassung" ? "Schnellerfassung" : "notiert"}</small>
      <p className="font-hand selectable mt-1 whitespace-pre-wrap text-[1.7rem] leading-[1.2]">{e.original}</p>
      <div className="mt-1 text-[0.8rem] text-dim">Original, bleibt immer so erhalten.</div>

      {e.ai_state === "vorschlag" && (
        <div className="mt-5">
          <SuggestionCard key={e.ai_suggestion ?? ""} e={e} topicsList={tl} />
        </div>
      )}
      {e.ai_state === "fehler" && (
        <div className="mt-5">
          <FailedNote list={[e]} />
        </div>
      )}

      <div className="mt-5">
        <Field label="Thema">
          {newTopic === null ? (
            <div className="flex items-center gap-2">
              <Select
                value={e.topic_id ? String(e.topic_id) : ""}
                onChange={(v) => {
                  if (v === "neu") return setNewTopic("");
                  entries.update(id, { topic_id: v === "0" ? null : Number(v), ai_state: e.ai_state === "neu" || e.ai_state === "vorschlag" ? "uebernommen" : e.ai_state });
                }}
                placeholder="ohne Thema"
                options={[{ value: "0", label: "ohne Thema" }, ...tl.map((x) => ({ value: String(x.id), label: x.name })), { value: "neu", label: "+ Neues Thema …" }]}
                className="max-w-[240px]"
              />
              {e.topic_id && (
                <button onClick={() => nav.select({ kind: "topic", id: e.topic_id! })} className="text-dim hover:text-acc" aria-label="Zum Thema">
                  <ArrowUpRight size={16} />
                </button>
              )}
            </div>
          ) : (
            <Input
              autoFocus
              value={newTopic}
              onChange={(ev) => setNewTopic(ev.target.value)}
              onKeyDown={async (ev) => {
                if (ev.key === "Escape") setNewTopic(null);
                if (ev.key === "Enter" && newTopic.trim()) {
                  const tid = await topics.create({ name: newTopic });
                  await entries.update(id, { topic_id: tid, ai_state: "uebernommen" });
                  setNewTopic(null);
                }
              }}
              placeholder="Name des neuen Themas, Enter"
              className="h-8 max-w-[260px]"
            />
          )}
        </Field>
        <Field label="Person">
          <div className="flex items-center gap-2">
            <User size={14} className="text-dim" />
            <Input
              value={person}
              onChange={(ev) => setPerson(ev.target.value)}
              onBlur={async () => {
                if (person !== (e.person_name ?? "")) await entries.update(id, { person_id: await people.upsert(person) });
              }}
              placeholder="Wer hat gefragt? (optional)"
              className="h-8 max-w-[220px]"
            />
          </div>
        </Field>
      </div>

      <h3 className="mb-1 mt-5 text-[0.93rem] font-medium text-mute">Aufgeräumte Fassung</h3>
      <NotesBox value={e.clean} onSave={(v) => entries.update(id, { clean: v })} placeholder="(noch keine, das Original gilt)" />

      {related.length > 0 && (
        <>
          <h3 className="mb-1 mt-5 text-[0.93rem] font-medium text-mute">Daraus entstanden</h3>
          {related.map((k) => (
            <TaskRow key={k.id} t={k} />
          ))}
        </>
      )}

      <div className="mt-6 flex gap-2">
        <Button
          size="sm"
          onClick={async () => {
            const tid = await tasks.create({ title: (e.clean || e.original).split("\n")[0].slice(0, 120), topic_id: e.topic_id, entry_id: id, person_id: e.person_id });
            nav.select({ kind: "task", id: tid });
          }}
        >
          <Plus size={14} /> Aufgabe daraus machen
        </Button>
        <Button
          variant="danger"
          size="sm"
          onClick={async () => {
            await entries.remove(id);
            nav.select(null);
            toast("Notiz gelöscht.");
          }}
        >
          <Trash2 size={14} /> Löschen
        </Button>
      </div>
    </div>
  );
}
