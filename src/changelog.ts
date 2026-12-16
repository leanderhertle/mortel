/** "Was ist neu" – neueste Version oben. Wird nach einem Update einmal angezeigt. */
export const CHANGELOG: { version: string; date: string; items: string[] }[] = [
  {
    version: "0.13.2",
    date: "2026-12-16",
    items: [
      "Heute: Statt der Zeitachse gibt es jetzt eine Wand mit Zetteln für den Tag. Mit „+ Zettel“ oder Doppelklick auf die Wand kommt ein neuer dazu, die Zettel lassen sich frei verschieben.",
      "An einen Zettel hängst du über „+ Aufgabe“ offene Aufgaben oder legst gleich eine neue an. Abhaken erledigt die Aufgabe wirklich.",
      "Was heute fällig ist, steht auf einem eigenen gelben Zettel. Die Zettel halten einen Neustart aus, um Mitternacht ist die Wand wieder leer.",
    ],
  },
  {
    version: "0.13.1",
    date: "2026-12-14",
    items: [
      "Workbench: Fährst du über einen Strang oder Ast, wächst rechts eine zweite Plus-Lasche heraus. Ein Klick öffnet ein kleines Fenster für eine neue Aufgabe oder einen neuen Ast darunter.",
      "Für eine neue Aufgabe reicht der Name, eine Frist ist optional. Danach geht rechts gleich die Detailspalte auf.",
    ],
  },
  {
    version: "0.13.0",
    date: "2026-12-11",
    items: [
      "Neu: die Stadt baust du jetzt selbst. Eigener Bereich „Stadt“ in der Seitenleiste. Jede erledigte Aufgabe bringt Steine, mehr Aufwand bringt mehr. Alles bisher Erledigte ist schon gutgeschrieben.",
      "Im Baukasten unten gibt es Häuser, Hochhäuser, öffentliche Gebäude, Parks, Straßen, Natur, Äcker und Deko. Neue Gebäude starten als Baustelle und lassen sich in 5 Stufen ausbauen. Größere Gebäude werden frei, wenn du insgesamt genug Steine verdient hast.",
      "Gebäude anklicken: ausbauen, drehen, verschieben (kostenlos), abreißen (halbe Steine zurück) oder einem Thema widmen. Hat das Thema offene Aufgaben, dreht sich ein Kran, bei Überfälligem fährt die Feuerwehr hin.",
      "Der Werkbericht zeigt ein kleines Bild deiner Stadt. Rundherum wachsen Wald, Wiesen, Blumen und Höfe mit Äckern von selbst.",
      "KI: Mortel nutzt jetzt Claude statt Gemini. Schlüssel unter Einstellungen → KI eintragen (von platform.claude.com, Guthaben nötig).",
      "Workbench: Stränge und Äste bekommen über ⋯ → Farbe eine farbige Umrandung. Alle Linien sind weich geschwungen, die Plus-Lasche ist flach und breit.",
      "Kalender unten links: Fristen als Punkte (Liste beim Drüberfahren), heute farbig, Wochenende grau, Feiertage blau. Bundesland unter Einstellungen → Allgemein.",
      "Lange Einträge im Themen-Verlauf sind eingeklappt, mit „Ganzen Eintrag zeigen“.",
    ],
  },
  {
    version: "0.12.0",
    date: "2026-12-11",
    items: [
      "Claude-Verbindung: Claude Desktop kann direkt in Mortel lesen und eintragen. Einrichten unter Einstellungen → Claude-Verbindung, danach Claude Desktop einmal neu starten.",
      "Claude legt Themen mit Doku und Punkten an, hakt Erledigtes mit Stunden ab, ordnet Äste unter deinen Strängen, trägt offene Fragen und Entscheidungen ins Wissen und merkt sich, wer etwas angefragt hat. Löschen und Stränge anlegen kann Claude nicht.",
      "Oben rechts siehst du, wenn Claude gerade in Mortel arbeitet. Jede Sitzung von Claude lässt sich in den Einstellungen mit einem Klick rückgängig machen.",
      "Einstellungen → Daten: „Mortel zurücksetzen“ für einen sauberen Neuanfang. Vorher wird gesichert, deine Stränge können bleiben.",
    ],
  },
  {
    version: "0.11.0",
    date: "2026-12-11",
    items: [
      "Strang-Ansicht: Doppelklick auf einen Ast (oder Klick auf einen Strang oben) zeigt ihn als ruhige Übersicht. Oben Pfad, Zahlen und ein Balken, wie viel geschafft ist, darunter je Unterast die Themen als Karten.",
      "Auf den Karten stehen die nächsten offenen Punkte zum direkten Abhaken. Ein Klick auf eine Karte öffnet die Details, Esc oder „Workbench“ führt zurück zum Baum.",
      "Umbenennen eines Asts geht jetzt über das Menü ⋯ am Kästchen.",
      "Lange Themennamen im Auswahlfeld einer Aufgabe werden sauber abgeschnitten, statt aus dem Feld zu laufen.",
    ],
  },
  {
    version: "0.10.1",
    date: "2026-12-11",
    items: [
      "Workbench: Beim Loslassen springt eine Kachel nicht mehr kurz an ihren alten Platz zurück.",
      "Mehrere Themen auswählen: Strg oder Umschalt gedrückt halten und anklicken, oder mit gedrückter Umschalttaste einen Rahmen über die freie Fläche ziehen.",
      "Ausgewählte Themen ziehst du zusammen auf einen Ast. Oder du klickst „Neuer Ast daraus“, dann kommen sie in einen neuen Unterast, den du gleich benennst.",
      "Oben links in der Detailspalte gibt es ein Icon zum Einklappen. Esc klappt sie auch ein.",
      "Handoff-Import: Punkte mit nur einem Buchstaben im Kürzel (z. B. T37, L1) landen nicht mehr im falschen Thema.",
    ],
  },
  {
    version: "0.10.0",
    date: "2026-12-11",
    items: [
      "Handoff-Import neu: Jeder Handoff wird genau ein Thema. Die offenen Punkte (AE2, Checkboxen, Offen-Listen) hängen als Aufgaben darunter, der ganze Handoff kommt als Doku ans Thema.",
      "Punkte mit Kürzel aus der Gesamt-Übersicht landen beim passenden Strang, z. B. OL6 bei den Opportunity-Listen. Doppelte Punkte werden zusammengelegt.",
      "Vor dem Import siehst du alle erkannten Handoffs. Haken weg heißt: gehört zum Handoff darüber.",
      "Geht auch ohne Gemini. Mit Gemini gibt es pro Thema eine kurze Zusammenfassung und die erledigte Arbeit mit Aufwand für den Werkbericht.",
      "„Früheren Handoff-Import ersetzen“ räumt die alten, wild aufgeteilten Themen aus dem letzten Import weg. Danach sortiert Gemini die neuen Themen in deine Workbench ein.",
      "Neben PDF geht jetzt auch eine Text- oder Markdown-Datei.",
    ],
  },
  {
    version: "0.9.1",
    date: "2026-12-10",
    items: [
      "Workbench: Jede Kachel lässt sich frei verschieben. Ein Ast nimmt alles mit, was an ihm hängt, die Linien laufen mit.",
      "Lässt du eine Kachel auf einem anderen Kasten los, hängt sie dort ein. Sonst bleibt sie einfach da liegen, wo du sie hinziehst.",
      "„Ordnen“ setzt alle verschobenen Kacheln wieder ordentlich an ihren Platz.",
      "Die Lasche mit dem Plus wächst jetzt mit flachen, weichen Flanken aus dem Kästchen.",
    ],
  },
  {
    version: "0.9.0",
    date: "2026-12-10",
    items: [
      "Neues Logo: das Mauer-M mit Kelle.",
      "Aufgaben heißt jetzt Workbench und ist ein Baum auf einer unendlichen Fläche: ziehen zum Verschieben, Mausrad zum Zoomen, „Alles zeigen“.",
      "Oben legst du deine Stränge fest. „Mit Gemini einsortieren“ hängt deine Themen darunter, neue Notizen landen automatisch im Baum.",
      "Fahr über ein Kästchen: unten wächst eine Lasche mit Plus. Klicken klappt auf oder zu, gedrückt halten und auf ein anderes Kästchen ziehen verbindet es.",
      "Themen und Äste ziehst du einfach auf einen anderen Ast. Mortel merkt sich, wohin du Dinge schiebst, und sortiert beim nächsten Mal so ein.",
      "Doppelklick benennt um, das kleine Menü am Kästchen legt Unteräste an oder löscht.",
    ],
  },
  {
    version: "0.8.0",
    date: "2026-12-10",
    items: [
      "Die dunkle Fensterleiste ist weg. Mortel geht bis an den oberen Rand, oben rechts nur Minimieren, Maximieren, Schließen. Ziehen am oberen Rand verschiebt das Fenster.",
      "Heute: „Dein Tag“ als Zeitleiste. „Tag vorschlagen“ plant deine Aufgaben ein (mit Gemini klüger, ohne Schlüssel einfach Fälliges zuerst). Blöcke verschieben, länger ziehen, abhaken, Termine eintragen.",
      "Was von selbst läuft (Installation, Import), landet rechts in der Spur „nebenher“, mit Hinweis, was du währenddessen machen kannst.",
      "Aufgaben: neuer „Überblick“. Jedes Thema als kleine Karte in Idee, Richtung fehlt, In Umsetzung oder Wartet. Karten per Ziehen umsortieren, Filter nach Hauptordner.",
      "„Lage einschätzen“: Gemini ordnet alle Themen ein, sagt worauf etwas wartet, was zusammenpasst und was nebenher geht.",
      "Das Logbuch steht in der Seitenleiste jetzt unten.",
    ],
  },
  {
    version: "0.7.0",
    date: "2026-12-10",
    items: [
      "Neu: „Wissen“ in der Seitenleiste. Mortel stellt dir Fragen, deren Antwort künftig Arbeit spart, z. B. „Was muss auf Konstruktions-PCs installiert werden?“. Beantworten, wenn du Zeit hast.",
      "Was du beantwortest, nutzt Gemini beim Einsortieren: es schlägt passende Teilaufgaben vor und schreibt „Pass auf: …“ in die Notizen des Themas.",
      "Fragen kommen beim Einsortieren neuer Notizen oder auf Knopfdruck: „Fragen aus meinen Aufgaben sammeln“.",
      "Strg+K: Mortel fragen. Ganze Fragen wie „Was muss ich in SF noch machen?“ beantwortet Mortel aus deinen Aufgaben, Notizen und deinem Wissen.",
      "Die Suche findet jetzt auch etwas, wenn du ganze Sätze eintippst.",
    ],
  },
  {
    version: "0.6.0",
    date: "2026-12-10",
    items: [
      "Gemini baut dir eine Ordnerstruktur: Hauptordner › Unterordner › Thema › Aufgaben, z. B. Hardware › PC-Installation › „PC vorbereiten C. Becker“.",
      "Was Gemini aus deiner Notiz erfährt, landet als Stichpunkte in den Notizen des Themas, dazu ein kurzer Tipp, was vermutlich noch dazugehört.",
      "Im Vorschlag siehst und änderst du Ordner und Notizen, bevor du übernimmst.",
      "Neu unter Aufgaben: „Ordner mit KI aufräumen“ sortiert deine vorhandenen Themen einmal in Ordner. Mit Rückgängig.",
    ],
  },
  {
    version: "0.5.2",
    date: "2026-12-10",
    items: [
      "Aufgaben „Nach Themen“: Bereiche als Äste, jedes Thema als Kachel mit Fortschritt, nächster Aufgabe und Frist. Ein Klick klappt die Aufgaben auf.",
      "„Als Nächstes“ oben zeigt dir drei Aufgaben, mit denen du anfangen kannst: erst Fälliges, dann je ein Schritt aus deinen zuletzt bewegten Themen.",
      "Die alte Liste gibt es weiter unter „Nach Frist“.",
      "Themennamen mit „�“ aus dem ersten Audit-Import werden repariert (z. B. „Änderungssets“).",
    ],
  },
  {
    version: "0.5.1",
    date: "2026-12-10",
    items: [
      "Handoff-Import erkennt mehr Überschriften: auch „Stand: 5. Dezember 2026“, Datum ohne Jahr oder „Stand:“ in einer eigenen Zeile.",
      "Beim Handoff-Import kannst du dir jetzt die Liste der erkannten Handoffs anzeigen lassen, um zu sehen, ob einer fehlt.",
    ],
  },
  {
    version: "0.5.0",
    date: "2026-12-10",
    items: [
      "Deine Stadt lebt: Der Werkbericht zeigt jetzt eine bunte Stadt von schräg oben, mit Straßen, Laternen, Hecken, Bäumen, Leuten und Autos. Ziehen zum Verschieben, Mausrad zum Zoomen.",
      "Je mehr Aufwand ein Thema hat, desto größer das Gebäude: Wohnhaus, öffentliches Gebäude (Schule, Kino, Hotel, Rathaus …) oder Hochhaus. Solange noch Aufgaben offen sind, sieht man es in Bauphasen wachsen: Baugrube, Rohbau, Mauern, Gerüst, fertig.",
      "Ist etwas überfällig, brennt es auf dem Dach und die Feuerwehr rückt aus. Polizei wächst mit Benutzern und Rechten, das Kraftwerk mit Flows und Schnittstellen, die Post sammelt Briefe von Leuten, denen du geholfen hast.",
      "Tag und Nacht richten sich nach der echten Uhrzeit. Nachts leuchten die Fenster, oben rechts kannst du umschalten.",
    ],
  },
  {
    version: "0.4.0",
    date: "2026-12-10",
    items: [
      "Der Werkbericht ist jetzt eine kleine Stadt: Jedes Thema ist ein Gebäude, jede erledigte Sache ein Fenster. Je mehr Arbeit, desto höher das Haus.",
      "Große Erfolge leuchten in deiner Farbe und bekommen eine Fahne auf dem Dach. Klick auf ein Haus öffnet das Thema.",
    ],
  },
  {
    version: "0.3.1",
    date: "2026-12-10",
    items: [
      "Handoff-Import erkennt jeden Handoff an seiner Überschrift („Stand TT.MM.JJJJ“) und wertet ihn einzeln aus. Dadurch geht keiner mehr verloren.",
      "Drei Handoffs werden gleichzeitig ausgewertet, das geht schneller.",
    ],
  },
  {
    version: "0.3.0",
    date: "2026-12-10",
    items: [
      "Claude-Handoffs aus einer PDF einlesen: Gemini macht daraus Themen mit Doku, erledigte Arbeit mit geschätztem Aufwand und offene Punkte.",
      "Offene Punkte (z. B. AE2), die in einem späteren Handoff erledigt sind, werden automatisch abgehakt.",
      "Jede Aufgabe kann einen Aufwand in Stunden haben. Der Werkbericht rechnet damit statt mit dem Pauschalwert.",
      "Bei einer erledigten Aufgabe siehst du, was am selben Tag im Salesforce-Setup geändert wurde.",
    ],
  },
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
