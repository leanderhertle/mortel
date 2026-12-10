import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Dialog, Textarea } from "@/components/ui";
import { hasKey, summarizeDay } from "@/lib/ai";
import { dayKey, todayLong } from "@/lib/dates";
import { useNav } from "@/lib/nav";
import { closings, entries, stones, tasks } from "@/lib/repo";
import { useSettings } from "@/lib/settings";
import { useQuery } from "@/lib/store";

/** Tagesabschluss: was heute passiert ist, was morgen ansteht. Auf Wunsch fasst Gemini zusammen. */
export function DayClosing() {
  const nav = useNav();
  const { s } = useSettings();
  const day = dayKey();
  const open = nav.closingOpen;
  const { data } = useQuery(
    async () => {
      if (!open) return null;
      const [st, es, due, ex, key] = await Promise.all([stones(day), entries.list({ day }), tasks.dueSoon(1), closings.get(day), hasKey()]);
      return { st, es, due, ex, key };
    },
    [open, day],
  );
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) setText(data.ex?.summary ?? "");
  }, [data]);

  async function ai() {
    if (!data) return;
    setBusy(true);
    try {
      const lines = [
        `Erledigt heute: ${data.st.map((x) => x.label).join("; ") || "nichts abgehakt"}`,
        `Notizen heute:`,
        ...data.es.map((e) => `- ${e.topic_name ? "[" + e.topic_name + "] " : ""}${e.clean || e.original}`),
        `Bis morgen fällig: ${data.due.map((t) => t.title).join("; ") || "nichts"}`,
      ];
      setText(await summarizeDay(s, lines));
    } catch (e) {
      toast.error("Zusammenfassung ging nicht", { description: String(e) });
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!text.trim()) return;
    await closings.save(day, text.trim());
    nav.setClosingOpen(false);
    toast("Tag abgeschlossen. Schönen Feierabend!");
  }

  return (
    <Dialog open={open} onOpenChange={nav.setClosingOpen} title="Tagesabschluss" className="w-[min(620px,92vw)] p-7">
      <h2 className="serif text-[1.6rem] font-medium">Tagesabschluss</h2>
      <div className="mb-4 text-mute">{todayLong()}</div>
      {data && (
        <div className="mb-4 grid grid-cols-3 gap-3 text-center">
          {[
            [data.st.length, "Steine gesetzt"],
            [data.es.length, "Notizen"],
            [data.due.length, "bis morgen fällig"],
          ].map(([n, l]) => (
            <div key={l as string} className="rounded-xl bg-card py-3">
              <div className="serif text-[1.7rem] font-semibold leading-none">{n}</div>
              <small className="text-mute">{l}</small>
            </div>
          ))}
        </div>
      )}
      {data && data.st.length > 0 && (
        <div className="font-hand mb-3 max-h-[120px] overflow-y-auto text-[1.3rem] leading-[1.3]">
          {data.st.map((x) => (
            <div key={x.kind + x.id}>✓ {x.label}</div>
          ))}
        </div>
      )}
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Wie lief's? Was ist morgen als Erstes dran?"
        className="serif min-h-[120px] text-[1.02rem]"
      />
      <div className="mt-4 flex justify-between gap-2">
        {data?.key && s.ai_enabled === "an" ? (
          <Button variant="ghost" size="sm" onClick={ai} disabled={busy}>
            <Sparkles size={14} className="text-acc" /> {busy ? "Gemini schreibt …" : "Von Gemini zusammenfassen lassen"}
          </Button>
        ) : (
          <span />
        )}
        <Button variant="primary" onClick={save} disabled={!text.trim()}>
          Abschließen
        </Button>
      </div>
    </Dialog>
  );
}
