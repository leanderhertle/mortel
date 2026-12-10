import { ChevronDown, ChevronRight, ArrowUpRight, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui";
import { hasKey, organizeTopics, undoOrganize } from "@/lib/ai";
import { useSettings } from "@/lib/settings";
import { DueLabel, TaskRow } from "@/components/Rows";
import { dueTone } from "@/lib/dates";
import { useNav } from "@/lib/nav";
import { splitPath, taskTreeData, type Task, type Topic } from "@/lib/repo";
import { useLocal, useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

/* Aufgaben als Baum: Bereich → Themen-Kacheln → Aufgaben.
 * Ziel: ohne Nachdenken sehen, wo was offen ist und womit man anfängt. */

interface Tile {
  key: string;
  topic: Topic | null;
  name: string;
  area: string;
  sub: string | null;
  open: Task[];
  done: number;
  overdue: number;
  nextDue: string | null;
  last: string;
}

const byCode = (a: Task, b: Task) => {
  const da = a.due ?? "9999";
  const db = b.due ?? "9999";
  if (da !== db) return da < db ? -1 : 1;
  return a.title.localeCompare(b.title, "de", { numeric: true });
};

function rank(t: Tile) {
  if (t.overdue) return 0;
  const tone = dueTone(t.nextDue);
  if (tone === "today") return 1;
  if (tone === "soon") return 2;
  return 3;
}

export function TaskTree() {
  const nav = useNav();
  const { data } = useQuery(() => taskTreeData(), []);
  const [openTile, setOpenTile] = useLocal<string | null>("baum-offen", null);
  const [closedAreas, setClosedAreas] = useLocal<string[]>("baum-zu", []);
  const { s } = useSettings();
  const [busy, setBusy] = useState(false);

  async function organize() {
    if (!(await hasKey())) {
      toast.error("Dafür braucht Mortel deinen Gemini-Schlüssel", { description: "Einstellungen → KI" });
      return;
    }
    setBusy(true);
    try {
      const r = await organizeTopics(s);
      toast(r.changed ? `${r.changed} Themen in Ordner einsortiert` : "Alles war schon gut sortiert", {
        action: r.changed ? { label: "Rückgängig", onClick: () => undoOrganize(r.before) } : undefined,
        duration: 12000,
      });
    } catch (e) {
      toast.error("Gemini hat gerade nicht geantwortet", { description: String(e) });
    } finally {
      setBusy(false);
    }
  }

  const { areas, next } = useMemo(() => {
    if (!data) return { areas: [] as [string, Tile[]][], next: [] as Task[] };
    const tiles = new Map<string, Tile>();
    const topicById = new Map(data.topics.map((t) => [t.id, t]));
    for (const k of data.open) {
      const tp = k.topic_id ? topicById.get(k.topic_id) ?? null : null;
      const key = tp ? `t${tp.id}` : "lose";
      let tile = tiles.get(key);
      if (!tile) {
        tile = {
          key,
          topic: tp,
          name: tp?.name ?? "Ohne Thema",
          area: splitPath(tp?.area)[0],
          sub: splitPath(tp?.area)[1],
          open: [],
          done: tp ? data.done.get(tp.id) ?? 0 : 0,
          overdue: 0,
          nextDue: null,
          last: tp?.last_activity ?? "",
        };
        tiles.set(key, tile);
      }
      tile.open.push(k);
      if (dueTone(k.due) === "over") tile.overdue++;
      if (k.due && (!tile.nextDue || k.due < tile.nextDue)) tile.nextDue = k.due;
    }
    const all = [...tiles.values()];
    for (const t of all) t.open.sort(byCode);
    const groups = new Map<string, Tile[]>();
    for (const t of all) groups.set(t.area, [...(groups.get(t.area) ?? []), t]);
    for (const l of groups.values()) l.sort((a, b) => rank(a) - rank(b) || b.last.localeCompare(a.last));
    const areas = [...groups.entries()].sort((a, b) => {
      if (a[0] === "Ohne Bereich") return 1;
      if (b[0] === "Ohne Bereich") return -1;
      return b[1].reduce((s, t) => s + t.open.length, 0) - a[1].reduce((s, t) => s + t.open.length, 0);
    });

    // Als Nächstes: Fälliges zuerst, dann je ein erster Schritt aus den zuletzt bewegten Themen
    const dueNow = data.open.filter((k) => ["over", "today", "soon"].includes(dueTone(k.due))).sort(byCode);
    const fresh = [...all].filter((t) => t.topic).sort((a, b) => b.last.localeCompare(a.last));
    const next: Task[] = [...dueNow.slice(0, 3)];
    for (const t of fresh) {
      if (next.length >= 3) break;
      const first = t.open.find((k) => !next.includes(k));
      if (first) next.push(first);
    }
    return { areas, next };
  }, [data]);

  const tileGrid = (tiles: Tile[]) =>
    tiles.length ? (
      <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2.5">
        {tiles.map((t) => {
          const isOpen = openTile === t.key;
          const pct = t.done + t.open.length ? (t.done / (t.done + t.open.length)) * 100 : 0;
          return (
            <div key={t.key} className={cn("relative", isOpen && "col-span-full")}>
              <span className="absolute -left-5 top-5 w-4 border-t border-dashed border-line" />
              <div className={cn("rounded-xl bg-card transition-colors", isOpen ? "ring-1 ring-acc/40" : "hover:bg-[#33332f]")}>
                <button onClick={() => setOpenTile(isOpen ? null : t.key)} className="block w-full px-3.5 pb-3 pt-2.5 text-left">
                  <div className="flex items-start gap-2">
                    <span className="serif line-clamp-2 min-w-0 flex-1 text-[1.02rem] font-medium leading-snug">{t.name}</span>
                    {t.overdue > 0 ? (
                      <span className="shrink-0 rounded-full bg-acc/15 px-2 py-0.5 text-[0.74rem] text-acc">{t.overdue} überfällig</span>
                    ) : t.nextDue ? (
                      <span className="shrink-0 text-[0.8rem]">
                        <DueLabel due={t.nextDue} />
                      </span>
                    ) : null}
                  </div>
                  {!isOpen && <div className="mt-1 truncate text-[0.84rem] text-dim">→ {t.open[0].title}</div>}
                  <div className="mt-2.5 flex items-center gap-2">
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-line">
                      <div className="h-full rounded-full bg-acc/80" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="shrink-0 text-[0.78rem] text-dim">
                      {t.open.length} offen{t.done ? ` · ${t.done} erledigt` : ""}
                    </span>
                  </div>
                </button>
                {isOpen && (
                  <div className="relative mx-3.5 mb-3 border-l border-dashed border-line pl-3">
                    {t.topic?.description && (
                      <p className="selectable mb-2 line-clamp-6 whitespace-pre-wrap px-3 text-[0.86rem] leading-[1.45] text-dim">{t.topic.description}</p>
                    )}
                    {t.open.map((k) => (
                      <TaskRow key={k.id} t={k} showTopic={false} />
                    ))}
                    {t.topic && (
                      <button onClick={() => nav.select({ kind: "topic", id: t.topic!.id })} className="mt-1 flex items-center gap-1 px-3 text-[0.86rem] text-dim hover:text-ink">
                        Thema öffnen <ArrowUpRight size={13} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    ) : null;

  if (!data) return null;
  if (!data.open.length) return <div className="font-hand mt-10 text-center text-[1.5rem] text-dim">alles erledigt. wirklich alles.</div>;

  return (
    <div>
      {next.length > 0 && (
        <section className="mt-6">
          <h3 className="mb-2 flex items-baseline gap-2 text-[0.93rem] font-medium text-mute">
            Als Nächstes
            <span className="font-hand text-[1.15rem] font-normal text-acc">damit fängst du an</span>
            <span className="flex-1" />
            <Button size="sm" variant="ghost" onClick={organize} disabled={busy}>
              <Sparkles size={14} className="text-acc" /> {busy ? "Gemini sortiert …" : "Ordner mit KI aufräumen"}
            </Button>
          </h3>
          <div className="rounded-2xl border border-dashed border-line px-1 py-1">
            {next.map((t) => (
              <TaskRow key={t.id} t={t} />
            ))}
          </div>
        </section>
      )}

      {areas.map(([area, tiles]) => {
        const closed = closedAreas.includes(area);
        const total = tiles.reduce((s, t) => s + t.open.length, 0);
        return (
          <section key={area} className="mt-7">
            <button
              onClick={() => setClosedAreas(closed ? closedAreas.filter((a) => a !== area) : [...closedAreas, area])}
              className="flex items-center gap-2 text-[0.98rem] font-medium text-ink"
            >
              {closed ? <ChevronRight size={16} className="text-dim" /> : <ChevronDown size={16} className="text-dim" />}
              <span className="h-2.5 w-2.5 rounded-full bg-acc" />
              {area}
              <span className="text-[0.86rem] font-normal text-dim">
                {tiles.length} {tiles.length === 1 ? "Thema" : "Themen"} · {total} offen
              </span>
            </button>
            {!closed && (
              <div className="relative ml-[7px] mt-2 border-l border-dashed border-line pl-5">
                {tileGrid(tiles.filter((t) => !t.sub))}
                {[...new Set(tiles.filter((t) => t.sub).map((t) => t.sub!))].map((sub) => {
                  const list = tiles.filter((t) => t.sub === sub);
                  return (
                    <div key={sub} className="relative mt-3">
                      <span className="absolute -left-5 top-[11px] w-4 border-t border-dashed border-line" />
                      <div className="mb-1.5 flex items-baseline gap-2 text-[0.92rem] font-medium text-mute">
                        {sub}
                        <span className="text-[0.82rem] font-normal text-dim">{list.reduce((n, t) => n + t.open.length, 0)} offen</span>
                      </div>
                      <div className="ml-[3px] border-l border-dashed border-line pl-5">{tileGrid(list)}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
