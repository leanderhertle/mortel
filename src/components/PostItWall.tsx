import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { Plus, Search, X } from "lucide-react";
import { dayKey } from "@/lib/dates";
import { tasks, type Task } from "@/lib/repo";
import { useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

/* Zettel für heute: frei auf einer Pinnwand, nur bis Mitternacht.
 * Die Zettel liegen nur im Speicher des Fensters (localStorage, je Tag), nicht in der Datenbank.
 * Angehängte Aufgaben sind echte Aufgaben: Abhaken erledigt sie wirklich. */

interface Note {
  id: string;
  x: number;
  y: number;
  rot: number;
  color: number;
  text: string;
  taskIds: number[];
}
interface Wall {
  day: string;
  notes: Note[];
  due: { x: number; y: number };
}

const COLORS = ["#e9d58a", "#e7a888", "#a9c8a4", "#a9c2de", "#d9b8d8"];
const INK = "#2a2620";
const KEY = "mortel:zettel";
const NOTE_W = 210;

function load(): Wall {
  const empty: Wall = { day: dayKey(), notes: [], due: { x: 18, y: 26 } };
  try {
    const w = JSON.parse(localStorage.getItem(KEY) ?? "null") as Wall | null;
    return w && w.day === dayKey() ? w : empty;
  } catch {
    return empty;
  }
}

export function PostItWall() {
  const [wall, setWall] = useState<Wall>(load);
  const boardRef = useRef<HTMLDivElement>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [picker, setPicker] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(wall));
  }, [wall]);
  // Um Mitternacht leer: einmal pro Minute prüfen
  useEffect(() => {
    const t = setInterval(() => {
      if (wall.day !== dayKey()) setWall(load());
    }, 60_000);
    return () => clearInterval(t);
  }, [wall.day]);

  const ids = useMemo(() => [...new Set(wall.notes.flatMap((n) => n.taskIds))], [wall.notes]);
  const { data: attached = [] } = useQuery(() => tasks.byIds(ids), [ids.join(",")]);
  const { data: due = [] } = useQuery(() => tasks.dueSoon(0), []);
  const byId = new Map(attached.map((t) => [t.id, t]));

  const update = (id: string, patch: Partial<Note>) => setWall((w) => ({ ...w, notes: w.notes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }));
  const remove = (id: string) => setWall((w) => ({ ...w, notes: w.notes.filter((n) => n.id !== id) }));

  function addNote() {
    const W = boardRef.current?.clientWidth ?? 700;
    const k = wall.notes.length;
    const cols = Math.max(1, Math.floor((W - 20) / (NOTE_W + 24)));
    const slot = k + 1; // Platz 0 hat der Fällig-Zettel
    const n: Note = {
      id: Math.random().toString(36).slice(2, 9),
      x: 18 + (slot % cols) * (NOTE_W + 24),
      y: 26 + Math.floor(slot / cols) * 205,
      rot: Math.round((Math.random() * 4 - 2) * 10) / 10,
      color: (k + 1) % COLORS.length,
      text: "",
      taskIds: [],
    };
    setWall((w) => ({ ...w, notes: [...w.notes, n] }));
    setFocusId(n.id);
  }

  // Ziehen
  const drag = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number } | null>(null);
  const startDrag = (e: RPointerEvent, id: string, x: number, y: number) => {
    if ((e.target as HTMLElement).closest("textarea, button, input, label")) return;
    drag.current = { id, sx: e.clientX, sy: e.clientY, ox: x, oy: y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const W = boardRef.current?.clientWidth ?? 700;
    const x = Math.max(0, Math.min(W - NOTE_W, d.ox + e.clientX - d.sx));
    const y = Math.max(0, d.oy + e.clientY - d.sy);
    if (d.id === "due") setWall((w) => ({ ...w, due: { x, y } }));
    else update(d.id, { x, y });
  };
  const endDrag = () => (drag.current = null);

  const bottom = Math.max(wall.due.y + 230, ...wall.notes.map((n) => n.y + 240), 300);

  return (
    <section className="mt-8">
      <div className="mb-2 flex items-baseline gap-3">
        <h3 className="text-[0.93rem] font-medium text-mute">Deine Zettel für heute</h3>
        <span className="font-hand playful text-[1.25rem] text-acc">um Mitternacht ist die Wand wieder leer</span>
        <span className="flex-1" />
        <button onClick={addNote} className="flex items-center gap-1.5 rounded-[10px] border border-line bg-hover px-3 py-1 text-[0.9rem] text-ink hover:bg-press">
          <Plus size={14} /> Zettel
        </button>
      </div>
      <div
        ref={boardRef}
        onPointerMove={onMove}
        onPointerUp={endDrag}
        onDoubleClick={(e) => e.target === e.currentTarget && addNote()}
        className="relative rounded-2xl border border-dashed border-line"
        style={{ height: bottom, backgroundImage: "radial-gradient(#34332f 1px, transparent 1.2px)", backgroundSize: "22px 22px" }}
      >
        {/* Heute fällig */}
        <Paper x={wall.due.x} y={wall.due.y} rot={-2} color={COLORS[0]} onDown={(e) => startDrag(e, "due", wall.due.x, wall.due.y)}>
          <div className="mb-1.5 text-[0.72rem] font-semibold uppercase tracking-[0.05em] opacity-55">Heute fällig</div>
          {due.length ? due.map((t) => <Tick key={t.id} t={t} />) : <div className="font-hand text-[1.35rem] leading-tight opacity-70">nichts fällig. schön.</div>}
        </Paper>

        {wall.notes.map((n) => (
          <Paper key={n.id} x={n.x} y={n.y} rot={n.rot} color={COLORS[n.color % COLORS.length]} onDown={(e) => startDrag(e, n.id, n.x, n.y)}>
            <button onClick={() => remove(n.id)} title="Zettel wegwerfen" className="absolute right-1.5 top-1.5 rounded p-0.5 opacity-0 transition-opacity hover:bg-black/10 group-hover:opacity-60">
              <X size={14} />
            </button>
            <AutoText value={n.text} autoFocus={focusId === n.id} onChange={(text) => update(n.id, { text })} />
            {n.taskIds.map((id) => byId.get(id)).filter(Boolean).map((t) => (
              <Tick key={t!.id} t={t!} onDetach={() => update(n.id, { taskIds: n.taskIds.filter((x) => x !== t!.id) })} />
            ))}
            <button onClick={() => setPicker(picker === n.id ? null : n.id)} className="mt-2 flex items-center gap-1 text-[0.8rem] opacity-60 hover:opacity-100">
              <Plus size={12} /> Aufgabe
            </button>
            {picker === n.id && (
              <TaskPicker
                exclude={n.taskIds}
                suggestion={n.text}
                onClose={() => setPicker(null)}
                onPick={(id) => {
                  update(n.id, { taskIds: [...n.taskIds, id] });
                  setPicker(null);
                }}
              />
            )}
          </Paper>
        ))}

        {!wall.notes.length && (
          <div className="font-hand pointer-events-none absolute right-6 top-8 max-w-[300px] text-right text-[1.35rem] leading-snug text-dim">
            Doppelklick auf die Wand oder „+ Zettel“ für einen neuen Zettel
          </div>
        )}
      </div>
    </section>
  );
}

function Paper({ x, y, rot, color, onDown, children }: { x: number; y: number; rot: number; color: string; onDown: (e: RPointerEvent) => void; children: React.ReactNode }) {
  return (
    <div
      onPointerDown={onDown}
      className="group absolute cursor-grab rounded-[3px_3px_14px_3px] px-4 pb-3.5 pt-4 shadow-[0_10px_24px_rgba(0,0,0,.45)] active:cursor-grabbing"
      style={{ left: x, top: y, width: NOTE_W, minHeight: 150, transform: `rotate(${rot}deg)`, background: color, color: INK }}
    >
      <div className="pointer-events-none absolute left-1/2 top-[-9px] h-5 w-[70px] -translate-x-1/2 bg-white/15" style={{ transform: `translateX(-50%) rotate(${-rot * 1.5}deg)` }} />
      {children}
    </div>
  );
}

/** Text in Handschrift, wächst mit */
function AutoText({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = el.scrollHeight + "px";
  }, [value]);
  return (
    <textarea
      ref={ref}
      value={value}
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
      placeholder="schreib was drauf …"
      rows={2}
      className="font-hand block w-full resize-none overflow-hidden bg-transparent text-[1.5rem] leading-[1.15] outline-none placeholder:text-black/30"
      style={{ color: INK }}
    />
  );
}

function Tick({ t, onDetach }: { t: Task; onDetach?: () => void }) {
  const done = !!t.done_at;
  return (
    <div className="group/t mt-1.5 flex items-start gap-2 text-[0.86rem] leading-snug">
      <button
        onClick={() => tasks.setDone(t.id, !done)}
        title={done ? "Wieder offen" : "Erledigt"}
        className="mt-[2px] grid h-[14px] w-[14px] flex-none place-items-center rounded-[4px] border-[1.6px] border-black/55"
        style={{ background: done ? "rgba(40,35,28,.55)" : undefined }}
      />
      <span className={cn("flex-1", done && "line-through opacity-45")}>
        {t.title}
        {t.due_time && !done && <span className="ml-1 text-[0.75rem] opacity-55">{t.due_time}</span>}
      </span>
      {onDetach && (
        <button onClick={onDetach} title="Vom Zettel lösen" className="opacity-0 transition-opacity hover:opacity-100 group-hover/t:opacity-50">
          <X size={12} />
        </button>
      )}
    </div>
  );
}

/** Offene Aufgabe suchen oder eine neue anlegen */
function TaskPicker({ exclude, suggestion, onPick, onClose }: { exclude: number[]; suggestion: string; onPick: (id: number) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const { data: open = [] } = useQuery(() => tasks.open(), []);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", h, true);
    window.addEventListener("keydown", k);
    return () => {
      window.removeEventListener("pointerdown", h, true);
      window.removeEventListener("keydown", k);
    };
  }, [onClose]);
  const needle = q.trim().toLowerCase();
  const list = open.filter((t) => !exclude.includes(t.id) && (!needle || `${t.title} ${t.topic_name ?? ""}`.toLowerCase().includes(needle))).slice(0, 7);
  const newTitle = q.trim() || suggestion.trim().split("\n")[0];
  const create = async () => {
    if (!newTitle) return;
    onPick(await tasks.create({ title: newTitle }));
  };
  return (
    <div
      ref={ref}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute left-2 top-full z-20 mt-1 w-[290px] rounded-xl border border-line bg-pop p-1.5 text-[0.86rem] text-ink shadow-[0_16px_40px_#0009]"
      style={{ transform: "rotate(0deg)" }}
    >
      <div className="flex items-center gap-2 rounded-lg bg-side px-2.5 py-1.5">
        <Search size={14} className="text-dim" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") list[0] ? onPick(list[0].id) : create();
          }}
          placeholder="Aufgabe suchen oder neu …"
          className="flex-1 bg-transparent outline-none placeholder:text-dim"
        />
      </div>
      <div className="mt-1 max-h-[240px] overflow-y-auto">
        {list.map((t) => (
          <button key={t.id} onClick={() => onPick(t.id)} className="block w-full truncate rounded-lg px-2.5 py-1.5 text-left hover:bg-hover">
            {t.title}
            {t.topic_name && <span className="ml-1.5 text-[0.78rem] text-dim">{t.topic_name}</span>}
          </button>
        ))}
        {newTitle && (
          <button onClick={create} className="flex w-full items-center gap-1.5 truncate rounded-lg px-2.5 py-1.5 text-left text-acc hover:bg-hover">
            <Plus size={13} /> Neue Aufgabe „{newTitle}“
          </button>
        )}
      </div>
    </div>
  );
}
