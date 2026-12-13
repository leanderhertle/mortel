# Mortel

Persönliches Aufgaben-, Logbuch- und Doku-Programm für Windows. Mörtel hält die Steine zusammen.

![Mortel: Heute](docs/screenshots/heute.webp)

- **Schnell notieren** per Tastenkürzel (Standard Alt+Leertaste, änderbar), überall in Windows.
- **Claude** sortiert Notizen in Themen und erkennt Aufgaben und Fristen. Der Originaltext bleibt immer erhalten, ohne Schlüssel oder offline geht alles auch von Hand.
- **Heute** mit Tagesplan, Vorschlägen zum Bestätigen und Tagesabschluss.
- **Workbench**: deine Arbeit als Baum auf einer unendlichen Fläche, dazu die Ansicht nach Frist.
- **Themen** mit Zeitleiste (= Doku), **Wissen**, **Logbuch**, **Suche** mit Strg+K.
- **Werkbericht** und **Stadt**: jede erledigte Aufgabe bringt Steine, damit baust du deine eigene Stadt.
- Import von Handoff-PDFs und dem Salesforce Audit Trail, Claude-Verbindung (MCP) für Claude Desktop.
- Tägliche Sicherung, Updates direkt aus der App.

## Bilder

Die Bilder zeigen ausgedachte Beispieldaten.

| Workbench | Themen |
| --- | --- |
| ![Workbench](docs/screenshots/workbench.webp) | ![Themen](docs/screenshots/themen.webp) |
| **Werkbericht** | **Stadt** |
| ![Werkbericht](docs/screenshots/werkbericht.webp) | ![Stadt](docs/screenshots/stadt.webp) |

<details>
<summary>Die Stadt bei Nacht</summary>

![Stadt bei Nacht](docs/screenshots/stadt-nacht.webp)

</details>

## Installieren

Unter [Releases](https://github.com/leanderhertle/mortel/releases/latest) die Datei `Mortel_x.y.z_x64-setup.exe` laden und starten.
Windows SmartScreen meldet „unbekannter Herausgeber“, weil die App nicht kostenpflichtig signiert ist: „Weitere Informationen“ → „Trotzdem ausführen“.

Daten liegen in `%APPDATA%\de.leanderhertle.mortel\` (Datenbank `mortel.db`, Ordner `Sicherungen`). Deinstallieren über Windows-Einstellungen → Apps, die Daten bleiben dabei erhalten.

## Entwickeln

```bash
npm install
npm run dev          # Oberfläche im Browser mit Beispieldaten (daraus stammen auch die Bilder)
npm run tauri dev    # echte App (braucht Rust)
```

Technik: Tauri 2, React, TypeScript, Tailwind, Radix/shadcn-Stil, cmdk, Sonner, NumberFlow, SQLite mit FTS5.

## Neue Version veröffentlichen

1. Version in `package.json` und `src-tauri/Cargo.toml` erhöhen, Eintrag in `src/changelog.ts` ergänzen, auf `main` pushen.
2. Auf GitHub unter **Actions → Release → Run workflow** starten.
3. Die Action baut den Installer, legt Tag und Release an. Installierte Apps finden das Update von selbst.

Die Updates sind signiert. Dafür braucht das Repo die Secrets `TAURI_SIGNING_PRIVATE_KEY` und `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

## Lizenz

MIT, siehe [LICENSE](LICENSE). Zur Herkunft der Stadtbilder siehe [public/city/HERKUNFT.md](public/city/HERKUNFT.md).
