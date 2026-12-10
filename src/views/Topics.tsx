import { Plus } from "lucide-react";
import { useState } from "react";
import { TopicRow } from "@/components/Rows";
import { Button, Select } from "@/components/ui";
import { useNav } from "@/lib/nav";
import { STATUS, topics, type Status, type Topic } from "@/lib/repo";
import { areasOf, useSettings } from "@/lib/settings";
import { useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

type F = Status | "aktiv" | "alle";

export function Topics() {
  const nav = useNav();
  const { s } = useSettings();
  const [f, setF] = useState<F>("aktiv");
  const [area, setArea] = useState<string>("");
  const { data: list = [] } = useQuery(() => topics.list({ status: f === "alle" ? undefined : f, area: area || undefined }), [f, area]);
  const [name, setName] = useState("");
  const [newArea, setNewArea] = useState("");
  const areas = areasOf(s);

  async function add() {
    if (!name.trim()) return;
    const id = await topics.create({ name, area: newArea || null, status: "in_arbeit" });
    setName("");
    nav.select({ kind: "topic", id });
  }

  const byArea = new Map<string, Topic[]>();
  for (const t of list) {
    const k = t.area || "Ohne Bereich";
    byArea.set(k, [...(byArea.get(k) ?? []), t]);
  }

  return (
    <div className="mx-auto max-w-[760px] px-8 pb-16 pt-9">
      <h1 className="serif mb-5 text-[2.15rem] font-medium leading-[1.15]">Themen</h1>
      <div className="flex items-center gap-2 rounded-2xl border border-line bg-card px-3 py-2">
        <Plus size={17} className="ml-1 text-acc" />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          placeholder="Neues Thema …"
          className="min-w-0 flex-1 bg-transparent py-1 outline-none placeholder:text-dim"
        />
        <Select value={newArea} onChange={setNewArea} placeholder="Bereich" options={areas.map((a) => ({ value: a, label: a }))} className="w-[170px]" />
        <Button size="sm" variant="primary" onClick={add} disabled={!name.trim()}>
          Anlegen
        </Button>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-1.5 text-[0.88rem]">
        {(
          [
            ["aktiv", "Aktiv"],
            ...STATUS.map((x) => [x.id, x.label]),
            ["alle", "Alle"],
          ] as [F, string][]
        ).map(([id, l]) => (
          <button key={id} onClick={() => setF(id)} className={cn("rounded-full px-3 py-1", f === id ? "bg-acc-soft text-acc" : "text-mute hover:bg-hover hover:text-ink")}>
            {l}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-line" />
        <button onClick={() => setArea("")} className={cn("rounded-full px-3 py-1", !area ? "text-ink" : "text-mute hover:text-ink")}>
          Alle Bereiche
        </button>
        {areas.map((a) => (
          <button key={a} onClick={() => setArea(a === area ? "" : a)} className={cn("rounded-full px-3 py-1", area === a ? "bg-hover text-ink" : "text-mute hover:text-ink")}>
            {a}
          </button>
        ))}
      </div>

      {[...byArea.entries()].map(([a, ts]) => (
        <section key={a} className="mt-6">
          <h3 className="mb-1 text-[0.93rem] font-medium text-mute">{a}</h3>
          {ts.map((t) => (
            <TopicRow key={t.id} t={t} />
          ))}
        </section>
      ))}
      {!list.length && <div className="font-hand mt-10 text-center text-[1.5rem] text-dim">noch keine Themen hier</div>}
    </div>
  );
}
