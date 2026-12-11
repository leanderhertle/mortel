/** Beispieldaten nur für die Browser-Vorschau (npm run dev ohne Tauri). Nie in der echten App. */
import type { Db } from "./db";

const iso = (daysAgo: number, h = 10, m = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};
const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};

export async function seedDemo(db: Db) {
  const T = [
    ["Schnittstelle SF → proALPHA", "Schnittstellen", "in_arbeit", 1],
    ["Opportunity-Produkte", "Salesforce", "wartet", 2],
    ["Anleitung Stick Außendienst", "Doku", "in_arbeit", 6],
    ["Testsystem aufsetzen", "Salesforce", "in_arbeit", 12],
    ["Mailverteiler", "IT allgemein", "erledigt", 3],
    ["Profile & Berechtigungen Außendienst", "Salesforce", "erledigt", 9],
    ["Report Umsatz pro Region", "Salesforce", "offen", 4],
  ] as const;
  for (const [name, area, status, ago] of T) {
    await db.execute("INSERT INTO topics(name, area, status, created_at, last_activity, done_at) VALUES ($1,$2,$3,$4,$5,$6)", [
      name,
      area,
      status,
      iso(ago + 14),
      iso(ago, 16, 40),
      status === "erledigt" ? iso(ago, 15) : null,
    ]);
  }
  await db.execute("UPDATE topics SET is_win = 1, description = $1 WHERE id = 6", ["Außendienst-Profil komplett neu aufgebaut. Feldberechtigungen pro Rolle dokumentiert."]);
  await db.execute("UPDATE topics SET description = $1 WHERE id = 1", ["Angebote aus Salesforce werden per Middleware nach proALPHA übertragen. Ansprechpartner Einkauf: Herr Maier."]);
  for (const n of ["Andrea", "Herr Keppeler", "Tobias"]) await db.execute("INSERT INTO people(name) VALUES ($1)", [n]);

  const E: [string, string | null, number | null, number | null, number, number, string][] = [
    ["Thema angelegt nach Termin mit dem Einkauf", null, 1, null, 12, 9, "uebernommen"],
    ["mapping geprüft, feld lieferbedingung fehlt komplett", "Mapping geprüft. Das Feld Lieferbedingung fehlt komplett.", 1, null, 6, 11, "uebernommen"],
    ["angebote kommen doppelt an, vermutl triggert flow 2x", "Angebote kommen doppelt an. Vermutlich triggert der Flow zweimal.", 1, null, 1, 16, "uebernommen"],
    ["andrea fragt wie man opp produkte nachträglich ändert", "Andrea fragt, wie man Opportunity-Produkte nachträglich ändert.", 2, 1, 2, 9, "uebernommen"],
    ["keppeler braucht neuen rechner bis heute 11", null, null, null, 0, 8, "neu"],
    ["validierungsregel PLZ greift nicht bei Leads aus Webformular, bis freitag fixen", null, null, null, 0, 9, "vorschlag"],
  ];
  for (const [o, c, t, p, ago, h, st] of E) {
    await db.execute("INSERT INTO entries(original, clean, topic_id, person_id, ai_state, created_at) VALUES ($1,$2,$3,$4,$5,$6)", [o, c, t, p, st, iso(ago, h, 12)]);
  }
  await db.execute("UPDATE entries SET ai_suggestion = $1 WHERE id = 6", [
    JSON.stringify({
      topic_id: null,
      new_topic: "Validierung PLZ Web-to-Lead",
      area: "Salesforce",
      clean: "Die Validierungsregel für die PLZ greift nicht bei Leads aus dem Webformular. Bis Freitag beheben.",
      person: null,
      tasks: [{ title: "Validierungsregel PLZ für Web-to-Lead korrigieren", due: day(2), due_time: null }],
    }),
  ]);

  const K: [string, string | null, string | null, number | null, number | null, number][] = [
    ["Flow-Trigger prüfen", day(0), null, 1, null, 0],
    ["Lieferbedingung mappen", day(1), null, 1, null, 0],
    ["Rechner für Keppeler", day(0), "11:00", null, null, 0],
    ["Angebote doppelt bei SF → pa", day(-1), null, 1, null, 0],
    ["Doku Opportunity-Prozess schreiben", null, null, 2, null, 0],
  ];
  for (const [title, due, time, topic, done] of K) {
    await db.execute("INSERT INTO tasks(title, due, due_time, topic_id, done_at, created_at) VALUES ($1,$2,$3,$4,$5,$6)", [title, due, time, topic, done, iso(3)]);
  }
  const done = [
    "Flow Angebote repariert", "Profil Außendienst", "Feld Lieferbedingung angelegt", "Report Umsatz", "Validierung PLZ",
    "Seitenlayout Opportunity", "Mapping proALPHA", "Listenansicht Leads", "Benutzer angelegt: 3 Azubis", "Passwort-Reset Vertrieb",
    "Dublettenregel Accounts", "Sandbox aktualisiert", "Berechtigungssatz Export", "E-Mail-Vorlage Angebot", "Dashboard Vertrieb",
  ];
  for (let i = 0; i < 46; i++) {
    await db.execute("INSERT INTO tasks(title, topic_id, done_at, is_win, created_at) VALUES ($1,$2,$3,$4,$5)", [
      done[i % done.length],
      (i % 4) + 1,
      iso(34 - Math.floor(i * 0.72), 9 + (i % 8)),
      i === 20 || i === 38 ? 1 : 0,
      iso(36),
    ]);
  }
  await db.execute("UPDATE tasks SET title = 'Opportunity-Prozess komplett neu gebaut' WHERE id = (SELECT id FROM tasks WHERE is_win = 1 ORDER BY id LIMIT 1)");
  await db.execute("UPDATE tasks SET title = 'Schnittstelle zu proALPHA läuft wieder' WHERE id = (SELECT id FROM tasks WHERE is_win = 1 ORDER BY id DESC LIMIT 1)");

  // Wissen: eine offene Frage aus einer Aufgabe, zwei Antworten
  await db.execute("INSERT INTO topics(name, area, status, created_at, last_activity) VALUES ($1,$2,'in_arbeit',$3,$3)", [
    "Testrechner Konstruktion einrichten",
    "Hardware › PC-Installation",
    iso(1),
  ]);
  const tp = (await db.select<{ id: number }>("SELECT max(id) AS id FROM topics"))[0].id;
  await db.execute("INSERT INTO tasks(title, topic_id, due, created_at) VALUES ($1,$2,$3,$4)", ["Testrechner für Konstruktion mit Bildschirm aufbauen", tp, day(1), iso(1)]);
  const tk = (await db.select<{ id: number }>("SELECT max(id) AS id FROM tasks"))[0].id;
  await db.execute("INSERT INTO knowledge(question, why, area, topic_id, task_id, created_at) VALUES ($1,$2,$3,$4,$5,$6)", [
    "Was muss auf Konstruktions-PCs installiert werden?",
    "damit ich beim nächsten Konstruktions-PC die Installationsliste vorschlagen kann",
    "Hardware › PC-Installation",
    tp,
    tk,
    iso(0, 9),
  ]);
  await db.execute("INSERT INTO knowledge(question, area, created_at) VALUES ($1,$2,$3)", ["Wer gibt neue Salesforce-Lizenzen frei?", "Salesforce › Lizenzen", iso(0, 9)]);
  await db.execute("INSERT INTO knowledge(question, answer, area, status, source, created_at, answered_at) VALUES ($1,$2,$3,'beantwortet','ki',$4,$4)", [
    "Was gehört zur Einrichtung eines neuen Mitarbeiter-PCs?",
    "• Windows-Updates, BitLocker an\n• Office, Teams, Adobe Reader\n• Drucker 1. OG verbinden\n• Salesforce-Benutzer erst nach Freigabe vom Vertriebsleiter",
    "Hardware › PC-Installation",
    iso(3),
  ]);
  await db.execute("INSERT INTO knowledge(question, answer, area, status, source, created_at, answered_at) VALUES ($1,$2,$3,'beantwortet','selbst',$4,$4)", [
    "Deployments in Salesforce",
    "Immer erst in der Sandbox testen. Änderungssets am Donnerstag nach 16 Uhr einspielen, vorher Andrea Bescheid geben.",
    "Salesforce › Deployments",
    iso(5),
  ]);

  // Überblick: einige Phasen und eine Beispiel-Einschätzung
  await db.execute("UPDATE topics SET phase = 'wartet', blocker = 'Rückmeldung Herr Maier' WHERE id = 1");
  await db.execute("UPDATE topics SET phase = 'richtung' WHERE id = 2");
  await db.execute("UPDATE topics SET phase = 'idee' WHERE id = 7");
  await db.execute("INSERT INTO settings(key, value) VALUES ('lage', $1)", [
    JSON.stringify({
      at: iso(0, 9),
      focus: "Du hast vier Dinge in Umsetzung, das ist viel. Bei den Opportunity-Produkten fehlt die Entscheidung vom Vertrieb, bevor du weiterbauen kannst.",
      combos: [{ title: "Ein Salesforce-Deployment", topic_ids: [2, 4], why: "beides braucht die Sandbox, in einem Rutsch testen und einspielen" }],
      parallel: [{ text: "Testrechner Konstruktion: die CAD-Installation läuft lange, währenddessen kannst du am Report Umsatz pro Region weitermachen.", topic_ids: [7] }],
    }),
  ]);

  // Workbench-Baum
  const node = async (name: string, parent: number | null) => {
    await db.execute("INSERT INTO nodes(name, parent_id) VALUES ($1,$2)", [name, parent]);
    return (await db.select<{ id: number }>("SELECT max(id) AS id FROM nodes"))[0].id;
  };
  const sw = await node("Software", null);
  const inst = await node("Installation", null);
  const wa = await node("Wartung", null);
  await node("Update", null);
  const sf = await node("Salesforce", sw);
  const sff = await node("Features", sf);
  const sfw = await node("Wartung", sf);
  const pa = await node("proALPHA", sw);
  const pcs = await node("PCs", inst);
  await node("Server", wa);
  const place = (topicName: string, nodeId: number) => db.execute("UPDATE topics SET node_id = $1 WHERE name = $2", [nodeId, topicName]);
  await place("Opportunity-Produkte", sff);
  await place("Report Umsatz pro Region", sff);
  await place("Testsystem aufsetzen", sfw);
  await place("Schnittstelle SF → proALPHA", pa);
  await place("Testrechner Konstruktion einrichten", pcs);

  // Stadt-Builder: eine schon angefangene Stadt
  const now = iso(0);
  await db.execute("INSERT INTO city_ledger(delta, reason, at) VALUES (0, 'Start', $1)", [now]);
  const piece = (kind: string, i: number, j: number, stage = 4, topic: number | null = null, spent = 0) =>
    db.execute("INSERT OR IGNORE INTO city_pieces(kind, i, j, stage, topic_id, spent, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)", [kind, i, j, stage, topic, spent, now]);
  for (let k = 34; k <= 50; k++) {
    await piece("strasse", k, 40);
    await piece("strasse", 40, k);
    await piece("strasse", k, 46);
  }
  for (let k = 47; k <= 50; k++) await piece("strasse", 34, k);
  const P: [string, number, number, number, number | null, number][] = [
    ["hoch_1", 41, 39, 4, 1, 168],
    ["oeff2_0", 39, 39, 4, null, 120],
    ["haus_6", 41, 41, 3, 2, 70],
    ["feuerwache", 39, 41, 4, null, 90],
    ["oeff3_0", 42, 39, 4, 6, 200],
    ["haus_0", 43, 41, 4, null, 76],
    ["hoch_4", 44, 39, 2, 4, 140],
    ["haus_3", 39, 45, 4, 3, 76],
    ["park_teich", 41, 45, 4, null, 18],
    ["haus_1", 41, 47, 1, null, 28],
    ["haus_5", 36, 45, 4, null, 114],
    ["haus_2", 36, 47, 4, null, 95],
    ["park_spielplatz", 35, 47, 4, null, 15],
    ["oeff3_4", 45, 45, 4, null, 190],
    ["haus_4", 45, 47, 0, null, 25],
    ["platz", 38, 39, 4, null, 15],
    ["park_brunnen", 37, 41, 4, null, 15],
    ["landeplatz", 47, 39, 4, null, 60],
    ["wbaum4", 38, 43, 4, null, 2],
    ["wbaum2", 43, 43, 4, null, 2],
    ["wbaum9", 44, 43, 4, null, 2],
    ["bank", 42, 43, 4, null, 2],
    ["kraftwerk", 48, 47, 4, null, 100],
    ["oeff1_1", 46, 41, 4, null, 150],
    ["park_wiese", 38, 41, 4, null, 8],
    ["haus_9", 43, 47, 3, null, 120],
  ];
  for (const [k, i, j, st, t, sp] of P) await piece(k, i, j, st, t, sp);
}
