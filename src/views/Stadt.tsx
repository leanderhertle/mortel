import NumberFlow from "@number-flow/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Lock, Move, RotateCw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { LiveCity, type BuilderControls } from "@/components/LiveCity";
import { CATALOG, defOf, GROUPS, STAGES, staged, upgradeCost, type PieceDef, type PieceGroup } from "@/components/cityCatalog";
import { city, cityData, topics as topicsRepo, type CityPiece } from "@/lib/repo";
import { useSettings } from "@/lib/settings";
import { useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Kleines Steine-Symbol */
export function Brick({ size = 10 }: { size?: number }) {
  const h = size * 0.6;
  return (
    <span className="inline-grid shrink-0 gap-[2px]" style={{ gridTemplateColumns: `repeat(2, ${size}px)` }} aria-hidden>
      <i className="rounded-[2px] bg-acc" style={{ width: size, height: h }} />
      <i className="rounded-[2px] bg-acc opacity-80" style={{ width: size, height: h }} />
      <i className="col-span-2 rounded-[2px] bg-acc opacity-90" style={{ width: size * 1.5, height: h, marginLeft: size * 0.25 }} />
    </span>
  );
}

const MIN = 2;
const MAX = 120;

type Tool = NonNullable<BuilderControls["tool"]>;

export function Stadt() {
  const { s } = useSettings();
  const per = Number(s.werk_hours_per_stone) || 2.5;
  useEffect(() => {
    city.ensureStarted().catch((e) => console.error(e));
  }, []);
  const { data: cd } = useQuery(() => cityData(per), [per]);
  const { data: pieces } = useQuery(() => city.pieces(), []);
  const { data: wallet } = useQuery(() => city.wallet(per), [per]);
  const { data: allTopics = [] } = useQuery(() => topicsRepo.list({}), []);
  const [group, setGroup] = useState<PieceGroup>("haeuser");
  const [tool, setTool] = useState<Tool | null>(null);
  const [sel, setSel] = useState<{ id: number; x: number; y: number } | null>(null);
  const [open, setOpen] = useState(true);

  // Sofort-Buchhaltung, damit schnelles Malen nicht doppelt baut oder überzieht
  const taken = useRef(new Set<number>());
  const pending = useRef(0);
  useEffect(() => {
    taken.current = new Set((pieces ?? []).map((p) => p.i * 4096 + p.j));
  }, [pieces]);
  useEffect(() => {
    pending.current = 0;
  }, [wallet]);
  const balance = (wallet?.balance ?? 0) - pending.current;
  const earned = wallet?.earned ?? 0;

  const toolRef = useRef(tool);
  toolRef.current = tool;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if (e.key === "Escape") {
        setTool(null);
        setSel(null);
      }
      if ((e.key === "r" || e.key === "R") && toolRef.current) setTool({ ...toolRef.current, flip: !toolRef.current.flip });
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const selPiece = sel ? pieces?.find((p) => p.id === sel.id) ?? null : null;

  const builder: BuilderControls = {
    tool,
    selectedId: sel?.id ?? null,
    canPlace: (i, j) => {
      if (!tool || i < MIN || j < MIN || i > MAX || j > MAX) return false;
      const key = i * 4096 + j;
      if (tool.moveId) {
        const me = pieces?.find((p) => p.id === tool.moveId);
        return !taken.current.has(key) || (!!me && me.i === i && me.j === j);
      }
      return !taken.current.has(key) && (wallet?.balance ?? 0) - pending.current >= tool.def.cost;
    },
    onTile: (i, j) => {
      if (!tool) return;
      if (tool.moveId) {
        const id = tool.moveId;
        setTool(null);
        city.move(id, i, j).catch(() => toast.error("Da steht schon etwas."));
        return;
      }
      const d = tool.def;
      taken.current.add(i * 4096 + j);
      pending.current += d.cost;
      city.place(d.kind, i, j, d.cost, staged(d) ? 0 : 4, tool.flip ? 1 : 0).catch(() => {
        taken.current.delete(i * 4096 + j);
        pending.current -= d.cost;
      });
      if ((wallet?.balance ?? 0) - pending.current < d.cost) setTool(null);
    },
    onPiece: (id, x, y) => setSel(id ? { id, x, y } : null),
    onCancel: () => {
      setTool(null);
      setSel(null);
    },
  };

  const items = CATALOG.filter((d) => d.group === group);
  const wrapRef = useRef<HTMLDivElement>(null);

  return (
    <div className="flex h-full flex-col px-8 pb-6 pt-7">
      <div className="mb-4 flex items-end gap-6">
        <div className="min-w-0 flex-1">
          <h1 className="serif text-[2.15rem] font-medium leading-[1.15]">Stadt</h1>
          <div className="mt-1.5 text-mute">Deine Stadt, von dir gebaut. Jede erledigte Aufgabe bringt Steine, mehr Aufwand bringt mehr.</div>
        </div>
        <div className="flex shrink-0 items-center gap-3.5 rounded-2xl border border-line bg-card px-4 py-2.5">
          <Brick size={11} />
          <div>
            <div className="serif text-[1.65rem] leading-none">
              <NumberFlow value={Math.max(0, balance)} locales="de-DE" /> <span className="text-[0.95rem] text-mute">Steine</span>
            </div>
            <div className="mt-1 text-[0.78rem] text-dim">
              {wallet?.today ? `+${wallet.today} heute · ` : ""}
              {earned.toLocaleString("de-DE")} insgesamt verdient
            </div>
          </div>
        </div>
      </div>

      <div ref={wrapRef} className="relative min-h-0 flex-1 overflow-hidden rounded-2xl">
        {cd && pieces && <LiveCity data={cd} perStone={per} plan={pieces} fill builder={builder} insetBottom={open ? 170 : 50} />}

        {selPiece && sel && (
          <PieceCard
            piece={selPiece}
            x={sel.x}
            y={sel.y}
            w={wrapRef.current?.clientWidth ?? 800}
            balance={balance}
            topics={allTopics.map((t) => ({ id: t.id, name: t.name }))}
            onClose={() => setSel(null)}
            onMove={(d) => {
              setSel(null);
              setTool({ def: d, stage: selPiece.stage, flip: !!selPiece.flip, moveId: selPiece.id });
            }}
          />
        )}

        <div className="absolute inset-x-4 bottom-4 z-10 rounded-2xl border border-line bg-[#201f1d]/95 px-3.5 pb-3 pt-2.5 shadow-2xl backdrop-blur">
          <div className={cn("flex items-center gap-1 text-[0.84rem]", open && "mb-2.5")}>
            {GROUPS.map((g) => (
              <button
                key={g.id}
                onClick={() => {
                  setGroup(g.id);
                  setOpen(true);
                }}
                className={cn("rounded-lg px-3 py-1", open && group === g.id ? "bg-white/10 text-ink" : "text-mute hover:text-ink")}
              >
                {g.label}
              </button>
            ))}
            <span className="flex-1" />
            <span className="mr-2 text-[0.78rem] text-dim">
              {tool?.moveId
                ? "Klick auf ein freies Feld setzt es um · Esc bricht ab"
                : tool && (tool.def.draw.as === "road" || tool.def.group === "natur")
                  ? "Ziehen zum Malen · R dreht · Esc oder Rechtsklick beendet"
                  : tool
                    ? "Klick zum Bauen · R dreht · Esc oder Rechtsklick beendet"
                    : "Teil wählen, dann aufs Feld klicken · Gebäude anklicken zum Ausbauen"}
            </span>
            <button onClick={() => setOpen(!open)} className="rounded-lg px-2 py-1 text-dim hover:text-ink">
              {open ? "Einklappen" : "Baukasten"}
            </button>
          </div>
          {open && (
            <div className="flex gap-2.5 overflow-x-auto pb-1">
              {items.map((d) => (
                <ItemCard
                  key={d.kind}
                  d={d}
                  earned={earned}
                  balance={balance}
                  active={!tool?.moveId && tool?.def.kind === d.kind}
                  onPick={() => {
                    setSel(null);
                    setTool(tool?.def.kind === d.kind && !tool.moveId ? null : { def: d, stage: staged(d) ? 0 : 4, flip: false });
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ItemCard({ d, earned, balance, active, onPick }: { d: PieceDef; earned: number; balance: number; active: boolean; onPick: () => void }) {
  const locked = (d.unlock ?? 0) > earned;
  const poor = !locked && d.cost > balance;
  return (
    <button
      disabled={locked || poor}
      onClick={onPick}
      title={locked ? `Wird frei, wenn du insgesamt ${d.unlock} Steine verdient hast` : poor ? `Dir fehlen noch ${d.cost - balance} Steine` : d.name}
      className={cn(
        "relative w-[108px] shrink-0 rounded-xl border px-1.5 pb-1.5 pt-2 text-center",
        active ? "border-acc bg-acc/15" : "border-white/5 bg-white/[0.04] hover:bg-white/[0.07]",
        (locked || poor) && "cursor-not-allowed hover:bg-white/[0.04]",
      )}
    >
      <div className="flex h-[64px] items-end justify-center">
        <img
          src={`/city/${d.thumb}.webp`}
          alt=""
          draggable={false}
          className={cn("max-h-[64px] max-w-[92px] object-contain", locked && "brightness-[.45] grayscale", poor && "opacity-50")}
        />
      </div>
      <div className={cn("mt-1 truncate text-[0.76rem]", (locked || poor) && "text-dim")}>{d.name}</div>
      <div className={cn("mt-0.5 flex items-center justify-center gap-1.5 text-[0.76rem]", locked ? "text-dim" : poor ? "text-dim" : "text-acc")}>
        {locked ? (
          <>
            <Lock size={11} /> ab {d.unlock}
          </>
        ) : (
          <>
            <Brick size={6} /> {d.cost}
          </>
        )}
      </div>
    </button>
  );
}

function PieceCard({
  piece,
  x,
  y,
  w,
  balance,
  topics,
  onClose,
  onMove,
}: {
  piece: CityPiece;
  x: number;
  y: number;
  w: number;
  balance: number;
  topics: { id: number; name: string }[];
  onClose: () => void;
  onMove: (d: PieceDef) => void;
}) {
  const d = defOf(piece.kind);
  const sorted = useMemo(() => [...topics].sort((a, b) => a.name.localeCompare(b.name, "de")), [topics]);
  if (!d) return null;
  const isRoad = d.draw.as === "road";
  const stg = staged(d);
  const next = stg && piece.stage < 4 ? upgradeCost(d, piece.stage) : 0;
  const thumb = d.draw.as === "building" ? (d.role === "polizei" && piece.stage >= 4 ? "polizei_hd" : `${d.draw.line}_${piece.stage}`) : d.thumb;
  const back = Math.floor(piece.spent / 2);
  const left = Math.max(12, Math.min(x + 16, w - 350));
  const top = Math.max(12, y - 150);
  return (
    <div className="absolute z-20 w-[330px] rounded-2xl border border-line bg-[#201f1d]/95 px-4 py-3.5 shadow-2xl backdrop-blur" style={{ left, top }}>
      <button onClick={onClose} className="absolute right-2.5 top-2.5 rounded-md p-1 text-dim hover:text-ink" aria-label="Schließen">
        <X size={15} />
      </button>
      <div className="flex items-center gap-3">
        <img src={`/city/${thumb}.webp`} alt="" className="h-[58px] w-[70px] object-contain" />
        <div className="min-w-0">
          <div className="serif truncate text-[1.15rem]">{d.name}</div>
          {stg && <div className="text-[0.8rem] text-dim">{piece.stage >= 4 ? "Fertig gebaut" : `Stufe ${piece.stage + 1} von 5 · ${STAGES[piece.stage]}`}</div>}
        </div>
      </div>
      {stg && (
        <div className="mb-2.5 mt-3 flex gap-1">
          {[0, 1, 2, 3, 4].map((k) => (
            <span key={k} className={cn("h-1.5 flex-1 rounded-full", k <= piece.stage ? "bg-acc" : "bg-white/10")} />
          ))}
        </div>
      )}
      {!isRoad && (
        <>
          <div className="mb-1 mt-2 text-[0.78rem] text-dim">Gewidmet</div>
          <select
            value={piece.topic_id ?? ""}
            onChange={(e) => city.dedicate(piece.id, e.target.value ? Number(e.target.value) : null)}
            className="mb-3 w-full rounded-lg border border-line bg-white/5 px-2 py-1.5 text-[0.86rem] text-ink outline-none"
          >
            <option value="">Keinem Thema</option>
            {sorted.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </>
      )}
      <div className="mt-1 flex gap-1.5 text-[0.8rem]">
        {next > 0 && (
          <button
            disabled={next > balance}
            title={next > balance ? `Dir fehlen noch ${next - balance} Steine` : undefined}
            onClick={() => city.upgrade(piece.id, next).then(() => piece.stage + 1 >= 4 && toast.success(`${d.name} ist fertig gebaut.`))}
            className="flex flex-[1.5] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-acc px-2 py-1.5 font-medium text-[#1f1e1d] disabled:opacity-40"
          >
            Ausbauen · {next}
          </button>
        )}
        {!isRoad && (
          <button onClick={() => city.flip(piece.id)} title="Drehen" className="grid place-items-center rounded-lg bg-white/[0.07] px-2.5 py-1.5 text-mute hover:text-ink">
            <RotateCw size={14} />
          </button>
        )}
        <button onClick={() => onMove(d)} title="Verschieben (kostenlos)" className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-white/[0.07] px-2 py-1.5 text-mute hover:text-ink">
          <Move size={13} /> Verschieben
        </button>
        <button
          onClick={() => {
            onClose();
            city.demolish(piece.id).then((b) => toast(`${d.name} abgerissen${b ? `, ${b} Steine zurück` : ""}.`));
          }}
          title="Abreißen: die Hälfte der Steine kommt zurück"
          className="flex items-center justify-center gap-1 rounded-lg bg-white/[0.07] px-2 py-1.5 text-mute hover:text-ink"
        >
          <Trash2 size={13} />
          {back ? `+${back}` : ""}
        </button>
      </div>
    </div>
  );
}
