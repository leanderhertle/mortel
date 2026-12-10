# Mortel

Persönliches Aufgaben-, Logbuch- und Doku-Programm für Windows. Mörtel hält die Steine zusammen.

- **Schnell notieren** per Tastenkürzel (Standard Alt+Leertaste, änderbar), überall in Windows.
- **Gemini** sortiert Notizen in Themen und erkennt Aufgaben und Fristen. Der Originaltext bleibt immer erhalten, ohne Schlüssel oder offline geht alles auch von Hand.
- **Heute**: Fälliges, Vorschläge zum Bestätigen, liegengebliebene Themen als Klebezettel.
- **Themen** mit Zeitleiste (= Doku), **Aufgaben**, **Logbuch**, **Suche** mit Strg+K.
- **Werkbericht**: jede erledigte Sache ist ein Stein in deiner Mauer.
- Tagesabschluss, tägliche Sicherung, Updates direkt aus der App.

## Installieren

Unter [Releases](https://github.com/leanderhertle/mortel/releases/latest) die Datei `Mortel_x.y.z_x64-setup.exe` laden und starten.
Windows SmartScreen meldet „unbekannter Herausgeber“, weil die App nicht kostenpflichtig signiert ist: „Weitere Informationen“ → „Trotzdem ausführen“.

Daten liegen in `%APPDATA%\de.leanderhertle.mortel\` (Datenbank `mortel.db`, Ordner `Sicherungen`). Deinstallieren über Windows-Einstellungen → Apps, die Daten bleiben dabei erhalten.

## Entwickeln

```bash
npm install
npm run dev          # Oberfläche im Browser mit Beispieldaten
npm run tauri dev    # echte App (braucht Rust)
```

Technik: Tauri 2, React, TypeScript, Tailwind, Radix/shadcn-Stil, cmdk, Sonner, NumberFlow, SQLite mit FTS5.

## Neue Version veröffentlichen

1. Version in `package.json` und `src-tauri/Cargo.toml` erhöhen, Eintrag in `src/changelog.ts` ergänzen.
2. Tag setzen und pushen: `git tag v0.2.0 && git push origin v0.2.0`.
3. GitHub Actions baut den Installer und veröffentlicht das Release. Installierte Apps finden das Update von selbst.

Die Updates sind signiert. Dafür braucht das Repo die Secrets `TAURI_SIGNING_PRIVATE_KEY` und `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

## Lizenz

MIT, siehe [LICENSE](LICENSE). Zur Herkunft der Stadtbilder siehe [public/city/HERKUNFT.md](public/city/HERKUNFT.md).
