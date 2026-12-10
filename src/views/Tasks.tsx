import { differenceInCalendarDays } from "date-fns";
import { Plus } from "lucide-react";
import { useState } from "react";
import { TaskRow } from "@/components/Rows";
import { Button } from "@/components/ui";
import { parse } from "@/lib/dates";
import { tasks, type Task } from "@/lib/repo";
import { useQuery } from "@/lib/store";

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
  const [showDone, setShowDone] = useState(false);
  const { data: done = [] } = useQuery(async () => (showDone ? tasks.done(60) : []), [showDone]);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");

  async function add() {
    if (!title.trim()) return;
    await tasks.create({ title, due: due || null });
    setTitle("");
    setDue("");
  }

  const groups = ORDER.map((g) => [g, open.filter((t) => bucket(t) === g)] as const).filter(([, l]) => l.length);

  return (
    <div className="mx-auto max-w-[760px] px-8 pb-16 pt-9">
      <h1 className="serif mb-5 text-[2.15rem] font-medium leading-[1.15]">Aufgaben</h1>
      <div className="flex items-center gap-2 rounded-2xl border border-line bg-card px-3 py-2">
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
      </div>

      {groups.map(([g, list]) => (
        <section key={g} className="mt-7">
          <h3 className={"mb-1 text-[0.93rem] font-medium " + (g === "Überfällig" ? "text-acc" : "text-mute")}>
            {g} <span className="ml-1 text-dim">{list.length}</span>
          </h3>
          {list.map((t) => (
            <TaskRow key={t.id} t={t} />
          ))}
        </section>
      ))}
      {!open.length && <div className="font-hand mt-10 text-center text-[1.5rem] text-dim">alles erledigt. wirklich alles.</div>}

      <button onClick={() => setShowDone(!showDone)} className="mt-8 text-[0.9rem] text-dim hover:text-ink">
        {showDone ? "Erledigte ausblenden" : "Erledigte anzeigen"}
      </button>
      {showDone && (
        <div className="mt-2">
          {done.map((t) => (
            <TaskRow key={t.id} t={t} />
          ))}
        </div>
      )}
    </div>
  );
}
