import { Copy, Minus, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import { isTauri } from "@/lib/utils";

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
