import { ArrowLeft, ChevronRight } from "lucide-react";
import { startOfWeek } from "date-fns";
import { useEffect, useMemo } from "react";
import { Checkbox } from "@/components/ui";
import { toggleTask } from "@/components/Rows";
import { dayKey, fmtAgo, fmtDue, dueTone } from "@/lib/dates";
import { useNav } from "@/lib/nav";
import { doneByTopic, nodePath, type Task, type Topic, type TreeNode } from "@/lib/repo";
import { useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

/* Strang-Ansicht: ein Ast der Workbench als ruhige Übersicht.
 * Oben Pfad, Name und Zahlen, darunter je Unterast die Themen als Karten mit ihren offenen Punkten. */

const MAX_TASKS = 4;

export function StrandView({
  nodeId,
  all,
  topics,
  open,
  onOpen,
  onClose,
}: {
  nodeId: number;
  all: TreeNode[];
  topics: Topic[];
  open: Task[];
  onOpen: (id: number) => void;
  onClose: () => void;
}) {
  const nav = useNav();
  const node = all.find((n) => n.id === nodeId);
  const weekStart = useMemo(() => startOfWeek(new Date(), { weekStartsOn: 1 }).toISOString(), []);
  const { data: done = [] } = useQuery(() => doneByTopic(weekStart), [weekStart]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || nav.sel || document.querySelector("[role=dialog],[role=menu]")) return;
      onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [nav.sel, onClose]);

  const v = useMemo(() => {
    const kids = (id: number) => all.filter((n) => n.parent_id === id).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
    const under = (id: number): number[] => [id, ...kids(id).flatMap((k) => under(k.id))];
    const openOf = new Map<number, Task[]>();
    open.forEach((t) => t.topic_id && openOf.set(t.topic_id, [...(openOf.get(t.topic_id) ?? []), t]));
    const doneOf = new Map(done.map((d) => [d.topic_id, d]));
    const today = dayKey();
    const card = (t: Topic) => {
      const ks = (openOf.get(t.id) ?? []).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.id - b.id);
      const d = doneOf.get(t.id);
      return { t, ks, done: d?.total ?? 0, week: d?.week ?? 0, overdue: ks.filter((k) => k.due && k.due < today).length };
    };
    const sortCards = (cs: ReturnType<typeof card>[]) => cs.sort((a, b) => b.overdue - a.overdue || b.ks.length - a.ks.length || a.t.name.localeCompare(b.t.name));
    const section = (n: TreeNode | null, ids: number[]) => {
      const cs = sortCards(topics.filter((t) => t.node_id && ids.includes(t.node_id)).map(card));
      return {
        node: n,
        cards: cs,
        open: cs.reduce((a, c) => a + c.ks.length, 0),
        done: cs.reduce((a, c) => a + c.done, 0),
        sub: n ? kids(n.id).map((k) => k.name) : [],
      };
    };
    const direct = section(null, [nodeId]);
    const secs = kids(nodeId).map((k) => section(k, under(k.id)));
    const allCards = [...direct.cards, ...secs.flatMap((s) => s.cards)];
    return {
      direct,
      secs,
      topics: allCards.length,
      open: allCards.reduce((a, c) => a + c.ks.length, 0),
      overdue: allCards.reduce((a, c) => a + c.overdue, 0),
      done: allCards.reduce((a, c) => a + c.done, 0),
      week: allCards.reduce((a, c) => a + c.week, 0),
    };
  }, [all, topics, open, done, nodeId]);

  if (!node) return null;
  const path = nodePath(nodeId, all);
  const pathIds: number[] = [];
  for (let n: TreeNode | undefined = node; n; n = all.find((x) => x.id === n!.parent_id)) pathIds.unshift(n.id);
  const pct = v.done + v.open ? Math.round((v.done / (v.done + v.open)) * 100) : 0;

  return (
    <div className="absolute inset-0 z-20 overflow-y-auto rounded-2xl bg-[#232321] px-8 pb-10 pt-5" onPointerDown={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-2 text-[0.88rem] text-dim">
        <button onClick={onClose} className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-mute hover:bg-hover hover:text-ink">
          <ArrowLeft size={14} /> Workbench
        </button>
        <span className="text-line">|</span>
        {path.map((p, i) => (
          <span key={i} className="flex items-center gap-2">
            {i > 0 && <ChevronRight size={13} />}
            <button onClick={() => onOpen(pathIds[i])} className={cn("hover:text-ink", i === path.length - 1 && "text-mute")}>
              {p}
            </button>
          </span>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <div>
          <h2 className="serif text-[2.3rem] font-medium leading-tight">{node.name}</h2>
          <div className="mt-1 text-mute">
            {v.topics} Themen · <span className="text-ink">{v.open} offen</span>
            {v.overdue > 0 && <span className="text-acc"> · {v.overdue} überfällig</span>}
            {v.week > 0 && <span> · {v.week} diese Woche erledigt</span>}
          </div>
        </div>
        <div className="w-[260px]">
          <div className="mb-1.5 flex justify-between text-[0.84rem] text-dim">
            <span>geschafft</span>
            <span className="tabular-nums">
              {v.done} von {v.done + v.open}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-acc" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>

      {v.secs.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-1.5">
          {v.secs.map((s) => (
            <a
              key={s.node!.id}
              href={`#ast-${s.node!.id}`}
              onClick={(e) => {
                e.preventDefault();
                document.getElementById(`ast-${s.node!.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
              className="rounded-full bg-hover px-3 py-1 text-[0.88rem] text-mute hover:bg-press hover:text-ink"
            >
              {s.node!.name} <span className="text-dim">{s.open}</span>
            </a>
          ))}
        </div>
      )}

      {[...(v.direct.cards.length ? [v.direct] : []), ...v.secs].map((s) => (
        <section key={s.node?.id ?? "direkt"} id={s.node ? `ast-${s.node.id}` : undefined} className="mt-8 scroll-mt-4">
          <div className="mb-3 flex items-baseline gap-3 border-b border-line pb-2">
            {s.node ? (
              <button onDoubleClick={() => onOpen(s.node!.id)} onClick={() => onOpen(s.node!.id)} className="serif text-[1.35rem] font-medium hover:text-acc" title="Diesen Ast öffnen">
                {s.node.name}
              </button>
            ) : (
              <span className="serif text-[1.35rem] font-medium text-mute">Direkt unter {node.name}</span>
            )}
            <span className="text-[0.88rem] text-dim">
              {s.cards.length} Themen · {s.open} offen
            </span>
            {s.sub.length > 0 && <span className="truncate text-[0.84rem] text-dim">· darin {s.sub.join(", ")}</span>}
          </div>
          {s.cards.length ? (
            <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(290px, 1fr))" }}>
              {s.cards.map((c) => (
                <TopicCard key={c.t.id} c={c} />
              ))}
            </div>
          ) : (
            <div className="text-[0.9rem] text-dim">Noch keine Themen.</div>
          )}
        </section>
      ))}
      {!v.topics && <div className="mt-10 text-center text-mute">In diesem Ast hängen noch keine Themen.</div>}
    </div>
  );
}

function TopicCard({ c }: { c: { t: Topic; ks: Task[]; done: number; week: number; overdue: number } }) {
  const nav = useNav();
  const total = c.done + c.ks.length;
  const active = nav.sel?.kind === "topic" && nav.sel.id === c.t.id;
  return (
    <div className={cn("flex flex-col rounded-xl border border-[#353432] bg-[#2a2a28] px-4 py-3 transition-colors hover:border-[#4a4844]", active && "border-acc/70")}>
      <button onClick={() => nav.select({ kind: "topic", id: c.t.id })} className="text-left">
        <div className="serif text-[1.08rem] font-medium leading-snug">{c.t.name}</div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[0.8rem] text-dim">
          {c.ks.length ? <span className="text-mute">{c.ks.length} offen</span> : <span>alles erledigt</span>}
          {c.overdue > 0 && <span className="text-acc">· {c.overdue} überfällig</span>}
          <span>· {fmtAgo(c.t.last_activity)}</span>
        </div>
      </button>
      {total > 0 && (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-[#8a8780]" style={{ width: `${(c.done / total) * 100}%` }} />
        </div>
      )}
      {c.ks.length > 0 && (
        <div className="mt-2.5 flex flex-col gap-1">
          {c.ks.slice(0, MAX_TASKS).map((k) => (
            <div key={k.id} className="group flex min-w-0 items-center gap-2 text-[0.88rem]">
              <Checkbox checked={false} onChange={() => toggleTask(k, true)} label="Erledigt" />
              <button onClick={() => nav.select({ kind: "task", id: k.id })} className="min-w-0 flex-1 truncate text-left text-mute hover:text-ink" title={k.title}>
                {k.title}
              </button>
              {k.due && <span className={cn("shrink-0 text-[0.78rem]", dueTone(k.due) === "over" ? "text-acc" : "text-dim")}>{fmtDue(k.due)}</span>}
            </div>
          ))}
          {c.ks.length > MAX_TASKS && (
            <button onClick={() => nav.select({ kind: "topic", id: c.t.id })} className="mt-0.5 self-start pl-[25px] text-[0.82rem] text-dim hover:text-ink">
              + {c.ks.length - MAX_TASKS} weitere
            </button>
          )}
        </div>
      )}
    </div>
  );
}
