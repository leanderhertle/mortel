import { addMonths, endOfMonth, format, getDay, startOfMonth } from "date-fns";
import { ChevronLeft, ChevronRight, Plus, Search, Settings } from "lucide-react";
import { useState } from "react";
import { Kbd, Tip } from "@/components/ui";
import { dayKey, de } from "@/lib/dates";
import { useNav, type View } from "@/lib/nav";
import { activityByDay, entries, knowledge, statusOf, tasks, topics } from "@/lib/repo";
import { useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

export function Sidebar() {
  const nav = useNav();
  const { data: counts } = useQuery(() => tasks.counts(), []);
  const { data: allTopics } = useQuery(() => topics.list({ status: "aktiv" }), []);
  const { data: unsorted } = useQuery(() => entries.list({ unsorted: true, limit: 999 }), []);
  const { data: recent } = useQuery(() => topics.recent(6), []);
  const { data: openQ } = useQuery(() => knowledge.countOpen(), []);

  const items: { id: View; label: string; n?: number | string }[] = [
    { id: "heute", label: "Heute", n: counts?.today || "" },
    { id: "aufgaben", label: "Workbench", n: counts?.open || "" },
    { id: "themen", label: "Themen", n: allTopics?.length || "" },
    { id: "wissen", label: "Wissen", n: openQ ? `${openQ} ${openQ === 1 ? "Frage" : "Fragen"}` : "" },
    { id: "werkbericht", label: "Werkbericht" },
    { id: "logbuch", label: "Logbuch", n: unsorted?.length ? `${unsorted.length} neu` : "" },
  ];

  return (
    <aside className="flex h-full w-[232px] shrink-0 flex-col gap-0.5 bg-side px-3 pb-2 pt-4">
      <div data-tauri-drag-region className="flex items-center gap-2 px-2.5 pb-4 pt-1">
        <img src="/logo.png" alt="" className="h-[22px] w-[22px]" draggable={false} />
        <span className="serif text-[1.36rem] font-semibold">Mortel</span>
        <Tip text="Einstellungen" side="bottom">
          <button onClick={() => nav.openSettings("aussehen")} aria-label="Einstellungen" className="ml-auto grid h-8 w-8 place-items-center rounded-lg text-dim hover:bg-hover hover:text-ink">
            <Settings size={17} />
          </button>
        </Tip>
      </div>

      <button onClick={() => nav.setCapture(true)} className="mb-1 flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-ink hover:bg-hover">
        <b className="grid h-[22px] w-[22px] place-items-center rounded-full bg-acc text-[#1f1e1d]">
          <Plus size={15} strokeWidth={2.6} />
        </b>
        Neu notieren
      </button>
      <button onClick={() => nav.setSearchOpen(true)} className="mb-2.5 flex items-center gap-2.5 rounded-[10px] px-2.5 py-1.5 text-mute hover:bg-hover hover:text-ink">
        <Search size={16} className="ml-[3px]" />
        <span className="flex-1 text-left">Suchen</span>
        <span className="flex gap-1 opacity-70">
          <Kbd>Strg</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      {items.map((it) => (
        <button
          key={it.id}
          onClick={() => nav.go(it.id)}
          className={cn(
            "flex justify-between rounded-[9px] px-2.5 py-2 text-left",
            nav.view === it.id ? "bg-hover text-ink" : "text-mute hover:bg-hover/60 hover:text-ink",
          )}
        >
          <span>{it.label}</span>
          <span className={cn("tabular-nums text-[0.86rem]", nav.view === it.id ? "text-acc" : "text-dim")}>{it.n}</span>
        </button>
      ))}

      <div className="px-2.5 pb-1.5 pt-5 text-[0.86rem] text-dim">Zuletzt bearbeitet</div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {recent?.map((t) => (
          <button
            key={t.id}
            onClick={() => nav.go("themen", { kind: "topic", id: t.id })}
            className={cn(
              "flex w-full items-center truncate rounded-lg px-2.5 py-1.5 text-left text-mute hover:bg-hover/60 hover:text-ink",
              nav.sel?.kind === "topic" && nav.sel.id === t.id && "text-ink",
            )}
          >
            <span className="mr-2.5 inline-block h-[7px] w-[7px] shrink-0 rounded-full" style={{ background: statusOf(t.status).color }} />
            <span className="truncate">{t.name}</span>
          </button>
        ))}
        {recent && !recent.length && <div className="font-hand px-2.5 text-[1.2rem] text-dim">noch leer, notier einfach los</div>}
      </div>

      <MiniCalendar />
    </aside>
  );
}

function MiniCalendar() {
  const nav = useNav();
  const [offset, setOffset] = useState(0);
  const month = addMonths(new Date(), offset);
  const from = startOfMonth(month);
  const to = endOfMonth(month);
  const { data: act } = useQuery(() => activityByDay(dayKey(from), dayKey(to)), [offset]);
  const lead = (getDay(from) + 6) % 7; // Montag zuerst
  const days = to.getDate();
  const today = dayKey();
  const level = (n: number) => (n >= 8 ? 3 : n >= 4 ? 2 : n >= 1 ? 1 : 0);
  const bg = ["", "color-mix(in srgb, var(--acc) 18%, #1f1e1d)", "color-mix(in srgb, var(--acc) 38%, #1f1e1d)", "color-mix(in srgb, var(--acc) 62%, #1f1e1d)"];

  return (
    <div className="mt-2 border-t border-line px-1.5 pb-1 pt-3">
      <div className="flex items-center justify-between px-1 pb-1.5 text-dim">
        <span className="font-hand text-[1.45rem] leading-none text-ink">{format(month, "MMMM", { locale: de })}</span>
        <span className="flex">
          <button onClick={() => setOffset(offset - 1)} className="rounded p-0.5 hover:text-ink" aria-label="Vormonat">
            <ChevronLeft size={15} />
          </button>
          <button onClick={() => setOffset(Math.min(0, offset + 1))} className="rounded p-0.5 hover:text-ink disabled:opacity-30" disabled={offset >= 0} aria-label="Nächster Monat">
            <ChevronRight size={15} />
          </button>
        </span>
      </div>
      <div className="grid grid-cols-7 gap-[3px] text-center text-[0.76rem]">
        {["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((d) => (
          <b key={d} className="pb-0.5 font-medium text-dim">
            {d}
          </b>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={"l" + i} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const d = new Date(month.getFullYear(), month.getMonth(), i + 1);
          const k = dayKey(d);
          const n = act?.[k] ?? 0;
          const lv = level(n);
          return (
            <Tip key={k} text={n ? `${format(d, "EEEE, d. MMMM", { locale: de })}: ${n} Punkte` : format(d, "EEEE, d. MMMM", { locale: de })}>
              <button
                onClick={() => {
                  nav.go("logbuch");
                  nav.setLogDay(k);
                }}
                className={cn(
                  "rounded-md py-[3px] tabular-nums text-mute hover:outline hover:outline-1 hover:outline-line",
                  lv >= 2 && "text-ink",
                  k === today && "outline outline-[1.5px] outline-acc text-ink",
                  k > today && "opacity-40",
                )}
                style={{ background: bg[lv] }}
              >
                {i + 1}
              </button>
            </Tip>
          );
        })}
      </div>
      <div className="font-hand playful px-1 pt-1.5 text-[1.05rem] text-dim">mehr Farbe = mehr geschafft</div>
    </div>
  );
}
