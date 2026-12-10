/** "Was ist neu" – neueste Version oben. Wird nach einem Update einmal angezeigt. */
export const CHANGELOG: { version: string; date: string; items: string[] }[] = [
  {
    version: "0.2.1",
    date: "2026-12-10",
    items: [
      "Erledigte Aufgaben stehen jetzt immer unten in der Aufgabenliste, etwas ausgegraut.",
      "Umlaute aus dem Salesforce Audit Trail werden richtig gelesen. Einfach die CSV nochmal importieren, dann werden die Einträge repariert, ohne doppelt zu werden.",
    ],
  },
  {
    version: "0.2.0",
    date: "2026-12-10",
    items: [
      "Vergangenes nachtragen: Schreib aus dem Kopf auf, was du die letzten Wochen gemacht hast. Gemini macht daraus Themen, erledigte Aufgaben und Notizen mit Datum.",
      "Salesforce Setup Audit Trail importieren: Jede Setup-Änderung wird ein Stein im Werkbericht, pro Tag und Bereich zusammengefasst.",
    ],
  },
  {
    version: "0.1.0",
    date: "2026-12-10",
    items: [
      "Erste Version von Mortel.",
      "Schnell notieren per Tastenkürzel, auch wenn Mortel im Hintergrund läuft.",
      "Gemini sortiert Notizen in Themen und macht Aufgaben mit Fristen daraus. Du bestätigst.",
      "Heute-Ansicht mit Fälligem und liegengebliebenen Themen als Klebezettel.",
      "Themen mit Zeitleiste als Doku, Aufgaben, Logbuch und zentrale Suche (Strg+K).",
      "Werkbericht: jede erledigte Sache ist ein Stein in deiner Mauer.",
      "Tagesabschluss, tägliche Sicherung und Updates direkt aus der App.",
    ],
  },
];
