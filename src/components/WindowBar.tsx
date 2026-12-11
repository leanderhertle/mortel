import { Copy, Minus, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useClaudeActivity } from "@/lib/claudeLink";
import { useNav } from "@/lib/nav";
import { cn, isTauri } from "@/lib/utils";

/* Eigene, unsichtbare Fensterleiste: Die App geht bis an den oberen Rand,
 * oben rechts nur die drei Fensterknöpfe. Ziehen und Doppelklick (maximieren)
 * funktionieren über den freien oberen Streifen. */

async function win() {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow();
}

export function WindowBar() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    if (!isTauri()) return;
    let off: (() => void) | undefined;
    win().then(async (w) => {
      setMax(await w.isMaximized());
      off = await w.onResized(async () => setMax(await w.isMaximized()));
    });
    return () => off?.();
  }, []);
  if (!isTauri() && !import.meta.env.DEV) return null;

  const btn = "grid h-8 w-[46px] place-items-center text-dim transition-colors hover:bg-white/10 hover:text-ink";
  return (
    <>
      {/* Zieh-Streifen über allem außer den Knöpfen */}
      <div data-tauri-drag-region className="fixed left-0 right-[138px] top-0 z-40 h-[10px]" />
      <div data-tauri-drag-region className="fixed left-[232px] right-[138px] top-0 z-40 h-8" />
      <ClaudeBadge />
      <div className="fixed right-0 top-0 z-50 flex">
        <button aria-label="Minimieren" className={btn} onClick={() => win().then((w) => w.minimize())}>
          <Minus size={15} strokeWidth={1.6} />
        </button>
        <button aria-label={max ? "Verkleinern" : "Maximieren"} className={btn} onClick={() => win().then((w) => w.toggleMaximize())}>
          {max ? <Copy size={12} strokeWidth={1.6} className="-scale-x-100" /> : <Square size={12} strokeWidth={1.6} />}
        </button>
        <button aria-label="Schließen" className={btn + " hover:!bg-[#c42b1c] hover:!text-white"} onClick={() => win().then((w) => w.close())}>
          <X size={16} strokeWidth={1.6} />
        </button>
      </div>
    </>
  );
}

/** Kleine Anzeige links neben den Fensterknöpfen, solange Claude (über die Claude-Verbindung) einträgt */
function ClaudeBadge() {
  const a = useClaudeActivity();
  const nav = useNav();
  const ago = Date.now() - a.last;
  if (!a.last || ago > 10 * 60_000) return null;
  const busy = ago < 45_000;
  return (
    <button
      onClick={() => nav.openSettings("claude")}
      title={a.what ? `Zuletzt: ${a.what}` : undefined}
      className={cn(
        "fixed right-[146px] top-[5px] z-50 flex h-[22px] items-center gap-2 rounded-full border px-2.5 text-[0.78rem] transition-colors",
        busy ? "border-acc/50 bg-[#3a2c26] text-ink" : "border-line bg-card text-dim hover:text-ink",
      )}
    >
      <span className="relative grid h-2 w-2 place-items-center">
        {busy && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-acc opacity-60" />}
        <span className={cn("relative inline-flex h-2 w-2 rounded-full", busy ? "bg-acc" : "bg-dim")} />
      </span>
      {busy ? "Claude arbeitet in Mortel" : "Claude war da"}
      <span className="tabular-nums text-dim">· {a.count} {a.count === 1 ? "Änderung" : "Änderungen"}</span>
    </button>
  );
}
