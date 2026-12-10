import NumberFlow from "@number-flow/react";
import { differenceInCalendarWeeks, format, startOfMonth, startOfWeek } from "date-fns";
import { useState } from "react";
import { History } from "lucide-react";
import { buildCity, City, type Building } from "@/components/City";
import { Underline } from "@/components/Doodles";
import { Button } from "@/components/ui";
import { dayKey, de, fmtWhen, parse } from "@/lib/dates";
import { useNav } from "@/lib/nav";
import { stones, werkStats, type Stone } from "@/lib/repo";
import { useSettings, type Settings } from "@/lib/settings";
import { useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";

type Period = "woche" | "monat" | "start";

function fromOf(p: Period, s: Settings) {
  if (p === "woche") return dayKey(startOfWeek(new Date(), { weekStartsOn: 1 }));
  if (p === "monat") return dayKey(startOfMonth(new Date()));
  return s.werk_start || "2000-01-01";
}

function estimate(list: Stone[], s: Settings) {
  const per = Number(s.werk_hours_per_stone) || 2.5;
  const hours = list.reduce((a, x) => a + (x.effort ?? per), 0);
  const days = hours / 8;
  const money = days * (Number(s.werk_day_rate) || 950);
  return { days: Math.round(days), money: Math.round(money / 100) * 100 };
}

/** Kleine Karte auf der Heute-Seite */
export function WerkMini() {
  const { s } = useSettings();
  const nav = useNav();
  const from = fromOf("start", s);
  const { data: list = [] } = useQuery(() => stones(from), [from]);
  const est = estimate(list, s);
  const weeks = Math.max(1, differenceInCalendarWeeks(new Date(), parse(from), { weekStartsOn: 1 }) + 1);
  const wins = list.filter((x) => x.is_win).slice(-3);
  return (
    <button onClick={() => nav.go("werkbericht")} className="relative mt-8 block w-full rounded-2xl bg-card px-5 pb-4 pt-4 text-left transition-colors hover:bg-[#33332f]">
      <span className="font-hand playful absolute right-4 top-3 rotate-[4deg] text-[1.3rem] font-semibold text-acc">das warst alles du.</span>
      <h3 className="serif text-[1.3rem] font-medium">Dein Werkbericht</h3>
      <div className="text-[0.9rem] text-dim">
        Seit du Salesforce übernommen hast · {weeks} {weeks === 1 ? "Woche" : "Wochen"}
      </div>
      <div className="serif my-3 text-[2.2rem] font-semibold leading-[1.1]">
        <NumberFlow value={list.length} locales="de-DE" /> Sachen erledigt.
      </div>
      <City buildings={buildCity(list, Number(s.werk_hours_per_stone) || 2.5)} small />
      {list.length > 0 && (
        <div className="serif mt-3 text-[1.08rem] text-mute">
          Ein Dienstleister hätte dafür geschätzt <b className="font-semibold text-ink">~ {est.days} Personentage</b> abgerechnet.
        </div>
      )}
      {wins.length > 0 && (
        <div className="font-hand mt-2 text-[1.4rem] leading-[1.3]">
          {wins.map((w) => (
            <div key={w.kind + w.id}>✦ {w.label}</div>
          ))}
        </div>
      )}
    </button>
  );
}

export function Werkbericht() {
  const { s } = useSettings();
  const nav = useNav();
  const [period, setPeriod] = useState<Period>("start");
  const [hover, setHover] = useState<{ b: Building; s?: Stone | null } | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const from = fromOf(period, s);
  const { data: list = [] } = useQuery(() => stones(from), [from]);
  const { data: st } = useQuery(() => werkStats(from), [from]);
  const est = estimate(list, s);
  const nTasks = list.filter((x) => x.kind === "task").length;
  const nTopics = list.filter((x) => x.kind === "topic").length;
  const wins = list.filter((x) => x.is_win);
  const city = buildCity(list, Number(s.werk_hours_per_stone) || 2.5);
  const tallest = [...city].sort((a, b) => b.hours - a.hours).slice(0, 6);
  const label = period === "woche" ? "diese Woche" : period === "monat" ? `im ${format(new Date(), "MMMM", { locale: de })}` : `seit ${format(parse(from), "d. MMMM", { locale: de })}`;

  return (
    <div className="relative mx-auto max-w-[820px] px-8 pb-16 pt-9">
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="serif text-[2.15rem] font-medium leading-[1.15]">
            <Underline>Werkbericht</Underline>
          </h1>
          <div className="mt-2 text-mute">Was du {label} geschafft hast. Schwarz auf weiß, gegen das Gefühl, nichts zu schaffen.</div>
        </div>
        <div className="flex shrink-0 whitespace-nowrap rounded-lg bg-hover p-0.5 text-[0.9rem]">
          {(
            [
              ["woche", "Woche"],
              ["monat", "Monat"],
              ["start", "Seit Start"],
            ] as [Period, string][]
          ).map(([id, l]) => (
            <button key={id} onClick={() => setPeriod(id)} className={cn("rounded-md px-3 py-1", period === id ? "bg-press text-ink" : "text-mute hover:text-ink")}>
              {l}
            </button>
          ))}
        </div>
      </div>

      <div className="relative rounded-2xl bg-card px-6 pb-5 pt-5">
        <span className="font-hand playful absolute right-5 top-4 rotate-[4deg] text-[1.4rem] font-semibold text-acc">das warst alles du.</span>
        <div className="serif text-[2.6rem] font-semibold leading-[1.1]">
          <NumberFlow value={list.length} locales="de-DE" /> Sachen erledigt.
        </div>
        <div className="mb-3 text-mute">
          Deine Stadt hat {city.length} {city.length === 1 ? "Gebäude" : "Gebäude"}. Jedes Thema ist ein Haus, jedes Fenster eine erledigte Sache.
        </div>
        <City
          buildings={city}
          focus={focus ?? hover?.b.key ?? null}
          onHover={(b, st) => setHover(b ? { b, s: st } : null)}
          onPick={(b) => b.topicId && nav.go("themen", { kind: "topic", id: b.topicId })}
        />
        <div className="mt-1 flex justify-between text-[0.8rem] text-dim">
          <span>{format(parse(from), "d. MMM", { locale: de })}</span>
          <span>heute</span>
        </div>
        <div className="mt-2 h-6 truncate text-[0.92rem]">
          {hover ? (
            hover.s ? (
              <span>
                <span className="text-ink">{hover.s.label}</span>
                <span className="text-dim">
                  {" "}
                  · {hover.b.name} · {fmtWhen(hover.s.at, false)}
                  {hover.s.is_win ? " · großer Erfolg" : ""}
                </span>
              </span>
            ) : (
              <span>
                <span className="text-ink">{hover.b.name}</span>
                <span className="text-dim">
                  {" "}
                  · {hover.b.stones.length} erledigt · ~{Math.round(hover.b.hours)} Std.{hover.b.topicId ? " · klicken zum Öffnen" : ""}
                </span>
              </span>
            )
          ) : (
            <span className="text-dim">Fahr über ein Haus oder ein Fenster, um zu sehen, was es war.</span>
          )}
        </div>
        {tallest.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            <span className="mr-1 py-0.5 text-[0.84rem] text-dim">Größte Gebäude:</span>
            {tallest.map((b) => (
              <button
                key={b.key}
                onMouseEnter={() => setFocus(b.key)}
                onMouseLeave={() => setFocus(null)}
                onClick={() => b.topicId && nav.go("themen", { kind: "topic", id: b.topicId })}
                className="rounded-full bg-hover px-2.5 py-0.5 text-[0.84rem] text-mute hover:text-ink"
              >
                {b.name} <span className="text-dim">{Math.round(b.hours)} Std.</span>
              </button>
            ))}
          </div>
        )}

        <div className="mt-4 flex flex-wrap gap-8">
          {[
            [nTasks, "Aufgaben erledigt"],
            [nTopics, "Themen abgeschlossen"],
            [st?.topics_moved ?? 0, "Themen bewegt"],
            [st?.people ?? 0, "Leuten geholfen"],
            [st?.entries ?? 0, "Notizen"],
          ].map(([n, l]) => (
            <div key={l as string}>
              <div className="serif text-[2rem] font-semibold leading-none">
                <NumberFlow value={n as number} locales="de-DE" />
              </div>
              <small className="mt-1 block text-[0.86rem] text-mute">{l}</small>
            </div>
          ))}
        </div>

        {list.length > 0 && (
          <div className="serif mt-6 text-[1.2rem] leading-[1.45] text-mute">
            Ein Dienstleister hätte dafür geschätzt <b className="font-semibold text-ink">~ <NumberFlow value={est.days} locales="de-DE" /> Personentage</b> abgerechnet. Das
            sind rund <b className="font-semibold text-ink"><NumberFlow value={est.money} locales="de-DE" format={{ style: "currency", currency: "EUR", maximumFractionDigits: 0 }} /></b>.
            <div className="mt-1 font-sans text-[0.8rem] text-dim">
              Schätzung: {s.werk_hours_per_stone} Std. pro erledigter Sache (oder der Aufwand aus deinen Handoffs), {s.werk_day_rate} € Tagessatz. Anpassbar in den Einstellungen.
            </div>
          </div>
        )}
      </div>

      <div className="mt-4 flex items-center gap-3 rounded-xl border border-dashed border-line px-4 py-3 text-[0.94rem] text-mute">
        <History size={17} className="text-acc" />
        <span className="flex-1">Fehlt etwas aus den letzten Wochen? Trag es nach, aus dem Kopf oder aus dem Salesforce Audit Trail.</span>
        <Button size="sm" onClick={() => nav.setImportOpen("nachtragen")}>
          Vergangenes nachtragen
        </Button>
      </div>

      <section className="mt-8">
        <h3 className="mb-2 text-[0.93rem] font-medium text-mute">Große Erfolge</h3>
        {wins.length ? (
          <div className="font-hand text-[1.65rem] leading-[1.35]">
            {wins.map((w) => (
              <div key={w.kind + w.id}>
                ✦ {w.label} <span className="font-sans text-[0.82rem] text-dim">{fmtWhen(w.at, false)}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-dim">
            Markiere eine Aufgabe oder ein Thema mit dem Stern als <span className="text-mute">großen Erfolg</span>, dann steht es hier in Handschrift.
          </div>
        )}
      </section>
    </div>
  );
}
