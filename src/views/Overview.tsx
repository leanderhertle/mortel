import { formatDistanceToNow } from "date-fns";
import { de } from "date-fns/locale";
import { Combine, Hourglass, Layers, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui";
import { assessLage, hasKey, type Lage } from "@/lib/ai";
import { dayKey } from "@/lib/dates";
import { useNav } from "@/lib/nav";
import { PHASES, phaseOf, splitPath, taskTreeData, topics, type Phase, type Topic } from "@/lib/repo";
import { useSettings } from "@/lib/settings";
import { useLocal, useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

/* Überblick auf einen Blick: Wo bin ich überall dran, in welcher Phase,
 * was passt zusammen, was geht nebenher. Wenig Text, kleine Kacheln. */

const PHASE_TONE: Record<Phase, string> = {
  idee: "bg-[#a98bd6]",
  richtung: "bg-[#e0a458]",
  umsetzung: "bg-acc",
  wartet: "bg-[#7c9fd9]",
};

export function Overview() {
  const nav = useNav();
  const { s, set } = useSettings();
  const { data } = useQuery(() => taskTreeData(), []);
  const [area, setArea] = useLocal<string>("lage-bereich", "");
  const [busy, setBusy] = useState(false);
  const [dragId, setDragId] = useState<number | null>(null);
  const [over, setOver] = useState<Phase | null>(null);

  const lage = useMemo<Lage | null>(() => {
    try {
      return s.lage ? (JSON.parse(s.lage) as Lage) : null;
    } catch {
      return null;
    }
  }, [s.lage]);

  const all = (data?.topics ?? []).filter((t) => t.status !== "erledigt");
  const areas = [...new Set(all.map((t) => splitPath(t.area)[0] || "Ohne Ordner"))].sort((a, b) => a.localeCompare(b, "de"));
  const shown = all.filter((t) => !area || (splitPath(t.area)[0] || "Ohne Ordner") === area);
  const name = (id: number) => all.find((t) => t.id === id)?.name ?? "?";
  const openOf = (t: Topic) => (data?.open ?? []).filter((k) => k.topic_id === t.id);
  const today = dayKey();

  async function assess() {
    if (!(await hasKey())) {
      toast.error("Dafür braucht Mortel deinen Gemini-Schlüssel", { description: "Einstellungen → KI" });
      return;
    }
    setBusy(true);
    try {
      const l = await assessLage(s);
      await set("lage", JSON.stringify(l));
      toast("Lage eingeschätzt", { description: "Phasen sind gesetzt. Zieh ein Thema in eine andere Spalte, wenn es nicht passt." });
    } catch (e) {
      toast.error("Hat nicht geklappt", { description: String(e) });
    } finally {
      setBusy(false);
    }
  }

  const visibleIds = new Set(shown.map((t) => t.id));
  const combos = (lage?.combos ?? []).filter((c) => c.topic_ids.some((id) => visibleIds.has(id)));
  const parallel = (lage?.parallel ?? []).filter((p) => !p.topic_ids.length || p.topic_ids.some((id) => visibleIds.has(id)));

  const Chip = ({ id }: { id: number }) => (
    <button onClick={() => nav.select({ kind: "topic", id })} className="max-w-[220px] truncate rounded-full bg-hover px-2.5 py-0.5 text-[0.82rem] text-mute hover:text-ink">
      {name(id)}
    </button>
  );

  return (
    <div className="mt-6">
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        {["", ...areas].map((a) => (
          <button
            key={a || "alle"}
            onClick={() => setArea(a)}
            className={cn("rounded-full px-3 py-1 text-[0.88rem]", area === a ? "bg-press text-ink" : "text-mute hover:bg-hover hover:text-ink")}
          >
            {a || "Alles"}
          </button>
        ))}
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={assess} disabled={busy}>
          <Sparkles size={14} className="text-acc" /> {busy ? "Gemini schaut drüber …" : "Lage einschätzen"}
        </Button>
      </div>

      {lage && (
        <div className="mb-5 rounded-xl bg-card px-4 py-3">
          <div className="flex items-baseline gap-2">
            <span className="font-hand text-[1.3rem] leading-none text-acc">kurz gesagt</span>
            <span className="text-[0.78rem] text-dim">vor {formatDistanceToNow(new Date(lage.at), { locale: de })}</span>
          </div>
          <p className="mt-1 leading-[1.5]">{lage.focus}</p>
          {(combos.length > 0 || parallel.length > 0) && (
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              {combos.length > 0 && (
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5 text-[0.86rem] font-medium text-mute">
                    <Combine size={14} className="text-acc" /> Passt zusammen
                  </div>
                  {combos.map((c, i) => (
                    <div key={i} className="mb-2.5">
                      <div className="text-[0.92rem]">{c.title}</div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {c.topic_ids.map((id) => (
                          <Chip key={id} id={id} />
                        ))}
                      </div>
                      <div className="mt-0.5 text-[0.8rem] text-dim">{c.why}</div>
                    </div>
                  ))}
                </div>
              )}
              {parallel.length > 0 && (
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5 text-[0.86rem] font-medium text-mute">
                    <Layers size={14} className="text-acc" /> Geht nebenher
                  </div>
                  {parallel.map((p, i) => (
                    <p key={i} className="mb-2 text-[0.92rem] leading-snug">
                      {p.text}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-4 gap-3">
        {PHASES.map((ph) => {
          const list = shown.filter((t) => phaseOf(t) === ph.id).sort((a, b) => (b.last_activity > a.last_activity ? 1 : -1));
          return (
            <div
              key={ph.id}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(ph.id);
              }}
              onDragLeave={() => setOver((o) => (o === ph.id ? null : o))}
              onDrop={async () => {
                setOver(null);
                if (dragId != null) await topics.setPhase(dragId, ph.id, ph.id === "wartet" ? undefined : null);
                setDragId(null);
              }}
              className={cn("min-h-[180px] rounded-xl p-2 transition-colors", over === ph.id ? "bg-hover" : "bg-card/40")}
            >
              <div className="mb-2 px-1.5 pt-1">
                <div className="flex items-center gap-2">
                  <span className={cn("h-2 w-2 rounded-full", PHASE_TONE[ph.id])} />
                  <span className="font-medium">{ph.label}</span>
                  <span className="ml-auto tabular-nums text-[0.84rem] text-dim">{list.length || ""}</span>
                </div>
                <div className="mt-0.5 text-[0.76rem] leading-tight text-dim">{ph.hint}</div>
              </div>
              <div className="flex flex-col gap-1.5">
                {list.map((t) => {
                  const ks = openOf(t);
                  const overdue = ks.some((k) => k.due && k.due < today);
                  const sub = splitPath(t.area)[1];
                  return (
                    <div
                      key={t.id}
                      draggable
                      onDragStart={() => setDragId(t.id)}
                      onDragEnd={() => setDragId(null)}
                      onClick={() => nav.select({ kind: "topic", id: t.id })}
                      className={cn(
                        "cursor-grab rounded-lg bg-card px-2.5 py-2 hover:bg-[#33332f]",
                        nav.sel?.kind === "topic" && nav.sel.id === t.id && "ring-1 ring-acc/50",
                        dragId === t.id && "opacity-40",
                      )}
                    >
                      <div className="flex items-start gap-1.5">
                        <span className="line-clamp-2 flex-1 text-[0.9rem] leading-snug">{t.name}</span>
                        {overdue && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-acc" title="etwas ist überfällig" />}
                      </div>
                      {ph.id === "wartet" && t.blocker && (
                        <div className="mt-0.5 flex items-center gap-1 text-[0.78rem] italic text-[#9db6e3]">
                          <Hourglass size={11} /> {t.blocker}
                        </div>
                      )}
                      <div className="mt-0.5 truncate text-[0.76rem] text-dim">
                        {[!area ? splitPath(t.area)[0] : null, sub, ks.length ? `${ks.length} offen` : "keine Aufgabe"].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      {!lage && (
        <p className="mt-3 px-1 text-[0.84rem] text-dim">
          Die Spalten sind erst grob aus dem Status geraten. „Lage einschätzen“ lässt Gemini jedes Thema einordnen und sagt dir, was zusammenpasst und was nebenher geht.
        </p>
      )}
    </div>
  );
}
