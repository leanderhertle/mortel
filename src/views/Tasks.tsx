import { differenceInCalendarDays } from "date-fns";
import { Plus } from "lucide-react";
import { useState } from "react";
import { TaskRow } from "@/components/Rows";
import { Button } from "@/components/ui";
import { parse } from "@/lib/dates";
import { tasks, type Task } from "@/lib/repo";
import { useLocal, useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";
import { TaskTree } from "./TaskTree";
import { Overview } from "./Overview";

function bucket(t: Task) {
  if (!t.due) return "Ohne Frist";
  const d = differenceInCalendarDays(parse(t.due), new Date());
  if (d < 0) return "Überfällig";
  if (d === 0) return "Heute";
  if (d < 7) return "Diese Woche";
  return "Später";
}
const ORDER = ["Überfällig", "Heute", "Diese Woche", "Später", "Ohne Frist"];

export function Tasks() {
  const { data: open = [] } = useQuery(() => tasks.open(), []);
  const [doneLimit, setDoneLimit] = useState(20);
  const { data: done = [] } = useQuery(() => tasks.done(doneLimit + 1), [doneLimit]);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [mode, setMode] = useLocal<"lage" | "baum" | "liste">("aufgaben-ansicht-2", "lage");

  async function add() {
    if (!title.trim()) return;
    await tasks.create({ title, due: due || null });
    setTitle("");
    setDue("");
  }

  const groups = ORDER.map((g) => [g, open.filter((t) => bucket(t) === g)] as const).filter(([, l]) => l.length);

  return (
    <div className={cn("mx-auto px-8 pb-16 pt-9", mode === "lage" ? "max-w-[1120px]" : mode === "baum" ? "max-w-[920px]" : "max-w-[760px]")}>
      <div className="mb-5 flex items-end justify-between gap-4">
        <h1 className="serif text-[2.15rem] font-medium leading-[1.15]">Aufgaben</h1>
        <div className="flex shrink-0 rounded-lg bg-hover p-0.5 text-[0.9rem]">
          {(
            [
              ["lage", "Überblick"],
              ["baum", "Nach Themen"],
              ["liste", "Nach Frist"],
            ] as const
          ).map(([id, l]) => (
            <button key={id} onClick={() => setMode(id)} className={cn("rounded-md px-3 py-1", mode === id ? "bg-press text-ink" : "text-mute hover:text-ink")}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {mode === "lage" && <Overview />}
      {mode !== "lage" && <div className="flex items-center gap-2 rounded-2xl border border-line bg-card px-3 py-2">
        <Plus size={17} className="ml-1 text-acc" />
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          placeholder="Neue Aufgabe …"
          className="min-w-0 flex-1 bg-transparent py-1 outline-none placeholder:text-dim"
        />
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="rounded-md bg-side px-2 py-1 text-[0.86rem] text-mute outline-none [color-scheme:dark]" aria-label="Frist" />
        <Button size="sm" variant="primary" onClick={add} disabled={!title.trim()}>
          Anlegen
        </Button>
      </div>}

      {mode === "baum" && <TaskTree />}
      {mode === "liste" && groups.map(([g, list]) => (
        <section key={g} className="mt-7">
          <h3 className={"mb-1 text-[0.93rem] font-medium " + (g === "Überfällig" ? "text-acc" : "text-mute")}>
            {g} <span className="ml-1 text-dim">{list.length}</span>
          </h3>
          {list.map((t) => (
            <TaskRow key={t.id} t={t} />
          ))}
        </section>
      ))}
      {mode === "liste" && !open.length && <div className="font-hand mt-10 text-center text-[1.5rem] text-dim">alles erledigt. wirklich alles.</div>}

      {mode !== "lage" && done.length > 0 && (
        <section className="mt-10">
          <h3 className="mb-1 text-[0.93rem] font-medium text-dim">Erledigt</h3>
          <div className="opacity-55 transition-opacity hover:opacity-80">
            {done.slice(0, doneLimit).map((t) => (
              <TaskRow key={t.id} t={t} />
            ))}
          </div>
          {done.length > doneLimit && (
            <button onClick={() => setDoneLimit(doneLimit + 40)} className="mt-2 px-3 text-[0.9rem] text-dim hover:text-ink">
              Weitere anzeigen
            </button>
          )}
        </section>
      )}
    </div>
  );
}
