import NumberFlow from "@number-flow/react";
import { differenceInCalendarWeeks, format, startOfMonth, startOfWeek } from "date-fns";
import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { buildCity, City } from "@/components/City";
import { LiveCity } from "@/components/LiveCity";
import { Brick } from "@/views/Stadt";
import { Underline } from "@/components/Doodles";
import { Button } from "@/components/ui";
import { dayKey, de, fmtWhen, parse } from "@/lib/dates";
import { useNav } from "@/lib/nav";
import { city, cityData, stones, werkStats, type Stone } from "@/lib/repo";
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
  const per = Number(s.werk_hours_per_stone) || 2.5;
  const { data: cd } = useQuery(() => cityData(per), [per]);
  useEffect(() => {
    city.ensureStarted().catch((e) => console.error(e));
  }, []);
  const { data: pieces } = useQuery(() => city.pieces(), []);
  const { data: wallet } = useQuery(() => city.wallet(per), [per]);
  const from = fromOf(period, s);
  const { data: list = [] } = useQuery(() => stones(from), [from]);
  const { data: st } = useQuery(() => werkStats(from), [from]);
  const est = estimate(list, s);
  const nTasks = list.filter((x) => x.kind === "task").length;
  const nTopics = list.filter((x) => x.kind === "topic").length;
  const wins = list.filter((x) => x.is_win);
  const label = period === "woche" ? "diese Woche" : period === "monat" ? `im ${format(new Date(), "MMMM", { locale: de })}` : `seit ${format(parse(from), "d. MMMM", { locale: de })}`;

  return (
    <div className="relative mx-auto max-w-[1360px] px-8 pb-16 pt-9">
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
        <div className="mb-3 flex items-center gap-3 text-mute">
          <span className="flex-1">Deine Stadt, mit den Steinen aus deiner Arbeit gebaut.</span>
          {wallet && (
            <span className="flex items-center gap-2 text-[0.9rem]">
              <Brick size={7} /> {wallet.balance.toLocaleString("de-DE")} Steine übrig
            </span>
          )}
          <Button size="sm" onClick={() => nav.go("stadt")}>
            Weiterbauen
          </Button>
        </div>
        {cd && pieces && (
          <LiveCity data={cd} perStone={per} plan={pieces} height={340} />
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
