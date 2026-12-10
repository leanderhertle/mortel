import { Command } from "cmdk";
import { BookOpen, CheckSquare, FileText, Hammer, History, Lightbulb, Moon, PenLine, Settings, Sparkles, Sun, Tag } from "lucide-react";
import { toast } from "sonner";
import { askMortel, hasKey, type AskAnswer } from "@/lib/ai";
import { useSettings } from "@/lib/settings";
import { useEffect, useState } from "react";
import { Dialog } from "@/components/ui";
import { useNav } from "@/lib/nav";
import { entries, knowledge, search, tasks, topics, type Hit } from "@/lib/repo";

interface Shown extends Hit {
  label: string;
  sub: string;
}

async function enrich(h: Hit[]): Promise<Shown[]> {
  return Promise.all(
    h.map(async (x) => {
      if (x.kind === "entry") {
        const e = await entries.get(x.ref_id);
        return {
          ...x,
          label: (e?.clean || e?.original || x.snip).replace(/\s+/g, " ").slice(0, 110),
          sub: e?.topic_name ? `Notiz · ${e.topic_name}` : "Notiz",
        };
      }
      if (x.kind === "knowledge") return { ...x, label: x.title, sub: "Wissen" };
      if (x.kind === "task") {
        const t = await tasks.get(x.ref_id);
        return {
          ...x,
          label: x.title,
          sub: `Aufgabe${t?.done_at ? " · erledigt" : ""}${t?.topic_name ? " · " + t.topic_name : ""}`,
        };
      }
      const t = await topics.get(x.ref_id);
      return {
        ...x,
        label: x.title,
        sub: `Thema${t?.area ? " · " + t.area : ""}`,
      };
    }),
  );
}

/** Zentrale Suche über Themen, Aufgaben und Notizen (Strg+K). */
export function SearchPalette() {
  const nav = useNav();
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<Shown[]>([]);
  const { s } = useSettings();
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<(AskAnswer & { q: string }) | null>(null);

  useEffect(() => {
    if (!nav.searchOpen) setTerm("");
  }, [nav.searchOpen]);
  useEffect(() => setAnswer(null), [term]);

  const isQuestion = /\?\s*$/.test(term) || term.trim().split(/\s+/).length >= 4;
  async function ask() {
    const q = term.trim();
    if (!q) return;
    if (!(await hasKey())) {
      setAnswer({
        q,
        answer: "Zum Antworten braucht Mortel deinen Gemini-Schlüssel (Einstellungen → KI). Du kannst die Frage aber schon ins Wissen legen.",
        known: false,
        sources: [],
      });
      return;
    }
    setAsking(true);
    try {
      setAnswer({ q, ...(await askMortel(q, s)) });
    } catch (e) {
      toast.error("Gemini gerade nicht erreichbar", { description: String(e) });
    } finally {
      setAsking(false);
    }
  }
  async function keepQuestion() {
    if (!answer) return;
    const id = await knowledge.ask({
      question: answer.q.replace(/^\s*\w/, (c) => c.toUpperCase()),
      source: "selbst",
    });
    toast(id ? "Liegt jetzt unter Wissen" : "Die Frage gibt es schon unter Wissen");
    close();
  }

  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      const r = term.trim() ? await enrich(await search(term)) : [];
      if (alive) setHits(r);
    }, 90);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [term]);

  const close = () => nav.setSearchOpen(false);
  const askItem = term.trim() && !answer && !asking && (
    <Command.Group heading={isQuestion ? "Frage" : "Oder"}>
      <Command.Item value="__ask" onSelect={ask} className="flex cursor-default items-center gap-3 rounded-lg px-3 py-2 data-[selected=true]:bg-hover">
        <Sparkles size={16} className="shrink-0 text-acc" />
        <span className="truncate">
          Mortel fragen: <span className="text-mute">„{term.trim()}“</span>
        </span>
      </Command.Item>
    </Command.Group>
  );
  const pick = (h: Shown) => {
    close();
    if (h.kind === "knowledge") nav.go("wissen");
    else if (h.kind === "topic") nav.go("themen", { kind: "topic", id: h.ref_id });
    else if (h.kind === "task") nav.go("aufgaben", { kind: "task", id: h.ref_id });
    else nav.go("logbuch", { kind: "entry", id: h.ref_id });
  };
  const icon = {
    topic: Tag,
    task: CheckSquare,
    entry: FileText,
    knowledge: Lightbulb,
  };

  const actions = [
    { label: "Neu notieren", icon: PenLine, run: () => nav.setCapture(true) },
    { label: "Heute", icon: Sun, run: () => nav.go("heute") },
    { label: "Logbuch", icon: BookOpen, run: () => nav.go("logbuch") },
    { label: "Workbench", icon: CheckSquare, run: () => nav.go("aufgaben") },
    { label: "Themen", icon: Tag, run: () => nav.go("themen") },
    { label: "Wissen", icon: Lightbulb, run: () => nav.go("wissen") },
    { label: "Werkbericht", icon: Hammer, run: () => nav.go("werkbericht") },
    {
      label: "Tag abschließen",
      icon: Moon,
      run: () => nav.setClosingOpen(true),
    },
    {
      label: "Vergangenes nachtragen",
      icon: History,
      run: () => nav.setImportOpen("nachtragen"),
    },
    {
      label: "Einstellungen",
      icon: Settings,
      run: () => nav.openSettings("aussehen"),
    },
  ];

  return (
    <Dialog
      open={nav.searchOpen}
      onOpenChange={nav.setSearchOpen}
      title="Suchen"
      className="top-[16%] w-[min(640px,92vw)] translate-y-0 overflow-hidden"
      hideClose
    >
      <Command
        shouldFilter={false}
        loop
        className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[0.8rem] [&_[cmdk-group-heading]]:text-dim"
      >
        <Command.Input
          autoFocus
          value={term}
          onValueChange={setTerm}
          placeholder="Suchen oder Mortel etwas fragen …"
          className="w-full border-b border-line bg-transparent px-5 py-4 focus-visible:outline-none text-[1.1rem] text-ink outline-none placeholder:text-dim"
        />
        {(answer || asking) && (
          <div className="max-h-[440px] overflow-y-auto border-b border-line px-5 py-4">
            <div className="mb-2 flex items-center gap-2 text-[0.86rem] text-dim">
              <Sparkles size={14} className="text-acc" /> Mortel
            </div>
            {asking ? (
              <div className="font-hand text-[1.35rem] text-dim">überlege kurz …</div>
            ) : (
              answer && (
                <>
                  <p className="selectable whitespace-pre-wrap leading-[1.55]">{answer.answer}</p>
                  {answer.sources.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {answer.sources.map((src) => (
                        <button
                          key={src.kind + src.id}
                          onClick={() =>
                            pick({
                              kind: src.kind,
                              ref_id: src.id,
                              title: src.label,
                              snip: "",
                              label: src.label,
                              sub: "",
                            })
                          }
                          className="max-w-[260px] truncate rounded-full bg-hover px-2.5 py-0.5 text-[0.8rem] text-mute hover:text-ink"
                        >
                          {src.label}
                        </button>
                      ))}
                    </div>
                  )}
                  {!answer.known && (
                    <button onClick={keepQuestion} className="mt-3 flex items-center gap-1.5 text-[0.9rem] text-acc hover:underline">
                      <Lightbulb size={14} /> Als offene Frage ins Wissen legen, dann merkt sich Mortel deine Antwort
                    </button>
                  )}
                </>
              )
            )}
          </div>
        )}
        <Command.List className="max-h-[420px] overflow-y-auto p-2">
          {isQuestion && askItem}
          {hits.length > 0 && (
            <Command.Group heading="Treffer">
              {hits.map((h) => {
                const I = icon[h.kind];
                return (
                  <Command.Item
                    key={h.kind + h.ref_id}
                    value={h.kind + h.ref_id}
                    onSelect={() => pick(h)}
                    className="flex cursor-default items-start gap-3 rounded-lg px-3 py-2 data-[selected=true]:bg-hover"
                  >
                    <I size={16} className="mt-0.5 shrink-0 text-dim" />
                    <div className="min-w-0">
                      <div className="truncate">{h.label.replace(/[«»]/g, "")}</div>
                      <div className="truncate text-[0.82rem] text-dim">{h.sub}</div>
                    </div>
                  </Command.Item>
                );
              })}
            </Command.Group>
          )}
          {!isQuestion && askItem}
          {!term.trim() && (
            <Command.Group heading="Springen zu">
              {actions.map((a) => (
                <Command.Item
                  key={a.label}
                  value={a.label}
                  onSelect={() => {
                    close();
                    a.run();
                  }}
                  className="flex cursor-default items-center gap-3 rounded-lg px-3 py-2 text-mute data-[selected=true]:bg-hover data-[selected=true]:text-ink"
                >
                  <a.icon size={16} /> {a.label}
                </Command.Item>
              ))}
            </Command.Group>
          )}
        </Command.List>
      </Command>
    </Dialog>
  );
}
