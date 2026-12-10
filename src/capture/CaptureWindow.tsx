import { useEffect, useState } from "react";
import { CaptureBox } from "@/components/CaptureBox";
import { useSettings } from "@/lib/settings";
import { isTauri } from "@/lib/utils";

/**
 * Das schwebende Fenster der Schnellerfassung. Es ist ein eigenes, randloses,
 * durchsichtiges Fenster, das per Tastenkürzel überall in Windows erscheint.
 */
export function CaptureWindow() {
  const { ready } = useSettings();
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!isTauri()) return;
    let un: (() => void)[] = [];
    (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const w = getCurrentWindow();
      un.push(await listen("capture://opened", () => setRound((r) => r + 1)));
      // Klick woanders hin = Fenster verschwindet
      un.push(
        await w.onFocusChanged(({ payload: focused }) => {
          if (!focused) w.hide();
        }),
      );
    })();
    return () => un.forEach((f) => f());
  }, []);

  const hide = async () => {
    if (!isTauri()) return;
    const { invoke } = await import("@tauri-apps/api/core");
    invoke("hide_capture");
  };

  if (!ready) return null;
  return (
    <div className="flex h-full items-start justify-center p-3" data-tauri-drag-region>
      <div className="w-full">
        <CaptureBox
          key={round}
          variant="float"
          autoFocus
          onCancel={hide}
          onSaved={async (id) => {
            if (!isTauri()) return;
            const { emit } = await import("@tauri-apps/api/event");
            await emit("capture://saved", { id });
            setTimeout(hide, 650);
          }}
        />
      </div>
    </div>
  );
}
