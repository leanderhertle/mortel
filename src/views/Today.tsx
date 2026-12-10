import { Moon } from "lucide-react";
import { CaptureBox } from "@/components/CaptureBox";
import { DayPlan } from "@/components/DayPlan";
import { SunDoodle, Sticky, Underline } from "@/components/Doodles";
import { EntryCard, FailedNote, SuggestionCard, TaskRow } from "@/components/Rows";
import { Button } from "@/components/ui";
import { processQueue } from "@/lib/aiQueue";
import { dayKey, daysSince, greeting, todayLong } from "@/lib/dates";
import { useNav } from "@/lib/nav";
import { entries, stones, tasks, topics } from "@/lib/repo";
import { useSettings } from "@/lib/settings";
import { useQuery } from "@/lib/store";
import { WerkMini } from "./Werkbericht";

export function Today() {
  const nav = useNav();
  const { s } = useSettings();
  const { data: due = [] } = useQuery(() => tasks.dueSoon(3), []);
  const { data: stale = [] } = useQuery(() => topics.stale(Number(s.stale_days) || 5), [s.stale_days]);
  const { data: sugg = [] } = useQuery(() => entries.suggestions(), []);
  const { data: failed = [] } = useQuery(async () => (await entries.list({ limit: 50 })).filter((e) => e.ai_state === "fehler"), []);
  const { data: todayEntries = [] } = useQuery(() => entries.list({ day: dayKey(), limit: 8 }), []);
  const { data: allTopics = [] } = useQuery(() => topics.list({ status: "aktiv" }), []);
  const { data: stoneCount } = useQuery(async () => (await stones(s.werk_start || "2000-01-01")).length, [s.werk_start]);

  const todayCount = due.filter((t) => t.due! <= dayKey()).length;
  const h = new Date().getHours();

  return (
    <div className="relative mx-auto max-w-[760px] px-8 pb-16 pt-9">
      <SunDoodle className="absolute right-6 top-6 w-[86px] opacity-90" />
      <h1 className="serif mb-1.5 text-[2.15rem] font-medium leading-[1.15]">
        {greeting()}, <Underline>{s.name || "du"}</Underline>
      </h1>
      <div className="mb-6 text-mute">
        {todayLong()} ·{" "}
        {todayCount === 0 ? "heute ist nichts fällig" : todayCount === 1 ? "eine Sache braucht dich heute" : `${todayCount} Dinge brauchen dich heute`}
      </div>

      <CaptureBox onSaved={() => processQueue()} />

      {(sugg.length > 0 || failed.length > 0) && (
        <section className="mt-7">
          <h3 className="mb-2 text-[0.93rem] font-medium text-mute">
            Zum Bestätigen <span className="font-hand playful ml-1.5 text-[1.25rem] text-acc">kurz drüberschauen</span>
          </h3>
          <div className="flex flex-col gap-3">
            {sugg.map((e) => (
              <SuggestionCard key={e.id + ":" + e.ai_suggestion} e={e} topicsList={allTopics} />
            ))}
            <FailedNote list={failed} />
          </div>
        </section>
      )}

      <DayPlan />

      <section className="mt-7">
        <h3 className="mb-1 text-[0.93rem] font-medium text-mute">Fällig</h3>
        {due.length ? (
          due.map((t) => <TaskRow key={t.id} t={t} circle />)
        ) : (
          <div className="font-hand px-3 text-[1.3rem] text-dim">nichts brennt. schön.</div>
        )}
      </section>

      {stale.length > 0 && (
        <section className="mt-7">
          <h3 className="mb-2.5 text-[0.93rem] font-medium text-mute">
            Angefangen, liegt rum <span className="font-hand playful ml-1.5 text-[1.25rem] text-acc">← nicht vergessen!</span>
          </h3>
          <div className="flex flex-wrap gap-3.5 pl-1 pt-1">
            {stale.map((t, i) => (
              <Sticky key={t.id} i={i} title={t.name} sub={`seit ${daysSince(t.last_activity)} Tagen still`} onClick={() => nav.go("themen", { kind: "topic", id: t.id })} />
            ))}
          </div>
        </section>
      )}

      {todayEntries.length > 0 && (
        <section className="mt-7">
          <h3 className="mb-1 text-[0.93rem] font-medium text-mute">Heute notiert</h3>
          <div className="-mx-0.5">
            {todayEntries.map((e) => (
              <EntryCard key={e.id} e={e} />
            ))}
          </div>
        </section>
      )}

      {h >= 14 && (
        <div className="mt-6 flex items-center gap-3 rounded-xl border border-dashed border-line px-4 py-3 text-mute">
          <Moon size={17} className="text-acc" />
          <span className="flex-1">Feierabend in Sicht? Ein kurzer Tagesabschluss hilft dir morgen beim Einstieg.</span>
          <Button size="sm" onClick={() => nav.setClosingOpen(true)}>
            Tag abschließen
          </Button>
        </div>
      )}

      {stoneCount === 0 && (
        <div className="mt-8 rounded-2xl border border-dashed border-line px-5 py-4">
          <div className="serif text-[1.2rem]">Deine Mauer ist noch leer.</div>
          <p className="mt-1 text-mute">Du machst das ja nicht erst seit heute. Trag nach, was du in den letzten Wochen geschafft hast, dann zeigt der Werkbericht von Anfang an alles.</p>
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="primary" onClick={() => nav.setImportOpen("nachtragen")}>
              Aus dem Kopf nachtragen
            </Button>
            <Button size="sm" onClick={() => nav.setImportOpen("audit")}>
              Salesforce Audit Trail importieren
            </Button>
          </div>
        </div>
      )}

      <WerkMini />
    </div>
  );
}
