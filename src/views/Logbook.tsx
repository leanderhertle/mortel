import { X } from "lucide-react";
import { useState } from "react";
import { CaptureBox } from "@/components/CaptureBox";
import { EntryCard } from "@/components/Rows";
import { processQueue } from "@/lib/aiQueue";
import { dayKey, fmtDate } from "@/lib/dates";
import { useNav } from "@/lib/nav";
import { closings, entries, type Entry } from "@/lib/repo";
import { useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

function dayLabel(d: string) {
  const today = dayKey();
  const y = dayKey(new Date(Date.now() - 864e5));
  if (d === today) return "Heute";
  if (d === y) return "Gestern";
  return fmtDate(d, "EEEE, d. MMMM");
}

export function Logbook() {
  const nav = useNav();
  const [filter, setFilter] = useState<"alle" | "ohne">("alle");
  const { data: list = [] } = useQuery(
    () => entries.list({ day: nav.logDay ?? undefined, unsorted: filter === "ohne", limit: 500 }),
    [nav.logDay, filter],
  );
  const { data: closing } = useQuery(async () => (nav.logDay ? closings.get(nav.logDay) : null), [nav.logDay]);

  const groups: [string, Entry[]][] = [];
  for (const e of list) {
    const d = dayKey(new Date(e.created_at));
    const g = groups[groups.length - 1];
    if (g && g[0] === d) g[1].push(e);
    else groups.push([d, [e]]);
  }

  return (
    <div className="mx-auto max-w-[760px] px-8 pb-16 pt-9">
      <div className="mb-5 flex items-end justify-between">
        <h1 className="serif text-[2.15rem] font-medium leading-[1.15]">Logbuch</h1>
        <div className="flex rounded-lg bg-hover p-0.5 text-[0.9rem]">
          {(
            [
              ["alle", "Alles"],
              ["ohne", "Ohne Thema"],
            ] as const
          ).map(([id, l]) => (
            <button key={id} onClick={() => setFilter(id)} className={cn("rounded-md px-3 py-1", filter === id ? "bg-press text-ink" : "text-mute hover:text-ink")}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {nav.logDay && (
        <div className="mb-4 flex items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-full bg-acc-soft px-3 py-1 text-[0.9rem] text-acc">
            {dayLabel(nav.logDay)}
            <button onClick={() => nav.setLogDay(null)} aria-label="Filter entfernen">
              <X size={14} />
            </button>
          </span>
        </div>
      )}
      {!nav.logDay && <CaptureBox onSaved={() => processQueue()} />}
      {closing && (
        <div className="mt-4 rounded-xl border border-line bg-card px-4 py-3">
          <div className="mb-1 text-[0.82rem] text-dim">Tagesabschluss</div>
          <p className="serif selectable whitespace-pre-wrap text-[1.05rem]">{closing.summary}</p>
        </div>
      )}
      {groups.map(([d, es]) => (
        <section key={d} className="mt-7">
          <h3 className="mb-1 px-3.5 text-[0.93rem] font-medium text-mute">{dayLabel(d)}</h3>
          {es.map((e) => (
            <EntryCard key={e.id} e={e} />
          ))}
        </section>
      ))}
      {!list.length && <div className="font-hand mt-10 text-center text-[1.5rem] text-dim">{nav.logDay ? "an dem Tag ist nichts notiert" : "hier landet alles, was du notierst"}</div>}
    </div>
  );
}
