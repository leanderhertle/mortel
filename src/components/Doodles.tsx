/** Handgezeichnete Kleinigkeiten: Unterstreichung, Kringel, Sternchen, Feuerwerk. */
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Underline({ children }: { children: ReactNode }) {
  return (
    <span className="relative inline-block">
      {children}
      <svg className="playful pointer-events-none absolute -bottom-2.5 -left-1 h-3.5 w-[calc(100%+8px)]" viewBox="0 0 100 14" preserveAspectRatio="none">
        <path className="draw" style={{ ["--len" as any]: 110 }} d="M2 9C20 3 40 12 60 6S90 5 98 8" stroke="var(--acc)" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function Circled({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("relative inline-block", className)}>
      {children}
      <svg className="playful pointer-events-none absolute -inset-x-2.5 -inset-y-1.5 h-[calc(100%+12px)] w-[calc(100%+20px)] overflow-visible" viewBox="0 0 60 30" preserveAspectRatio="none">
        <path d="M8 6C25 0 55 3 57 14S35 30 14 27 1 12 12 4" stroke="var(--acc)" strokeWidth="1.6" fill="none" />
      </svg>
    </span>
  );
}

export function SunDoodle({ className }: { className?: string }) {
  return (
    <svg className={cn("playful", className)} viewBox="0 0 100 100" fill="none" stroke="var(--acc)" strokeWidth="2.4" strokeLinecap="round">
      <path d="M50 14v18M50 68v18M14 50h18M68 50h18M25 25l12 12M63 63l12 12M75 25L63 37M37 63L25 75" />
      <circle cx="50" cy="50" r="7" fill="var(--acc)" stroke="none" />
      <path d="M82 86c4-2 8 1 6 5" stroke="#a19e94" strokeWidth="1.6" />
    </svg>
  );
}

const STICKY = [
  { bg: "#3b3427", fg: "#efe6cf", rot: -2 },
  { bg: "#2f3528", fg: "#dde7cf", rot: 1.6 },
  { bg: "#3a2d2b", fg: "#f0d9d2", rot: -1 },
  { bg: "#2b3236", fg: "#d3e1e8", rot: 2.2 },
];
export function Sticky({ i, title, sub, onClick }: { i: number; title: string; sub: string; onClick?: () => void }) {
  const c = STICKY[i % STICKY.length];
  return (
    <button
      onClick={onClick}
      className="w-[184px] rounded-[3px_3px_14px_3px] px-3.5 pb-4 pt-3 text-left shadow-[0_6px_14px_#0006] transition-transform hover:-translate-y-0.5 hover:rotate-0"
      style={{ background: c.bg, color: c.fg, transform: `rotate(${c.rot}deg)` }}
    >
      <span className="font-hand block text-[1.45rem] font-medium leading-[1.1]">{title}</span>
      <small className="mt-2 block text-[0.82rem] text-mute">{sub}</small>
    </button>
  );
}

/** Kleines Feuerwerk, wenn alles abgehakt ist. */
export function Fireworks({ fire }: { fire: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!fire) return;
    setShown(fire);
    const t = setTimeout(() => setShown(0), 1400);
    return () => clearTimeout(t);
  }, [fire]);
  if (!shown) return null;
  const sparks = Array.from({ length: 22 }, (_, i) => {
    const a = (i / 22) * Math.PI * 2;
    const r = 50 + (i % 3) * 22;
    return { dx: Math.cos(a) * r, dy: Math.sin(a) * r, d: (i % 4) * 40, c: i % 3 === 0 ? "var(--color-ink)" : "var(--acc)" };
  });
  return (
    <div key={shown} className="playful pointer-events-none absolute left-1/2 top-10 z-10">
      {sparks.map((s, i) => (
        <span
          key={i}
          className="absolute h-1.5 w-1.5 rounded-full"
          style={{ background: s.c, ["--dx" as any]: `${s.dx}px`, ["--dy" as any]: `${s.dy}px`, animation: `spark 1s ${s.d}ms ease-out both` }}
        />
      ))}
    </div>
  );
}
