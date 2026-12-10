import { ArrowUpRight, Check, Lightbulb, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, Input, Textarea } from "@/components/ui";
import { collectQuestions, hasKey } from "@/lib/ai";
import { useNav } from "@/lib/nav";
import { knowledge, splitPath, type Knowledge as K } from "@/lib/repo";
import { useSettings } from "@/lib/settings";
import { useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

/* Wissen: Mortel stellt Fragen, Leander beantwortet sie, wenn er Zeit hat.
 * Antworten fließen in künftige Vorschläge ein (Teilaufgaben, "Pass auf"-Hinweise). */

function QuestionCard({ k }: { k: K }) {
  const nav = useNav();
  const [text, setText] = useState("");
  const save = async () => {
    if (!text.trim()) return;
    await knowledge.answer(k.id, text);
    toast("Gemerkt", { description: "Mortel nutzt das ab jetzt bei passenden Aufgaben." });
  };
  return (
    <div className="rounded-xl bg-card px-4 pb-3.5 pt-3">
      <div className="flex items-start gap-2">
        <span className="serif flex-1 text-[1.06rem] font-medium leading-snug">{k.question}</span>
        <button onClick={() => knowledge.update(k.id, { status: "verworfen" })} title="Frage weglegen" className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-dim hover:bg-hover hover:text-ink">
          <X size={15} />
        </button>
      </div>
      {(k.why || k.task_title || k.topic_name) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[0.84rem] text-dim">
          {k.why && <span>{k.why}</span>}
          {(k.task_title || k.topic_name) && (
            <button
              onClick={() => (k.task_id ? nav.select({ kind: "task", id: k.task_id }) : nav.select({ kind: "topic", id: k.topic_id! }))}
              className="flex items-center gap-0.5 hover:text-ink"
            >
              aus: {k.task_title ?? k.topic_name} <ArrowUpRight size={12} />
            </button>
          )}
        </div>
      )}
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
        }}
        placeholder="Kurz eintippen, Stichpunkte reichen …"
        className="mt-2.5 min-h-[64px]"
      />
      <div className="mt-2 flex items-center justify-end gap-2">
        <span className="text-[0.8rem] text-dim">Strg+Enter</span>
        <Button size="sm" onClick={save} disabled={!text.trim()}>
          <Check size={14} /> Merken
        </Button>
      </div>
    </div>
  );
}

function KnownRow({ k }: { k: K }) {
  const [edit, setEdit] = useState(false);
  const [q, setQ] = useState(k.question);
  const [a, setA] = useState(k.answer ?? "");
  if (edit)
    return (
      <div className="rounded-xl bg-card p-3">
        <Input value={q} onChange={(e) => setQ(e.target.value)} />
        <Textarea value={a} onChange={(e) => setA(e.target.value)} className="mt-2 min-h-[80px]" />
        <div className="mt-2 flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => setEdit(false)}>
            Abbrechen
          </Button>
          <Button
            size="sm"
            onClick={async () => {
              await knowledge.update(k.id, { question: q.trim(), answer: a.trim() });
              setEdit(false);
            }}
          >
            Speichern
          </Button>
        </div>
      </div>
    );
  return (
    <div className="group rounded-xl px-3 py-2.5 hover:bg-hover/50">
      <div className="flex items-start gap-2">
        <span className="flex-1 font-medium">{k.question}</span>
        <span className="flex shrink-0 gap-0.5 opacity-0 group-hover:opacity-100">
          <button onClick={() => setEdit(true)} title="Bearbeiten" className="grid h-7 w-7 place-items-center rounded-md text-dim hover:bg-hover hover:text-ink">
            <Pencil size={14} />
          </button>
          <button
            onClick={async () => {
              await knowledge.remove(k.id);
              toast("Gelöscht");
            }}
            title="Löschen"
            className="grid h-7 w-7 place-items-center rounded-md text-dim hover:bg-hover hover:text-ink"
          >
            <Trash2 size={14} />
          </button>
        </span>
      </div>
      <p className="selectable mt-0.5 whitespace-pre-wrap text-[0.92rem] leading-[1.5] text-mute">{k.answer}</p>
    </div>
  );
}

export function Knowledge() {
  const { s } = useSettings();
  const { data: open = [] } = useQuery(() => knowledge.open(), []);
  const { data: known = [] } = useQuery(() => knowledge.answered(), []);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [nq, setNq] = useState("");
  const [na, setNa] = useState("");
  const [filter, setFilter] = useState("");

  async function collect() {
    if (!(await hasKey())) {
      toast.error("Dafür braucht Mortel deinen Gemini-Schlüssel", { description: "Einstellungen → KI" });
      return;
    }
    setBusy(true);
    try {
      const n = await collectQuestions(s);
      toast(n ? `${n} neue Fragen` : "Gerade keine neuen Fragen", { description: n ? "Beantworte sie, wann du Zeit hast." : "Mortel weiß schon das Wichtigste." });
    } catch (e) {
      toast.error("Hat nicht geklappt", { description: String(e) });
    } finally {
      setBusy(false);
    }
  }

  const groups = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = f ? known.filter((k) => (k.question + " " + (k.answer ?? "") + " " + (k.area ?? "")).toLowerCase().includes(f)) : known;
    const m = new Map<string, K[]>();
    for (const k of list) {
      const g = splitPath(k.area)[0] || "Allgemein";
      m.set(g, [...(m.get(g) ?? []), k]);
    }
    return [...m.entries()].sort((a, b) => (a[0] === "Allgemein" ? 1 : b[0] === "Allgemein" ? -1 : a[0].localeCompare(b[0], "de")));
  }, [known, filter]);

  return (
    <div className="mx-auto max-w-[760px] px-8 pb-16 pt-9">
      <div className="flex items-end justify-between gap-4">
        <h1 className="serif text-[2.15rem] font-medium leading-[1.15]">Wissen</h1>
        <Button size="sm" variant="ghost" onClick={collect} disabled={busy}>
          <Sparkles size={14} className="text-acc" /> {busy ? "Gemini überlegt …" : "Fragen aus meinen Aufgaben sammeln"}
        </Button>
      </div>
      <p className="mt-1.5 text-mute">
        Was du hier beantwortest, merkt sich Mortel. Bei passenden Aufgaben schlägt es dann Teilaufgaben vor und sagt dir, worauf du achten musst.
      </p>

      <section className="mt-7">
        <h3 className="mb-2.5 flex items-baseline gap-2 text-[0.93rem] font-medium text-mute">
          Offene Fragen {open.length > 0 && <span className="tabular-nums text-acc">{open.length}</span>}
          <span className="font-hand text-[1.15rem] font-normal text-acc">wenn du mal Zeit hast</span>
        </h3>
        {open.length ? (
          <div className="grid gap-3">
            {open.map((k) => (
              <QuestionCard key={k.id} k={k} />
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-line px-4 py-5 text-center text-dim">
            <Lightbulb size={18} className="mx-auto mb-1.5 text-acc" />
            Gerade keine Fragen. Neue kommen beim Einsortieren von Notizen, oder über „Fragen aus meinen Aufgaben sammeln“.
          </div>
        )}
      </section>

      <section className="mt-9">
        <div className="mb-2 flex items-center gap-3">
          <h3 className="text-[0.93rem] font-medium text-mute">
            Was Mortel weiß <span className="tabular-nums text-dim">{known.length || ""}</span>
          </h3>
          <span className="flex-1" />
          {known.length > 6 && <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtern …" className="h-8 w-44" />}
          <Button size="sm" variant="ghost" onClick={() => setAdding((v) => !v)}>
            <Plus size={14} /> Selbst etwas festhalten
          </Button>
        </div>
        {adding && (
          <div className="mb-4 rounded-xl bg-card p-3">
            <Input value={nq} onChange={(e) => setNq(e.target.value)} placeholder="Worum geht's? z. B. „Neuer Mitarbeiter-PC: Ablauf“" autoFocus />
            <Textarea value={na} onChange={(e) => setNa(e.target.value)} placeholder="Was man wissen muss …" className="mt-2 min-h-[80px]" />
            <div className="mt-2 flex justify-end">
              <Button
                size="sm"
                disabled={!nq.trim() || !na.trim()}
                onClick={async () => {
                  await knowledge.add(nq, na);
                  setNq("");
                  setNa("");
                  setAdding(false);
                }}
              >
                <Check size={14} /> Merken
              </Button>
            </div>
          </div>
        )}
        {groups.length ? (
          groups.map(([g, list]) => (
            <div key={g} className="mb-4">
              <div className={cn("serif px-3 pb-1 text-[1.1rem] font-medium")}>{g}</div>
              {list.map((k) => (
                <KnownRow key={k.id} k={k} />
              ))}
            </div>
          ))
        ) : (
          <div className="font-hand px-3 py-4 text-[1.3rem] text-dim">{filter ? "nichts gefunden" : "noch leer. jede Antwort macht Mortel schlauer."}</div>
        )}
      </section>
    </div>
  );
}
