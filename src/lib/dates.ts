import {
  addDays,
  differenceInCalendarDays,
  format,
  formatDistanceToNowStrict,
  isToday,
  isYesterday,
  parseISO,
} from "date-fns";
import { de } from "date-fns/locale";

/** Lokales Datum als YYYY-MM-DD */
export const dayKey = (d: Date = new Date()) => format(d, "yyyy-MM-dd");
export const nowIso = () => new Date().toISOString();
export const parse = (s: string) => (s.length <= 10 ? parseISO(s + "T00:00:00") : parseISO(s));

export function fmtDate(s: string, pattern = "d. MMMM") {
  return format(parse(s), pattern, { locale: de });
}

/** "Heute, 16:40", "Gestern, 09:12", "4. Dezember" */
export function fmtWhen(iso: string, withTime = true) {
  const d = parse(iso);
  const t = withTime ? ", " + format(d, "HH:mm") : "";
  if (isToday(d)) return "Heute" + t;
  if (isYesterday(d)) return "Gestern" + t;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return format(d, sameYear ? "d. MMMM" : "d. MMMM yyyy", { locale: de }) + (withTime && differenceInCalendarDays(new Date(), d) < 7 ? t : "");
}

export function fmtAgo(iso: string) {
  return formatDistanceToNowStrict(parse(iso), { locale: de, addSuffix: true });
}

export function daysSince(iso: string) {
  return differenceInCalendarDays(new Date(), parse(iso));
}

/** Frist als kurze Angabe: "heute", "morgen", "Freitag", "12. Jan.", "seit 3 Tagen" */
export function fmtDue(due: string, time?: string | null) {
  const d = parse(due);
  const diff = differenceInCalendarDays(d, new Date());
  const t = time ? " " + time : "";
  if (diff < -1) return `seit ${-diff} Tagen`;
  if (diff === -1) return "seit gestern";
  if (diff === 0) return "heute" + t;
  if (diff === 1) return "morgen" + t;
  if (diff < 7) return format(d, "EEEE", { locale: de }) + t;
  return format(d, "d. MMM", { locale: de }) + t;
}

export function dueTone(due: string | null | undefined): "over" | "today" | "soon" | "later" | "none" {
  if (!due) return "none";
  const diff = differenceInCalendarDays(parse(due), new Date());
  if (diff < 0) return "over";
  if (diff === 0) return "today";
  if (diff <= 3) return "soon";
  return "later";
}

export function greeting(d = new Date()) {
  const h = d.getHours();
  if (h < 5) return "Noch wach";
  if (h < 11) return "Guten Morgen";
  if (h < 14) return "Mahlzeit";
  if (h < 18) return "Guten Tag";
  return "Guten Abend";
}

export function todayLong() {
  return format(new Date(), "EEEE, d. MMMM", { locale: de });
}

export const plusDays = (n: number) => dayKey(addDays(new Date(), n));
export { de };
