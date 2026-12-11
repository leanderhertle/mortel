/** Gesetzliche Feiertage in Deutschland, ohne Internet berechnet. */

export const STATES: [string, string][] = [
  ["", "Nur bundesweite"],
  ["BW", "Baden-Württemberg"],
  ["BY", "Bayern"],
  ["BE", "Berlin"],
  ["BB", "Brandenburg"],
  ["HB", "Bremen"],
  ["HH", "Hamburg"],
  ["HE", "Hessen"],
  ["MV", "Mecklenburg-Vorpommern"],
  ["NI", "Niedersachsen"],
  ["NW", "Nordrhein-Westfalen"],
  ["RP", "Rheinland-Pfalz"],
  ["SL", "Saarland"],
  ["SN", "Sachsen"],
  ["ST", "Sachsen-Anhalt"],
  ["SH", "Schleswig-Holstein"],
  ["TH", "Thüringen"],
];

function easter(y: number) {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}

const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

const cache = new Map<string, Map<string, string>>();

/** Feiertage eines Jahres: Datum (JJJJ-MM-TT) -> Name */
export function holidays(year: number, state = ""): Map<string, string> {
  const ck = year + state;
  const hit = cache.get(ck);
  if (hit) return hit;
  const out = new Map<string, string>();
  const add = (d: Date, name: string, only?: string[]) => {
    if (!only || only.includes(state)) out.set(key(d), name);
  };
  const e = easter(year);
  const fix = (m: number, d: number) => new Date(year, m - 1, d);
  add(fix(1, 1), "Neujahr");
  add(fix(1, 6), "Heilige Drei Könige", ["BW", "BY", "ST"]);
  add(fix(3, 8), "Internationaler Frauentag", ["BE", "MV"]);
  add(plus(e, -2), "Karfreitag");
  add(e, "Ostersonntag", ["BB"]);
  add(plus(e, 1), "Ostermontag");
  add(fix(5, 1), "Tag der Arbeit");
  add(plus(e, 39), "Christi Himmelfahrt");
  add(plus(e, 49), "Pfingstsonntag", ["BB"]);
  add(plus(e, 50), "Pfingstmontag");
  add(plus(e, 60), "Fronleichnam", ["BW", "BY", "HE", "NW", "RP", "SL"]);
  add(fix(8, 15), "Mariä Himmelfahrt", ["SL"]);
  add(fix(9, 20), "Weltkindertag", ["TH"]);
  add(fix(10, 3), "Tag der Deutschen Einheit");
  add(fix(10, 31), "Reformationstag", ["BB", "HB", "HH", "MV", "NI", "SN", "ST", "SH", "TH"]);
  add(fix(11, 1), "Allerheiligen", ["BW", "BY", "NW", "RP", "SL"]);
  // Buß- und Bettag: Mittwoch vor dem 23. November
  const nov23 = fix(11, 23);
  add(plus(nov23, -(((nov23.getDay() + 7 - 3) % 7) || 7)), "Buß- und Bettag", ["SN"]);
  add(fix(12, 25), "1. Weihnachtstag");
  add(fix(12, 26), "2. Weihnachtstag");
  cache.set(ck, out);
  return out;
}

export function holidayName(day: string, state = "") {
  return holidays(Number(day.slice(0, 4)), state).get(day);
}
