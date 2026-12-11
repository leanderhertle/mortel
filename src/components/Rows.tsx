import { AlertCircle, Sparkles, Star, User, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Checkbox, Input } from "@/components/ui";
import { applySuggestion, parseSuggestion, undoApply } from "@/lib/ai";
import { retryFailed } from "@/lib/aiQueue";
import { dueTone, fmtDue, fmtWhen } from "@/lib/dates";
import { useNav } from "@/lib/nav";
import { entries, statusOf, tasks, type Entry, type Suggestion, type Task, type Topic } from "@/lib/repo";
import { cn } from "@/lib/utils";
import { Circled } from "./Doodles";

export async function toggleTask(t: Task, done: boolean) {
  await tasks.setDone(t.id, done);
  if (done)
    toast("Erledigt. Ein Fenster mehr leuchtet in deiner Stadt.", {
      description: t.title,
      action: { label: "Rückgängig", onClick: () => tasks.setDone(t.id, false) },
    });
}

export function DueLabel({ due, time, circle }: { due: string | null; time?: string | null; circle?: boolean }) {
  if (!due) return null;
  const tone = dueTone(due);
  const label = fmtDue(due, time);
  const cls = cn("whitespace-nowrap text-[0.86rem]", tone === "over" || tone === "today" ? "text-acc" : tone === "soon" ? "text-warn" : "text-dim");
  if (circle && tone === "today")
    return (
      <Circled>
        <small className={cls}>{label}</small>
      </Circled>
    );
  return <small className={cls}>{label}</small>;
}

export function TaskRow({ t, showTopic = true, circle }: { t: Task; showTopic?: boolean; circle?: boolean }) {
  const nav = useNav();
  const active = nav.sel?.kind === "task" && nav.sel.id === t.id;
  return (
    <div
      onClick={() => nav.select({ kind: "task", id: t.id })}
      className={cn("group flex items-center gap-3 rounded-[10px] px-3 py-2.5 hover:bg-hover", active && "bg-hover")}
    >
      <Checkbox checked={!!t.done_at} onChange={(v) => toggleTask(t, v)} label="Erledigt" />
      <span className={cn("min-w-0 flex-1 truncate", t.done_at && "text-mute line-through decoration-dim/60")}>{t.title}</span>
      {t.is_win ? <Star size={13} className="shrink-0 fill-acc text-acc" /> : null}
      {showTopic && t.topic_name && <span className="max-w-[180px] shrink truncate text-[0.82rem] text-dim">{t.topic_name}</span>}
      {!t.done_at && <DueLabel due={t.due} time={t.due_time} circle={circle} />}
    </div>
  );
}

export function TopicRow({ t }: { t: Topic }) {
  const nav = useNav();
  const st = statusOf(t.status);
  const active = nav.sel?.kind === "topic" && nav.sel.id === t.id;
  return (
    <div onClick={() => nav.select({ kind: "topic", id: t.id })} className={cn("flex items-center gap-3 rounded-[10px] px-3 py-2.5 hover:bg-hover", active && "bg-hover")}>
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: st.color }} />
      <span className={cn("min-w-0 flex-1 truncate", t.status === "erledigt" && "text-mute")}>{t.name}</span>
      {t.is_win ? <Star size={13} className="shrink-0 fill-acc text-acc" /> : null}
      {t.area && <span className="truncate text-[0.82rem] text-dim">{t.area}</span>}
      {!!t.open_tasks && <span className="text-[0.82rem] tabular-nums text-mute">{t.open_tasks} offen</span>}
      <small className="w-[92px] shrink-0 text-right text-[0.82rem] text-dim">{fmtWhen(t.last_activity, false)}</small>
    </div>
  );
}

export function EntryCard({ e }: { e: Entry }) {
  const nav = useNav();
  const active = nav.sel?.kind === "entry" && nav.sel.id === e.id;
  return (
    <div onClick={() => nav.select({ kind: "entry", id: e.id })} className={cn("rounded-[12px] px-3.5 py-3 hover:bg-hover", active && "bg-hover")}>
      <div className="flex items-center gap-2 text-[0.82rem] text-dim">
        <span>{fmtWhen(e.created_at)}</span>
        {e.topic_name ? (
          <span className="truncate text-mute">· {e.topic_name}</span>
        ) : e.ai_state === "neu" ? (
          <span className="text-acc">· wartet aufs Einsortieren</span>
        ) : e.ai_state === "vorschlag" ? (
          <span className="flex items-center gap-1 text-acc">
            · <Sparkles size={12} /> Vorschlag wartet
          </span>
        ) : e.ai_state === "fehler" ? (
          <span className="text-warn">· nicht einsortiert</span>
        ) : (
          <span>· ohne Thema</span>
        )}
        {e.person_name && (
          <span className="flex items-center gap-1">
            · <User size={11} /> {e.person_name}
          </span>
        )}
      </div>
      <p className={cn("serif selectable mt-0.5 whitespace-pre-wrap text-[1.08rem] leading-[1.45]", (e.clean || e.original).length > 700 && "line-clamp-[8]")}>{e.clean || e.original}</p>
      {(e.clean || e.original).length > 700 && <div className="mt-1 text-[0.84rem] text-dim">Ganzer Text in der Detailansicht</div>}
    </div>
  );
}

/** Vorschlag der KI: prüfen, anpassen, übernehmen oder verwerfen. */
export function SuggestionCard({ e, topicsList }: { e: Entry; topicsList: Topic[] }) {
  const parsed = parseSuggestion(e);
  const [sug, setSug] = useState<Suggestion | null>(parsed);
  const [topicName, setTopicName] = useState(() => {
    if (!parsed) return "";
    if (parsed.topic_id) return topicsList.find((t) => t.id === parsed.topic_id)?.name ?? "";
    return parsed.new_topic ?? "";
  });
  const [keep, setKeep] = useState<boolean[]>(() => parsed?.tasks.map(() => true) ?? []);
  const [folder, setFolder] = useState(() => parsed?.area ?? "");
  const [notes, setNotes] = useState(() => parsed?.notes ?? "");
  if (!sug) return null;

  const existing = topicsList.find((t) => t.name.toLowerCase() === topicName.trim().toLowerCase());

  async function accept() {
    const final: Suggestion = {
      ...sug!,
      topic_id: existing?.id ?? null,
      new_topic: existing ? null : topicName.trim() || null,
      tasks: sug!.tasks.filter((_, i) => keep[i]),
      area: folder.trim() || null,
      notes: notes.trim() || null,
    };
    const undo = await applySuggestion(e, final);
    toast("Übernommen", { action: { label: "Rückgängig", onClick: () => undoApply(undo) } });
  }
  async function reject() {
    await entries.update(e.id, { ai_state: "verworfen" });
    toast("Vorschlag verworfen. Die Notiz bleibt im Logbuch.");
  }

  return (
    <div className="rounded-2xl border border-line bg-card p-4">
      <div className="mb-1 flex items-center gap-2 text-[0.82rem] text-dim">
        <Sparkles size={13} className="text-acc" /> {fmtWhen(e.created_at)} notiert
      </div>
      <p className="font-hand selectable mb-3 text-[1.4rem] leading-[1.2] text-mute">„{e.original}"</p>

      <div className="grid grid-cols-[92px_1fr] items-center gap-x-3 gap-y-2 text-[0.92rem]">
        <span className="text-dim">Thema</span>
        <div className="flex items-center gap-2">
          <Input list={"topics-" + e.id} value={topicName} onChange={(ev) => setTopicName(ev.target.value)} placeholder="ohne Thema" className="h-8" />
          <datalist id={"topics-" + e.id}>
            {topicsList.map((t) => (
              <option key={t.id} value={t.name} />
            ))}
          </datalist>
          {topicName.trim() && !existing && <span className="whitespace-nowrap text-[0.82rem] text-acc">neu</span>}
        </div>
        <span className="text-dim">Ordner</span>
        <Input value={folder} onChange={(ev) => setFolder(ev.target.value)} placeholder="Hauptordner › Unterordner" className="h-8" />
        {notes && (
          <>
            <span className="self-start pt-1 text-dim">Notizen</span>
            <textarea
              value={notes}
              onChange={(ev) => setNotes(ev.target.value)}
              rows={Math.min(6, notes.split("\n").length + 1)}
              className="selectable w-full resize-y rounded-md bg-side px-2 py-1.5 text-[0.9rem] leading-[1.45] text-mute outline-none"
            />
          </>
        )}
        {sug.clean !== e.original && (
          <>
            <span className="self-start pt-1 text-dim">Aufgeräumt</span>
            <p className="serif selectable text-[1rem] leading-[1.45]">{sug.clean}</p>
          </>
        )}
        {(sug.questions?.length ?? 0) > 0 && (
          <>
            <span className="self-start text-dim">Frage an dich</span>
            <div className="flex flex-col gap-0.5">
              {sug.questions!.map((q, i) => (
                <span key={i} className="flex items-start gap-2 text-mute">
                  <span className="flex-1">{q.question}</span>
                  <button
                    onClick={() => setSug({ ...sug, questions: sug.questions!.filter((_, j) => j !== i) })}
                    className="mt-1 text-dim hover:text-ink"
                    aria-label="Frage weglassen"
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
              <span className="text-[0.8rem] text-dim">landet unter Wissen, beantworten wenn du Zeit hast</span>
            </div>
          </>
        )}
        {sug.person && (
          <>
            <span className="text-dim">Person</span>
            <span className="flex items-center gap-2">
              {sug.person}
              <button onClick={() => setSug({ ...sug, person: null })} className="text-dim hover:text-ink" aria-label="Person entfernen">
                <X size={13} />
              </button>
            </span>
          </>
        )}
        {sug.tasks.length > 0 && (
          <>
            <span className="self-start pt-1.5 text-dim">Aufgaben</span>
            <div className="flex flex-col gap-1">
              {sug.tasks.map((t, i) => (
                <div key={i} className="flex items-center gap-2.5">
                  <Checkbox checked={keep[i]} onChange={(v) => setKeep(keep.map((k, j) => (j === i ? v : k)))} label="Aufgabe übernehmen" />
                  <input
                    value={t.title}
                    onChange={(ev) => setSug({ ...sug, tasks: sug.tasks.map((x, j) => (j === i ? { ...x, title: ev.target.value } : x)) })}
                    className={cn("min-w-0 flex-1 bg-transparent outline-none", !keep[i] && "text-dim line-through")}
                  />
                  <input
                    type="date"
                    value={t.due ?? ""}
                    onChange={(ev) => setSug({ ...sug, tasks: sug.tasks.map((x, j) => (j === i ? { ...x, due: ev.target.value || null } : x)) })}
                    className="rounded-md bg-side px-1.5 py-0.5 text-[0.84rem] text-mute outline-none [color-scheme:dark]"
                  />
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="mt-4 flex gap-2">
        <Button variant="primary" size="sm" onClick={accept}>
          Übernehmen
        </Button>
        <Button variant="ghost" size="sm" onClick={reject}>
          Verwerfen
        </Button>
      </div>
    </div>
  );
}

export function FailedNote({ list }: { list: Entry[] }) {
  if (!list.length) return null;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line px-3.5 py-2.5 text-[0.9rem] text-mute">
      <AlertCircle size={16} className="text-warn" />
      <span className="flex-1">
        {list.length === 1 ? "Eine Notiz konnte" : `${list.length} Notizen konnten`} nicht automatisch einsortiert werden.
      </span>
      <Button size="sm" variant="ghost" onClick={() => retryFailed(list.map((e) => e.id))}>
        Nochmal versuchen
      </Button>
    </div>
  );
}
