import { CalendarPlus, GripHorizontal, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Checkbox, Input, Popover } from "@/components/ui";
import { hasKey, planDay, planStart, simplePlan, toHHMM, toMin, type PlanProposal } from "@/lib/ai";
import { dayKey } from "@/lib/dates";
import { useNav } from "@/lib/nav";
import { plan, tasks } from "@/lib/repo";
import { useSettings } from "@/lib/settings";
import { useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

/* Tagesplan als Zeitleiste. Gemini (oder ein einfacher Vorschlag ohne KI) legt Blöcke an,
 * Leander schiebt sie mit der Maus, zieht sie länger oder kürzer, hakt ab.
 * Rechte Spur "nebenher": Dinge, die von selbst laufen (Installation, Upload, Warten). */

const PPM = 1.25; // Pixel pro Minute
const SNAP = 15;

function useNow() {
  const [n, setN] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setN(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return n.getHours() * 60 + n.getMinutes();
}

export function DayPlan() {
  const nav = useNav();
  const { s, set } = useSettings();
  const day = dayKey();
  const { data: blocks = [] } = useQuery(() => plan.forDay(day), [day]);
  const { data: open = [] } = useQuery(() => tasks.open(), []);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<{ id: number; mode: "move" | "size"; y0: number; x0: number; start: number; minutes: number; lane: number } | null>(null);
  const [preview, setPreview] = useState<{ id: number; start: number; minutes: number; lane: number } | null>(null);
  const [newBlock, setNewBlock] = useState("");
  const [find, setFind] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const now = useNow();

  const from = Math.floor(Math.min(toMin(s.day_start), ...blocks.map((b) => toMin(b.start))) / 60) * 60;
  const to = Math.ceil(Math.max(toMin(s.day_end), ...blocks.map((b) => toMin(b.start) + b.minutes)) / 60) * 60;
  const hours = useMemo(() => Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60), [from, to]);
  const note = useMemo(() => {
    try {
      const j = JSON.parse(s.plan_note || "{}") as { day?: string; text?: string };
      return j.day === day ? j.text : "";
    } catch {
      return "";
    }
  }, [s.plan_note, day]);

  const planned = new Set(blocks.map((b) => b.task_id).filter(Boolean));
  const candidates = open.filter((t) => !planned.has(t.id) && (!find.trim() || (t.title + " " + (t.topic_name ?? "")).toLowerCase().includes(find.toLowerCase()))).slice(0, 40);

  /** Nächste freie Zeit in der Hauptspur ab jetzt */
  function nextFree(len: number) {
    let t = planStart(s);
    const busyL = blocks.filter((b) => b.lane === 0).map((b) => [toMin(b.start), toMin(b.start) + b.minutes] as const).sort((a, b) => a[0] - b[0]);
    for (const [a, b] of busyL) if (t < b && t + len > a) t = b;
    return t;
  }

  async function addTask(id: number) {
    const t = open.find((k) => k.id === id);
    const len = Math.min(120, Math.max(30, Math.round(((t?.effort_hours ?? 0.75) * 60) / 15) * 15));
    await plan.add({ day, task_id: id, start: toHHMM(nextFree(len)), minutes: len });
  }
  async function addFree() {
    if (!newBlock.trim()) return;
    // "10:30 Meeting Vertrieb" oder "Meeting 10:30-11:15"
    const m = newBlock.match(/(\d{1,2})[:.](\d{2})(?:\s*-\s*(\d{1,2})[:.](\d{2}))?/);
    const start = m ? Number(m[1]) * 60 + Number(m[2]) : nextFree(60);
    const minutes = m && m[3] ? Math.max(15, Number(m[3]) * 60 + Number(m[4]) - start) : 60;
    const title = newBlock.replace(m?.[0] ?? "", "").replace(/\s+/g, " ").trim() || "Termin";
    await plan.add({ day, title, start: toHHMM(start), minutes });
    setNewBlock("");
  }

  async function suggest() {
    setBusy(true);
    try {
      const fixed = blocks.filter((b) => !b.task_id);
      const withKey = s.ai_enabled === "an" && (await hasKey());
      let p: PlanProposal;
      try {
        p = withKey ? await planDay(s, fixed) : await simplePlan(s, fixed);
      } catch (e) {
        toast.error("Gemini gerade nicht erreichbar, ich mache einen einfachen Vorschlag", { description: String(e).slice(0, 120) });
        p = await simplePlan(s, fixed);
      }
      const before = blocks;
      // Aufgaben-Blöcke, die noch nicht erledigt sind, ersetzen; Termine und Erledigtes bleiben
      for (const b of blocks) if (b.task_id && !b.done_at) await plan.remove(b.id);
      const doneIds = new Set(blocks.filter((b) => b.done_at).map((b) => b.task_id));
      for (const b of p.blocks) if (!b.task_id || !doneIds.has(b.task_id)) await plan.add({ day, ...b });
      await set("plan_note", JSON.stringify({ day, text: p.note }));
      toast("Tag geplant", {
        description: `${p.blocks.length} Blöcke. Schieb sie, wie es dir passt.`,
        action: {
          label: "Rückgängig",
          onClick: async () => {
            await plan.clear(day);
            for (const b of before) await plan.add({ ...b });
          },
        },
      });
    } finally {
      setBusy(false);
    }
  }

  // Ziehen und Größe ändern
  useEffect(() => {
    if (!drag) return;
    const laneSplit = () => {
      const r = box.current!.getBoundingClientRect();
      return r.left + 52 + (r.width - 52) * 0.68;
    };
    const mv = (e: PointerEvent) => {
      const dm = Math.round((e.clientY - drag.y0) / PPM / SNAP) * SNAP;
      if (drag.mode === "move") {
        const start = Math.max(from, Math.min(to - drag.minutes, drag.start + dm));
        setPreview({ id: drag.id, start, minutes: drag.minutes, lane: e.clientX > laneSplit() ? 1 : 0 });
      } else setPreview({ id: drag.id, start: drag.start, minutes: Math.max(15, Math.min(to - drag.start, drag.minutes + dm)), lane: drag.lane });
    };
    const up = async () => {
      setDrag(null);
      const p = preview;
      setPreview(null);
      if (p) await plan.update(p.id, { start: toHHMM(p.start), minutes: p.minutes, lane: p.lane });
    };
    window.addEventListener("pointermove", mv);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", mv);
      window.removeEventListener("pointerup", up);
    };
  }, [drag, preview, from, to]);

  const y = (min: number) => (min - from) * PPM;
  const height = (to - from) * PPM;
  const lane1 = blocks.some((b) => b.lane === 1) || drag;
  const plannedMin = blocks.filter((b) => b.lane === 0).reduce((a, b) => a + b.minutes, 0);

  return (
    <section className="mt-7">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="text-[0.93rem] font-medium text-mute">
          Dein Tag
          {plannedMin > 0 && <span className="ml-2 text-dim">{(plannedMin / 60).toLocaleString("de", { maximumFractionDigits: 1 })} Std. verplant</span>}
        </h3>
        <span className="flex-1" />
        <Popover
          align="end"
          className="w-[360px]"
          trigger={
            <Button size="sm" variant="ghost">
              <Plus size={14} /> Aufgabe einplanen
            </Button>
          }
        >
          <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Aufgabe suchen …" className="mb-1.5 h-8" autoFocus />
          <div className="max-h-[300px] overflow-y-auto">
            {candidates.map((t) => (
              <button key={t.id} onClick={() => addTask(t.id)} className="block w-full rounded-lg px-2.5 py-1.5 text-left hover:bg-hover">
                <div className="truncate">{t.title}</div>
                <div className="truncate text-[0.8rem] text-dim">
                  {[t.topic_name, t.due && `bis ${t.due.slice(8, 10)}.${t.due.slice(5, 7)}.`].filter(Boolean).join(" · ") || "ohne Thema"}
                </div>
              </button>
            ))}
            {!candidates.length && <div className="px-2.5 py-2 text-dim">nichts mehr offen</div>}
          </div>
          <div className="mt-1.5 border-t border-line pt-2">
            <div className="mb-1 px-1 text-[0.8rem] text-dim">Oder einen Termin eintragen, z. B. „10:30-11:15 Meeting Vertrieb“</div>
            <div className="flex gap-1.5">
              <Input value={newBlock} onChange={(e) => setNewBlock(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addFree()} placeholder="Termin …" className="h-8" />
              <Button size="sm" onClick={addFree} disabled={!newBlock.trim()}>
                <CalendarPlus size={14} />
              </Button>
            </div>
          </div>
        </Popover>
        {blocks.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => plan.clear(day)} title="Plan leeren">
            <Trash2 size={14} />
          </Button>
        )}
        <Button size="sm" onClick={suggest} disabled={busy}>
          <Sparkles size={14} className="text-acc" /> {busy ? "plane …" : blocks.length ? "Neu vorschlagen" : "Tag vorschlagen"}
        </Button>
      </div>

      {note && <p className="font-hand mb-2 px-1 text-[1.25rem] leading-snug text-acc">{note}</p>}

      <div ref={box} className={cn("relative select-none rounded-xl bg-card/60", drag && "cursor-grabbing")} style={{ height: height + 16 }}>
        {lane1 && (
          <div className="absolute bottom-2 top-2 rounded-lg bg-white/[0.025]" style={{ left: "calc(52px + (100% - 52px) * 0.68)", right: 8 }}>
            <span className="absolute right-2 top-1 text-[0.74rem] text-dim">nebenher</span>
          </div>
        )}
        {hours.map((h) => (
          <div key={h} className="absolute left-0 right-0 flex -translate-y-1/2 items-center" style={{ top: y(h) + 8 }}>
            <span className="w-[46px] pr-2 text-right text-[0.76rem] tabular-nums text-dim">{String(h / 60).padStart(2, "0")}:00</span>
            <span className="flex-1 border-t border-line/60" />
          </div>
        ))}
        {now >= from && now <= to && (
          <div className="pointer-events-none absolute left-[46px] right-2 z-10 flex items-center" style={{ top: y(now) + 8 }}>
            <span className="h-2 w-2 -translate-x-1 rounded-full bg-acc" />
            <span className="flex-1 border-t border-acc/80" />
          </div>
        )}
        {!blocks.length && (
          <div className="absolute inset-x-14 top-10 text-center text-dim">
            <div className="font-hand text-[1.45rem]">noch nichts geplant</div>
            <div className="text-[0.9rem]">„Tag vorschlagen“ legt dir einen Plan aus deinen Aufgaben an. Danach kannst du alles verschieben.</div>
          </div>
        )}
        {blocks.map((b) => {
          const pv = preview?.id === b.id ? preview : null;
          const start = pv?.start ?? toMin(b.start);
          const minutes = pv?.minutes ?? b.minutes;
          const lane = pv?.lane ?? b.lane;
          const h = minutes * PPM;
          const title = b.task_title ?? b.title ?? "Block";
          const isTerm = !b.task_id;
          return (
            <div
              key={b.id}
              className={cn(
                "group absolute overflow-hidden rounded-lg border px-2.5 py-1 text-[0.9rem] transition-shadow",
                isTerm ? "border-line bg-[#2f2f2c]" : "border-acc/30 bg-acc/[0.13]",
                b.done_at && "opacity-50",
                pv && "z-20 shadow-[0_8px_24px_#0007]",
              )}
              style={{
                top: y(start) + 8 + 1,
                height: h - 2,
                left: lane === 0 ? 52 : "calc(52px + (100% - 52px) * 0.68 + 4px)",
                width: lane === 0 ? "calc((100% - 52px) * 0.68 - 6px)" : "calc((100% - 52px) * 0.32 - 12px)",
              }}
            >
              <div
                className="absolute inset-0 cursor-grab"
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest("button")) return;
                  setDrag({ id: b.id, mode: "move", y0: e.clientY, x0: e.clientX, start: toMin(b.start), minutes: b.minutes, lane: b.lane });
                }}
                onDoubleClick={() => b.task_id && nav.select({ kind: "task", id: b.task_id })}
              />
              <div className="pointer-events-none relative flex items-start gap-2">
                {b.task_id && (
                  <span className="pointer-events-auto mt-[1px]">
                    <Checkbox checked={!!b.done_at} onChange={(v) => tasks.setDone(b.task_id!, v)} label="Erledigt" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className={cn("truncate leading-snug", b.done_at && "line-through")}>{title}</div>
                  {h >= 38 && (
                    <div className="truncate text-[0.78rem] text-dim">
                      {toHHMM(start)} bis {toHHMM(start + minutes)}
                      {b.topic_name ? ` · ${b.topic_name}` : ""}
                    </div>
                  )}
                  {h >= 60 && b.note && <div className="mt-0.5 line-clamp-2 text-[0.8rem] leading-snug text-mute">{b.note}</div>}
                </div>
                <button onClick={() => plan.remove(b.id)} className="pointer-events-auto grid h-5 w-5 shrink-0 place-items-center rounded text-dim opacity-0 hover:text-ink group-hover:opacity-100" aria-label="Aus dem Plan nehmen">
                  <X size={13} />
                </button>
              </div>
              <div
                className="absolute inset-x-0 bottom-0 flex h-2 cursor-ns-resize justify-center opacity-0 group-hover:opacity-100"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDrag({ id: b.id, mode: "size", y0: e.clientY, x0: e.clientX, start: toMin(b.start), minutes: b.minutes, lane: b.lane });
                }}
              >
                <GripHorizontal size={10} className="text-dim" />
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 px-1 text-[0.8rem] text-dim">Ziehen zum Verschieben, unten am Block für die Dauer, nach rechts für „nebenher“. Doppelklick öffnet die Aufgabe.</div>
    </section>
  );
}
