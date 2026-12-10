/**
 * Der Werkbericht als kleine Stadt: Jedes Thema ist ein Gebäude, jede erledigte Sache ein Fenster.
 * Je mehr Arbeit, desto höher. Große Erfolge leuchten in der Akzentfarbe, mit Fahne auf dem Dach.
 * Die Stadt wächst von links nach rechts in der Reihenfolge, in der die Themen entstanden sind.
 */
import { useMemo } from "react";
import type { Stone } from "@/lib/repo";
import { cn } from "@/lib/utils";

export interface Building {
  key: string;
  topicId: number | null;
  name: string;
  area: string | null;
  stones: Stone[];
  hours: number;
  first: string;
}

export function buildCity(stones: Stone[], perStone: number): Building[] {
  const m = new Map<string, Building>();
  for (const s of stones) {
    const key = s.topic_id ? "t" + s.topic_id : s.kind === "help" ? "help" : "misc";
    if (!m.has(key))
      m.set(key, {
        key,
        topicId: s.topic_id,
        name: (s.topic_name ?? (key === "help" ? "Leuten geholfen" : "Dies und das")).replace(/^Setup: /, ""),
        area: s.area,
        stones: [],
        hours: 0,
        first: s.at,
      });
    const b = m.get(key)!;
    b.stones.push(s);
    b.hours += s.effort ?? perStone;
    if (s.at < b.first) b.first = s.at;
  }
  return [...m.values()].sort((a, b) => a.first.localeCompare(b.first));
}

/** fester Zufall pro Gebäude, damit die Stadt bei jedem Öffnen gleich aussieht */
const rnd = (seed: number) => {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);

type Roof = "flach" | "spitz" | "stufe" | "antenne" | "kuppel" | "saege";
const ROOFS: Roof[] = ["flach", "spitz", "stufe", "antenne", "kuppel", "saege"];

export function City({
  buildings,
  focus,
  onHover,
  onPick,
  small,
}: {
  buildings: Building[];
  focus?: string | null;
  onHover?: (b: Building | null, s?: Stone | null) => void;
  onPick?: (b: Building) => void;
  small?: boolean;
}) {
  const layout = useMemo(() => {
    const gap = 10;
    let x = 30;
    const out = buildings.map((b) => {
      const h0 = hash(b.key);
      const n = b.stones.length;
      const cols = n > 40 ? 5 : n > 14 ? 4 : n > 4 ? 3 : 2;
      const winW = 7;
      const winH = 9;
      const padX = 7;
      const w = padX * 2 + cols * winW + (cols - 1) * 5;
      // Etwas mehr Fensterplätze als erledigte Sachen: die hellen Fenster verteilen sich über die Fassade
      const slots = Math.max(cols * 2, Math.ceil(n * (1.25 + rnd(h0 + 5) * 0.3)));
      const rowsNeeded = Math.ceil(slots / cols);
      const h = rowsNeeded * (winH + 6) + 18;
      // welche Plätze leuchten: fest gemischt, aber das unterste Stockwerk zuerst
      const order = Array.from({ length: rowsNeeded * cols }, (_, i) => i).sort((a, c) => rnd(h0 + a * 3.1) - rnd(h0 + c * 3.1));
      const litSlots = order.slice(0, n).sort((a, c) => a - c);
      const roof = ROOFS[Math.abs(h0) % ROOFS.length];
      const tint = rnd(h0 + 2);
      const shade = tint < 0.45 ? -1 : 18 + tint * 30;
      const bx = x;
      x += w + gap + (rnd(h0 + 1) > 0.75 ? 14 : 0);
      return { b, x: bx, w, h, cols, winW, winH, padX, roof, shade, seed: h0, rowsNeeded, litSlots };
    });
    return { items: out, width: Math.max(x + 20, 360) };
  }, [buildings]);

  const ground = 330;
  const top = Math.min(ground - 150, ...layout.items.map((i) => ground - i.h - 55));
  const W = layout.width;

  return (
    <svg
      viewBox={`0 ${top} ${W} ${ground + 22 - top}`}
      preserveAspectRatio="xMidYMax meet"
      className={cn("w-full", small ? "max-h-[200px]" : "max-h-[440px]")}
      role="img"
      aria-label="Stadt aus deiner Arbeit"
    >
      {/* Himmel: ein paar Sterne und ein Mond */}
      <g className="playful" fill="#5a5852">
        {Array.from({ length: 18 }, (_, i) => (
          <circle key={i} cx={rnd(i * 7) * W} cy={top + 10 + rnd(i * 13) * 90} r={rnd(i) > 0.7 ? 1.6 : 1} />
        ))}
        <path d={`M${W - 70} ${top + 22} a18 18 0 1 0 14 30 a14 14 0 1 1 -14 -30z`} fill="#4a4844" />
      </g>

      {layout.items.map((it, bi) => {
        const { b, x, w, h, cols, winW, winH, padX, roof, shade, rowsNeeded, litSlots } = it;
        const y = ground - h;
        const faded = focus && focus !== b.key;
        const grey = ["#3a3936", "#423f3a", "#36383a", "#3d3a35"][Math.abs(it.seed) % 4];
        const body = shade < 0 ? grey : `color-mix(in srgb, var(--acc) ${shade}%, #2b2a27)`;
        const edge = shade < 0 ? "#4d4a45" : `color-mix(in srgb, var(--acc) ${shade + 22}%, #2b2a27)`;
        const hasWin = b.stones.some((s) => s.is_win);
        const slotPos = (k: number) => ({ x: x + padX + (k % cols) * (winW + 5), y: ground - 12 - (Math.floor(k / cols) + 1) * (winH + 6) + 6 });
        const litSet = new Set(litSlots);
        return (
          <g
            key={b.key}
            opacity={faded ? 0.28 : 1}
            style={{ transition: "opacity .2s", animation: `stone-in .5s ${Math.min(bi * 60, 1500)}ms backwards`, cursor: onPick ? "pointer" : undefined }}
            onMouseEnter={() => onHover?.(b, null)}
            onMouseLeave={() => onHover?.(null)}
            onClick={() => onPick?.(b)}
          >
            {/* Dach */}
            {roof === "spitz" && <path d={`M${x - 3} ${y} L${x + w / 2} ${y - Math.min(30, w * 0.7)} L${x + w + 3} ${y} Z`} fill={edge} />}
            {roof === "stufe" && <rect x={x + w * 0.2} y={y - 12} width={w * 0.6} height="12" fill={edge} />}
            {roof === "antenne" && <path d={`M${x + w / 2} ${y} v-26 M${x + w / 2 - 5} ${y - 16} h10`} stroke={edge} strokeWidth="2" />}
            {roof === "kuppel" && <path d={`M${x + 2} ${y} a${w / 2 - 2} ${Math.min(16, w / 3)} 0 0 1 ${w - 4} 0 Z`} fill={edge} />}
            {roof === "saege" && <path d={`M${x} ${y} l${w / 3} -10 v10 l${w / 3} -10 v10 l${w / 3} -10 v10 Z`} fill={edge} />}
            {hasWin && (
              <g className="playful">
                <path d={`M${x + w - 8} ${y - (roof === "flach" ? 0 : 10)} v-24`} stroke="#a19e94" strokeWidth="1.4" />
                <path d={`M${x + w - 8} ${y - (roof === "flach" ? 24 : 34)} l12 4 l-12 4 Z`} fill="var(--acc)" />
              </g>
            )}

            {/* Gebäude */}
            <rect x={x} y={y} width={w} height={h} rx="2" fill={body} />
            <rect x={x} y={y} width={w} height="3" fill={edge} />

            {/* Fenster: eins pro erledigter Sache, von unten nach oben */}
            {Array.from({ length: rowsNeeded * cols }, (_, k) => k)
              .filter((k) => !litSet.has(k))
              .map((k) => {
                const p = slotPos(k);
                return <rect key={"d" + k} x={p.x} y={p.y} width={winW} height={winH} rx="1" fill="#22211f" />;
              })}
            {b.stones.map((s, i) => {
              const { x: wx, y: wy } = slotPos(litSlots[i]);
              const lit = s.is_win ? "var(--acc)" : s.kind === "help" ? "#b9d3a0" : rnd(it.seed + i) > 0.3 ? "#e8c98a" : "#c7a86f";
              return (
                <rect
                  key={s.kind + s.id}
                  x={wx}
                  y={wy}
                  width={winW}
                  height={winH}
                  rx="1"
                  fill={lit}
                  opacity={s.is_win ? 1 : 0.85}
                  onMouseEnter={(e) => {
                    e.stopPropagation();
                    onHover?.(b, s);
                  }}
                  className="hover:!fill-[var(--color-ink)]"
                />
              );
            })}
            {/* Tür */}
            <rect x={x + w / 2 - 4} y={ground - 11} width="8" height="11" rx="1.5" fill="#1f1e1d" />
          </g>
        );
      })}

      {/* Straße */}
      <path d={`M10 ${ground + 1} C ${W * 0.3} ${ground - 1}, ${W * 0.7} ${ground + 3}, ${W - 10} ${ground}`} stroke="#4a4844" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <path d={`M10 ${ground + 12} H${W - 10}`} stroke="#3a3936" strokeWidth="1.5" strokeDasharray="10 9" />

      {!buildings.length && (
        <text x={W / 2} y={ground - 60} textAnchor="middle" className="font-hand" fontSize="22" fill="var(--color-dim)">
          hier entsteht deine Stadt
        </text>
      )}
    </svg>
  );
}
