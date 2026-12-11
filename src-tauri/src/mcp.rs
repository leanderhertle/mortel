//! Claude-Verbindung: ein kleiner MCP-Server (JSON-RPC über stdin/stdout).
//! Claude Desktop startet "Mortel.exe --mcp" und kann damit Mortels Daten lesen und eintragen.
//! Alles, was Claude anlegt oder ändert, landet in claude_log und lässt sich in Mortel rückgängig machen.
//! Löschen kann Claude nichts.

use serde_json::{json, Map, Value};
use sqlx::sqlite::{SqliteConnectOptions, SqlitePool, SqlitePoolOptions, SqliteRow};
use sqlx::Row;
use std::io::{BufRead, Write};
use std::path::PathBuf;
use std::time::Duration;

const SEP: &str = " › ";

fn db_path() -> PathBuf {
    if let Ok(p) = std::env::var("MORTEL_DB") {
        return PathBuf::from(p);
    }
    let id = "de.leanderhertle.mortel";
    #[cfg(target_os = "windows")]
    let base = std::env::var("APPDATA").map(PathBuf::from).unwrap_or_default();
    #[cfg(target_os = "macos")]
    let base = PathBuf::from(std::env::var("HOME").unwrap_or_default()).join("Library/Application Support");
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let base = std::env::var("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".config"));
    base.join(id).join("mortel.db")
}

struct Ctx {
    pool: SqlitePool,
    session: String,
}

type R<T> = Result<T, String>;
fn e<E: std::fmt::Display>(x: E) -> String {
    x.to_string()
}

pub fn serve() {
    tauri::async_runtime::block_on(async {
        let path = db_path();
        let stdin = std::io::stdin();
        let mut out = std::io::stdout();
        let ctx = if path.exists() {
            let opts = SqliteConnectOptions::new().filename(&path).busy_timeout(Duration::from_secs(15)).foreign_keys(true);
            match SqlitePoolOptions::new().max_connections(1).connect_with(opts).await {
                Ok(pool) => {
                    let session: String = sqlx::query_scalar("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')").fetch_one(&pool).await.unwrap_or_default();
                    let _ = sqlx::raw_sql(include_str!("../migrations/008_claude.sql")).execute(&pool).await;
                    Some(Ctx { pool, session })
                }
                Err(_) => None,
            }
        } else {
            None
        };
        for line in stdin.lock().lines() {
            let Ok(line) = line else { break };
            if line.trim().is_empty() {
                continue;
            }
            let Ok(msg) = serde_json::from_str::<Value>(&line) else { continue };
            let id = msg.get("id").cloned();
            let method = msg.get("method").and_then(|m| m.as_str()).unwrap_or("");
            let params = msg.get("params").cloned().unwrap_or(Value::Null);
            let res: Option<Result<Value, (i64, String)>> = match method {
                "initialize" => Some(Ok(json!({
                    "protocolVersion": params.get("protocolVersion").cloned().unwrap_or(json!("2025-06-18")),
                    "capabilities": { "tools": {} },
                    "serverInfo": { "name": "mortel", "version": env!("CARGO_PKG_VERSION") },
                    "instructions": INSTRUCTIONS,
                }))),
                "ping" => Some(Ok(json!({}))),
                "tools/list" => Some(Ok(json!({ "tools": tools() }))),
                "tools/call" => {
                    let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let args = params.get("arguments").cloned().unwrap_or(json!({}));
                    let r = match &ctx {
                        None => Err(format!("Mortels Datenbank wurde nicht gefunden ({}). Ist Mortel installiert und wurde es einmal gestartet?", path.display())),
                        Some(c) => call(c, &name, &args).await,
                    };
                    if let (Some(c), Ok(_)) = (&ctx, &r) {
                        bump(c).await;
                    }
                    Some(Ok(match r {
                        Ok(text) => json!({ "content": [{ "type": "text", "text": text }] }),
                        Err(msg) => json!({ "content": [{ "type": "text", "text": msg }], "isError": true }),
                    }))
                }
                _ if id.is_none() => None, // Benachrichtigungen brauchen keine Antwort
                _ => Some(Err((-32601, format!("Unbekannte Methode: {method}")))),
            };
            if let (Some(id), Some(r)) = (id, res) {
                let msg = match r {
                    Ok(v) => json!({ "jsonrpc": "2.0", "id": id, "result": v }),
                    Err((code, m)) => json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": m } }),
                };
                let _ = writeln!(out, "{msg}");
                let _ = out.flush();
            }
        }
    });
}

const INSTRUCTIONS: &str = "Mortel ist Leanders persönliche Aufgaben- und Doku-App (Salesforce-Admin). \
Aufbau: oben seine Stränge (legt nur er an), darunter Äste, an den Ästen hängen Themen, in den Themen Punkte (Aufgaben) und Doku-Notizen. \
Lies zuerst mortel_uebersicht. Ein Handoff bzw. Arbeitsstrang wird genau ein Thema. Trag mit mortel_thema_eintragen ein Thema samt allen Punkten in einem Aufruf ein. \
Erledigte Punkte mit realistischem Aufwand in Stunden eintragen (zählt für seinen Werkbericht). Kürzel wie AE2 ins Feld kuerzel. \
Offene Fragen und getroffene Entscheidungen gehören mit mortel_wissen in seinen Wissen-Bereich, nicht als Punkte ins Thema. Deutsch, kurz und klar.";

fn tools() -> Value {
    let punkt = json!({
        "type": "object",
        "properties": {
            "titel": { "type": "string", "description": "kurz, mit Verb, ohne Kürzel" },
            "kuerzel": { "type": "string", "description": "z. B. AE2, falls vorhanden" },
            "erledigt": { "type": "boolean" },
            "stunden": { "type": "number", "description": "Aufwand in Stunden (bei erledigten Punkten für den Werkbericht)" },
            "frist": { "type": "string", "description": "YYYY-MM-DD" },
            "datum": { "type": "string", "description": "wann erledigt bzw. angelegt, YYYY-MM-DD" },
            "notiz": { "type": "string", "description": "Details" },
            "erfolg": { "type": "boolean", "description": "großer Meilenstein" },
            "angefragt_von": { "type": "string", "description": "Wer das wollte (Name oder Abteilung), falls bekannt" }
        },
        "required": ["titel"]
    });
    json!([
        {
            "name": "mortel_uebersicht",
            "description": "Zeigt Leanders Baum: Stränge, Äste und die Themen daran mit Anzahl offener und erledigter Punkte, dazu Themen ohne Platz. Zuerst aufrufen.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "mortel_thema_lesen",
            "description": "Ein Thema mit Beschreibung, Pfad, allen Punkten (mit id) und den letzten Notizen.",
            "inputSchema": { "type": "object", "properties": { "thema": { "type": "string", "description": "Name oder id" } }, "required": ["thema"] }
        },
        {
            "name": "mortel_suchen",
            "description": "Volltextsuche über Themen, Punkte und Notizen.",
            "inputSchema": { "type": "object", "properties": { "text": { "type": "string" } }, "required": ["text"] }
        },
        {
            "name": "mortel_thema_eintragen",
            "description": "Legt ein Thema an oder ergänzt ein vorhandenes (gleicher Name). Hängt es unter den Pfad, schreibt Beschreibung und Doku-Notiz und trägt Punkte ein. Vorhandene Punkte (gleiches Kürzel oder gleicher Titel) werden aktualisiert statt doppelt angelegt.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string", "description": "Themenname, kurz" },
                    "pfad": { "type": "string", "description": "Ast, unter den das Thema gehört, z. B. 'Software › Salesforce › Angebote'. Muss mit einem vorhandenen Strang beginnen, fehlende Äste werden angelegt." },
                    "beschreibung": { "type": "string", "description": "Worum geht es, aktueller Stand (ersetzt die alte Beschreibung)" },
                    "status": { "type": "string", "enum": ["offen", "in_arbeit", "wartet", "erledigt"] },
                    "phase": { "type": "string", "enum": ["idee", "richtung", "umsetzung", "wartet"], "description": "idee = nur gedacht, richtung = Entscheidung fehlt, umsetzung = läuft, wartet = auf andere" },
                    "notiz": { "type": "string", "description": "Doku-Eintrag in der Zeitleiste des Themas (z. B. Zusammenfassung eines Handoffs)" },
                    "datum": { "type": "string", "description": "Stand-Datum YYYY-MM-DD für Notiz und Punkte" },
                    "punkte": { "type": "array", "items": punkt }
                },
                "required": ["name"]
            }
        },
        {
            "name": "mortel_punkt_aendern",
            "description": "Ändert einen Punkt per id: abhaken, Stunden, Frist, Titel, Notiz oder anderes Thema.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "integer" },
                    "erledigt": { "type": "boolean" },
                    "stunden": { "type": "number" },
                    "frist": { "type": "string", "description": "YYYY-MM-DD, leer = keine" },
                    "titel": { "type": "string" },
                    "notiz": { "type": "string" },
                    "thema": { "type": "string", "description": "Name oder id des neuen Themas" },
                    "angefragt_von": { "type": "string" }
                },
                "required": ["id"]
            }
        },
        {
            "name": "mortel_thema_verschieben",
            "description": "Hängt ein Thema unter einen anderen Ast (fehlende Äste werden angelegt).",
            "inputSchema": { "type": "object", "properties": { "thema": { "type": "string" }, "pfad": { "type": "string" } }, "required": ["thema", "pfad"] }
        },
        {
            "name": "mortel_ast_anlegen",
            "description": "Legt einen Ast-Pfad unter einem vorhandenen Strang an, z. B. 'Software › Salesforce › Rechte'.",
            "inputSchema": { "type": "object", "properties": { "pfad": { "type": "string" } }, "required": ["pfad"] }
        },
        {
            "name": "mortel_ast_aendern",
            "description": "Benennt einen Ast um und/oder hängt ihn unter einen anderen Ast. Stränge (oberste Ebene) kann nur Leander ändern.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "ast": { "type": "string", "description": "id oder Pfad des Asts, z. B. 'Software › Salesforce › Deploy'" },
                    "neuer_name": { "type": "string" },
                    "neuer_pfad": { "type": "string", "description": "Ast, unter den er wandern soll (beginnt mit einem Strang)" }
                },
                "required": ["ast"]
            }
        },
        {
            "name": "mortel_wissen",
            "description": "Legt Wissen an: eine offene Frage (ohne antwort) oder eine Entscheidung/Erkenntnis (mit antwort). Landet in Leanders Bereich 'Wissen'.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "frage": { "type": "string", "description": "Frage oder Stichwort, z. B. 'Wer bekommt Account-Engagement-Leads?'" },
                    "antwort": { "type": "string", "description": "Entscheidung bzw. Antwort, falls schon bekannt" },
                    "warum": { "type": "string", "description": "Hintergrund, warum das wichtig ist" },
                    "thema": { "type": "string", "description": "Name oder id des Themas" },
                    "kuerzel": { "type": "string", "description": "z. B. Q8" }
                },
                "required": ["frage"]
            }
        },
        {
            "name": "mortel_notiz",
            "description": "Schreibt eine Notiz ins Logbuch, optional an ein Thema.",
            "inputSchema": { "type": "object", "properties": { "text": { "type": "string" }, "thema": { "type": "string" } }, "required": ["text"] }
        }
    ])
}

async fn call(c: &Ctx, name: &str, a: &Value) -> R<String> {
    match name {
        "mortel_uebersicht" => overview(c).await,
        "mortel_thema_lesen" => read_topic(c, s(a, "thema").ok_or("thema fehlt")?).await,
        "mortel_suchen" => search(c, s(a, "text").ok_or("text fehlt")?).await,
        "mortel_thema_eintragen" => upsert_topic(c, a).await,
        "mortel_punkt_aendern" => update_task(c, a).await,
        "mortel_thema_verschieben" => {
            let tid = find_topic(c, s(a, "thema").ok_or("thema fehlt")?).await?.ok_or("Thema nicht gefunden")?;
            let nid = ensure_path(c, s(a, "pfad").ok_or("pfad fehlt")?).await?;
            set_topic_node(c, tid, nid).await?;
            Ok(format!("Thema {tid} hängt jetzt unter {}", path_of(c, nid).await?))
        }
        "mortel_ast_anlegen" => {
            let nid = ensure_path(c, s(a, "pfad").ok_or("pfad fehlt")?).await?;
            Ok(format!("Ast da: {} (id {nid})", path_of(c, nid).await?))
        }
        "mortel_ast_aendern" => change_node(c, a).await,
        "mortel_wissen" => add_knowledge(c, a).await,
        "mortel_notiz" => {
            let tid = match s(a, "thema") {
                Some(t) => Some(find_topic(c, t).await?.ok_or("Thema nicht gefunden")?),
                None => None,
            };
            let id = add_entry(c, s(a, "text").ok_or("text fehlt")?, tid, None).await?;
            Ok(format!("Notiz {id} im Logbuch"))
        }
        _ => Err(format!("Unbekanntes Werkzeug: {name}")),
    }
}

/* ---------- Hilfen ---------- */

fn s<'a>(a: &'a Value, k: &str) -> Option<&'a str> {
    a.get(k).and_then(|v| v.as_str()).map(|x| x.trim()).filter(|x| !x.is_empty())
}
fn day(a: &Value, k: &str) -> Option<String> {
    s(a, k).filter(|d| d.len() == 10 && d.as_bytes()[4] == b'-' && d.as_bytes()[7] == b'-').map(|d| d.to_string())
}
/// Tag als Zeitpunkt (12 Uhr UTC), sonst jetzt
fn at_sql(d: &Option<String>) -> String {
    match d {
        Some(d) => format!("{d}T12:00:00.000Z"),
        None => String::new(),
    }
}

async fn now(c: &Ctx) -> String {
    sqlx::query_scalar("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')").fetch_one(&c.pool).await.unwrap_or_default()
}

async fn bump(c: &Ctx) {
    let _ = sqlx::query("INSERT INTO settings(key, value) VALUES ('ext_rev', strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .execute(&c.pool)
        .await;
}

async fn log(c: &Ctx, action: &str, tbl: &str, id: i64, before: Option<Value>, summary: &str) {
    let _ = sqlx::query("INSERT INTO claude_log(session, action, tbl, row_id, before, summary) VALUES ($1,$2,$3,$4,$5,$6)")
        .bind(&c.session)
        .bind(action)
        .bind(tbl)
        .bind(id)
        .bind(before.map(|b| b.to_string()))
        .bind(summary)
        .execute(&c.pool)
        .await;
}

/// Alte Werte einer Zeile für die angegebenen Spalten (für Rückgängig)
async fn snapshot(c: &Ctx, tbl: &str, id: i64, cols: &[&str]) -> R<Value> {
    let sql = format!("SELECT {} FROM {tbl} WHERE id = $1", cols.join(", "));
    let row = sqlx::query(sqlx::AssertSqlSafe(sql)).bind(id).fetch_one(&c.pool).await.map_err(e)?;
    let mut m = Map::new();
    for (i, col) in cols.iter().enumerate() {
        let v: Value = if let Ok(x) = row.try_get::<Option<i64>, _>(i) {
            x.map(Value::from).unwrap_or(Value::Null)
        } else if let Ok(x) = row.try_get::<Option<f64>, _>(i) {
            x.map(Value::from).unwrap_or(Value::Null)
        } else {
            row.try_get::<Option<String>, _>(i).ok().flatten().map(Value::from).unwrap_or(Value::Null)
        };
        m.insert(col.to_string(), v);
    }
    Ok(Value::Object(m))
}

fn get_s(r: &SqliteRow, k: &str) -> String {
    r.try_get::<Option<String>, _>(k).ok().flatten().unwrap_or_default()
}
fn get_i(r: &SqliteRow, k: &str) -> i64 {
    r.try_get::<Option<i64>, _>(k).ok().flatten().unwrap_or(0)
}

async fn find_topic(c: &Ctx, t: &str) -> R<Option<i64>> {
    if let Ok(id) = t.parse::<i64>() {
        let r: Option<i64> = sqlx::query_scalar("SELECT id FROM topics WHERE id = $1").bind(id).fetch_optional(&c.pool).await.map_err(e)?;
        if r.is_some() {
            return Ok(r);
        }
    }
    sqlx::query_scalar("SELECT id FROM topics WHERE lower(name) = lower($1) ORDER BY id LIMIT 1").bind(t).fetch_optional(&c.pool).await.map_err(e)
}

async fn path_of(c: &Ctx, mut id: i64) -> R<String> {
    let mut parts = vec![];
    for _ in 0..20 {
        let r = sqlx::query("SELECT name, parent_id FROM nodes WHERE id = $1").bind(id).fetch_optional(&c.pool).await.map_err(e)?;
        let Some(r) = r else { break };
        parts.insert(0, get_s(&r, "name"));
        match r.try_get::<Option<i64>, _>("parent_id").ok().flatten() {
            Some(p) => id = p,
            None => break,
        }
    }
    Ok(parts.join(SEP))
}

/// Pfad "Strang › Ast › Ast" finden oder (unter einem vorhandenen Strang) anlegen
async fn ensure_path(c: &Ctx, path: &str) -> R<i64> {
    let parts: Vec<String> = path.split(['›', '>', '/']).map(|p| p.trim().to_string()).filter(|p| !p.is_empty()).collect();
    if parts.is_empty() {
        return Err("Leerer Pfad".into());
    }
    let strand: Option<i64> = sqlx::query_scalar("SELECT id FROM nodes WHERE parent_id IS NULL AND lower(name) = lower($1)")
        .bind(&parts[0])
        .fetch_optional(&c.pool)
        .await
        .map_err(e)?;
    let Some(mut cur) = strand else {
        let names: Vec<String> = sqlx::query_scalar("SELECT name FROM nodes WHERE parent_id IS NULL ORDER BY sort, name").fetch_all(&c.pool).await.map_err(e)?;
        return Err(format!(
            "Den Strang '{}' gibt es nicht. Stränge legt nur Leander an. Vorhanden: {}",
            parts[0],
            if names.is_empty() { "keine".into() } else { names.join(", ") }
        ));
    };
    for p in &parts[1..] {
        let ex: Option<i64> = sqlx::query_scalar("SELECT id FROM nodes WHERE parent_id = $1 AND lower(name) = lower($2)").bind(cur).bind(p).fetch_optional(&c.pool).await.map_err(e)?;
        cur = match ex {
            Some(id) => id,
            None => {
                let ts = now(c).await;
                let id = sqlx::query("INSERT INTO nodes(name, parent_id, sort, created_at) VALUES ($1, $2, (SELECT coalesce(max(sort),0)+1 FROM nodes WHERE parent_id = $2), $3)")
                    .bind(p)
                    .bind(cur)
                    .bind(ts)
                    .execute(&c.pool)
                    .await
                    .map_err(e)?
                    .last_insert_rowid();
                log(c, "neu", "nodes", id, None, &format!("Ast {p}")).await;
                id
            }
        };
    }
    Ok(cur)
}

async fn set_topic_node(c: &Ctx, tid: i64, nid: i64) -> R<()> {
    let before = snapshot(c, "topics", tid, &["node_id", "area", "wb_dx", "wb_dy"]).await?;
    if before.get("node_id").and_then(|v| v.as_i64()) == Some(nid) {
        return Ok(());
    }
    let area = path_of(c, nid).await?;
    sqlx::query("UPDATE topics SET node_id = $1, area = $2, wb_dx = 0, wb_dy = 0 WHERE id = $3").bind(nid).bind(area).bind(tid).execute(&c.pool).await.map_err(e)?;
    log(c, "geaendert", "topics", tid, Some(before), "Thema einsortiert").await;
    Ok(())
}

async fn add_entry(c: &Ctx, text: &str, topic: Option<i64>, at: Option<String>) -> R<i64> {
    let ts = match at {
        Some(a) if !a.is_empty() => a,
        _ => now(c).await,
    };
    let id = sqlx::query("INSERT INTO entries(original, topic_id, source, ai_state, created_at) VALUES ($1, $2, 'claude', 'uebernommen', $3)")
        .bind(text)
        .bind(topic)
        .bind(ts)
        .execute(&c.pool)
        .await
        .map_err(e)?
        .last_insert_rowid();
    log(c, "neu", "entries", id, None, "Notiz").await;
    Ok(id)
}

/* ---------- Werkzeuge ---------- */

async fn overview(c: &Ctx) -> R<String> {
    let nodes = sqlx::query("SELECT id, name, parent_id FROM nodes ORDER BY sort, name").fetch_all(&c.pool).await.map_err(e)?;
    let tops = sqlx::query(
        "SELECT t.id, t.name, t.node_id, t.status, \
         (SELECT count(*) FROM tasks k WHERE k.topic_id = t.id AND k.done_at IS NULL) AS open, \
         (SELECT count(*) FROM tasks k WHERE k.topic_id = t.id AND k.done_at IS NOT NULL) AS done \
         FROM topics t ORDER BY t.name",
    )
    .fetch_all(&c.pool)
    .await
    .map_err(e)?;
    let mut out = String::new();
    if nodes.is_empty() {
        out.push_str("Noch keine Stränge. Leander muss in der Workbench zuerst Stränge anlegen.\n");
    }
    fn walk(out: &mut String, nodes: &[SqliteRow], tops: &[SqliteRow], parent: Option<i64>, depth: usize) {
        for n in nodes.iter().filter(|n| n.try_get::<Option<i64>, _>("parent_id").ok().flatten() == parent) {
            let id = get_i(n, "id");
            out.push_str(&format!("{}{} [Ast {id}]\n", "  ".repeat(depth), get_s(n, "name")));
            for t in tops.iter().filter(|t| t.try_get::<Option<i64>, _>("node_id").ok().flatten() == Some(id)) {
                out.push_str(&format!(
                    "{}- {} [Thema {}] {} offen, {} erledigt{}\n",
                    "  ".repeat(depth + 1),
                    get_s(t, "name"),
                    get_i(t, "id"),
                    get_i(t, "open"),
                    get_i(t, "done"),
                    if get_s(t, "status") == "erledigt" { " (abgeschlossen)" } else { "" }
                ));
            }
            walk(out, nodes, tops, Some(id), depth + 1);
        }
    }
    walk(&mut out, &nodes, &tops, None, 0);
    let ids: Vec<i64> = nodes.iter().map(|n| get_i(n, "id")).collect();
    let loose: Vec<String> = tops
        .iter()
        .filter(|t| t.try_get::<Option<i64>, _>("node_id").ok().flatten().map(|n| !ids.contains(&n)).unwrap_or(true))
        .map(|t| format!("- {} [Thema {}] {} offen", get_s(t, "name"), get_i(t, "id"), get_i(t, "open")))
        .collect();
    if !loose.is_empty() {
        out.push_str(&format!("\nNoch ohne Platz im Baum ({}):\n{}\n", loose.len(), loose.join("\n")));
    }
    Ok(out)
}

async fn read_topic(c: &Ctx, t: &str) -> R<String> {
    let id = find_topic(c, t).await?.ok_or("Thema nicht gefunden")?;
    let r = sqlx::query("SELECT name, status, phase, description, node_id, blocker FROM topics WHERE id = $1").bind(id).fetch_one(&c.pool).await.map_err(e)?;
    let path = match r.try_get::<Option<i64>, _>("node_id").ok().flatten() {
        Some(n) => path_of(c, n).await?,
        None => "ohne Platz".into(),
    };
    let mut out = format!(
        "Thema {id}: {}\nPfad: {path}\nStatus: {} · Phase: {}\n",
        get_s(&r, "name"),
        get_s(&r, "status"),
        if get_s(&r, "phase").is_empty() { "-".into() } else { get_s(&r, "phase") }
    );
    let d = get_s(&r, "description");
    if !d.is_empty() {
        out.push_str(&format!("Beschreibung: {d}\n"));
    }
    let ks = sqlx::query("SELECT id, title, done_at, due, effort_hours FROM tasks WHERE topic_id = $1 ORDER BY done_at IS NOT NULL, coalesce(due, '9999'), id").bind(id).fetch_all(&c.pool).await.map_err(e)?;
    out.push_str(&format!("\nPunkte ({}):\n", ks.len()));
    for k in &ks {
        let done = !get_s(k, "done_at").is_empty();
        let h: Option<f64> = k.try_get::<Option<f64>, _>("effort_hours").ok().flatten();
        out.push_str(&format!(
            "[{}] #{} {}{}{}\n",
            if done { "x" } else { " " },
            get_i(k, "id"),
            get_s(k, "title"),
            if get_s(k, "due").is_empty() { String::new() } else { format!(" (Frist {})", get_s(k, "due")) },
            h.map(|h| format!(" ({h} Std.)")).unwrap_or_default()
        ));
    }
    let es = sqlx::query("SELECT created_at, coalesce(clean, original) AS t FROM entries WHERE topic_id = $1 ORDER BY created_at DESC LIMIT 5").bind(id).fetch_all(&c.pool).await.map_err(e)?;
    if !es.is_empty() {
        out.push_str("\nLetzte Notizen:\n");
        for n in &es {
            let t: String = get_s(n, "t").chars().take(400).collect();
            out.push_str(&format!("{}: {}\n", &get_s(n, "created_at")[..10.min(get_s(n, "created_at").len())], t.replace('\n', " ")));
        }
    }
    Ok(out)
}

async fn search(c: &Ctx, text: &str) -> R<String> {
    let q: Vec<String> = text.split_whitespace().map(|w| format!("\"{}\"*", w.replace('"', ""))).collect();
    if q.is_empty() {
        return Ok("Leere Suche".into());
    }
    let rows = sqlx::query("SELECT kind, ref_id, snippet(search, 3, '', '', '…', 14) AS snip, title FROM search WHERE search MATCH $1 LIMIT 25")
        .bind(q.join(" "))
        .fetch_all(&c.pool)
        .await
        .map_err(e)?;
    if rows.is_empty() {
        return Ok("Nichts gefunden.".into());
    }
    Ok(rows
        .iter()
        .map(|r| {
            let kind = match get_s(r, "kind").as_str() {
                "topic" => "Thema",
                "task" => "Punkt",
                "entry" => "Notiz",
                "knowledge" => "Wissen",
                k => k,
            }
            .to_string();
            format!("{kind} {}: {} {}", get_i(r, "ref_id"), get_s(r, "title"), get_s(r, "snip").replace('\n', " "))
        })
        .collect::<Vec<_>>()
        .join("\n"))
}

async fn upsert_topic(c: &Ctx, a: &Value) -> R<String> {
    let name = s(a, "name").ok_or("name fehlt")?;
    let date = day(a, "datum");
    let mut report = vec![];
    let tid = match find_topic(c, name).await? {
        Some(id) => {
            report.push(format!("Thema '{name}' (id {id}) ergänzt"));
            id
        }
        None => {
            let ts = if date.is_some() { at_sql(&date) } else { now(c).await };
            let id = sqlx::query("INSERT INTO topics(name, status, created_at, last_activity) VALUES ($1, 'in_arbeit', $2, $2)")
                .bind(name)
                .bind(ts)
                .execute(&c.pool)
                .await
                .map_err(e)?
                .last_insert_rowid();
            log(c, "neu", "topics", id, None, &format!("Thema {name}")).await;
            report.push(format!("Thema '{name}' (id {id}) neu angelegt"));
            id
        }
    };
    if let Some(p) = s(a, "pfad") {
        let nid = ensure_path(c, p).await?;
        set_topic_node(c, tid, nid).await?;
        report.push(format!("hängt unter {}", path_of(c, nid).await?));
    }
    // Felder des Themas
    let mut sets: Vec<(&str, Value)> = vec![];
    if let Some(d) = s(a, "beschreibung") {
        sets.push(("description", json!(d)));
    }
    if let Some(st) = s(a, "status").filter(|x| ["offen", "in_arbeit", "wartet", "erledigt"].contains(x)) {
        sets.push(("status", json!(st)));
    }
    if let Some(ph) = s(a, "phase").filter(|x| ["idee", "richtung", "umsetzung", "wartet"].contains(x)) {
        sets.push(("phase", json!(ph)));
    }
    if !sets.is_empty() {
        let mut cols: Vec<&str> = sets.iter().map(|x| x.0).collect();
        cols.push("done_at");
        let before = snapshot(c, "topics", tid, &cols).await?;
        for (col, v) in &sets {
            sqlx::query(sqlx::AssertSqlSafe(format!("UPDATE topics SET {col} = $1 WHERE id = $2"))).bind(v.as_str()).bind(tid).execute(&c.pool).await.map_err(e)?;
        }
        if let Some((_, st)) = sets.iter().find(|x| x.0 == "status") {
            if st == "erledigt" {
                sqlx::query("UPDATE topics SET done_at = coalesce(done_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE id = $1").bind(tid).execute(&c.pool).await.map_err(e)?;
            } else {
                sqlx::query("UPDATE topics SET done_at = NULL WHERE id = $1").bind(tid).execute(&c.pool).await.map_err(e)?;
            }
        }
        log(c, "geaendert", "topics", tid, Some(before), "Thema geändert").await;
    }
    if let Some(n) = s(a, "notiz") {
        add_entry(c, n, Some(tid), if date.is_some() { Some(at_sql(&date)) } else { None }).await?;
        report.push("Doku-Notiz eingetragen".into());
    }
    // Punkte
    let (mut neu, mut upd, mut done) = (0, 0, 0);
    if let Some(ps) = a.get("punkte").and_then(|v| v.as_array()) {
        for p in ps {
            let Some(title) = s(p, "titel") else { continue };
            let code = s(p, "kuerzel");
            let full = match code {
                Some(k) if !title.starts_with(k) => format!("{k}: {title}"),
                _ => title.to_string(),
            };
            let pdate = day(p, "datum").or_else(|| date.clone());
            let erledigt = p.get("erledigt").and_then(|v| v.as_bool());
            let hours = p.get("stunden").and_then(|v| v.as_f64()).filter(|h| *h > 0.0);
            // vorhandener Punkt: gleiches Kürzel vorne oder gleicher Titel
            let ex: Option<i64> = match code {
                Some(k) => sqlx::query_scalar("SELECT id FROM tasks WHERE topic_id = $1 AND (title = $2 OR title LIKE $3 OR title LIKE $4) ORDER BY id LIMIT 1")
                    .bind(tid)
                    .bind(k)
                    .bind(format!("{k}:%"))
                    .bind(format!("{k} %"))
                    .fetch_optional(&c.pool)
                    .await
                    .map_err(e)?,
                None => sqlx::query_scalar("SELECT id FROM tasks WHERE topic_id = $1 AND lower(title) = lower($2) ORDER BY id LIMIT 1")
                    .bind(tid)
                    .bind(&full)
                    .fetch_optional(&c.pool)
                    .await
                    .map_err(e)?,
            };
            match ex {
                Some(id) => {
                    let before = snapshot(c, "tasks", id, &["done_at", "effort_hours", "due", "notes", "person_id"]).await?;
                    let was_done = !before.get("done_at").map(|v| v.is_null()).unwrap_or(true);
                    let mut changed = false;
                    if erledigt == Some(true) && !was_done {
                        let at = if pdate.is_some() { at_sql(&pdate) } else { now(c).await };
                        sqlx::query("UPDATE tasks SET done_at = $1 WHERE id = $2").bind(at).bind(id).execute(&c.pool).await.map_err(e)?;
                        done += 1;
                        changed = true;
                    } else if erledigt == Some(false) && was_done {
                        sqlx::query("UPDATE tasks SET done_at = NULL WHERE id = $1").bind(id).execute(&c.pool).await.map_err(e)?;
                        changed = true;
                    }
                    if let Some(h) = hours {
                        sqlx::query("UPDATE tasks SET effort_hours = $1 WHERE id = $2").bind(h).bind(id).execute(&c.pool).await.map_err(e)?;
                        changed = true;
                    }
                    if let Some(f) = day(p, "frist") {
                        sqlx::query("UPDATE tasks SET due = $1 WHERE id = $2").bind(f).bind(id).execute(&c.pool).await.map_err(e)?;
                        changed = true;
                    }
                    if let Some(n) = s(p, "notiz") {
                        sqlx::query("UPDATE tasks SET notes = $1 WHERE id = $2").bind(n).bind(id).execute(&c.pool).await.map_err(e)?;
                        changed = true;
                    }
                    if let Some(n) = s(p, "angefragt_von") {
                        let pid = person_id(c, n).await?;
                        sqlx::query("UPDATE tasks SET person_id = $1 WHERE id = $2").bind(pid).bind(id).execute(&c.pool).await.map_err(e)?;
                        changed = true;
                    }
                    if changed {
                        log(c, "geaendert", "tasks", id, Some(before), &full).await;
                        upd += 1;
                    }
                }
                None => {
                    let created = if pdate.is_some() { at_sql(&pdate) } else { now(c).await };
                    let done_at = if erledigt == Some(true) { Some(created.clone()) } else { None };
                    let person = match s(p, "angefragt_von") {
                        Some(n) => Some(person_id(c, n).await?),
                        None => None,
                    };
                    let id = sqlx::query("INSERT INTO tasks(title, notes, due, done_at, topic_id, is_win, effort_hours, created_at, source_key, person_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)")
                        .bind(&full)
                        .bind(s(p, "notiz"))
                        .bind(day(p, "frist"))
                        .bind(&done_at)
                        .bind(tid)
                        .bind(if p.get("erfolg").and_then(|v| v.as_bool()) == Some(true) { 1 } else { 0 })
                        .bind(hours)
                        .bind(&created)
                        .bind(format!("claude:{tid}:{}", code.map(|k| k.to_lowercase()).unwrap_or_else(|| full.to_lowercase())))
                        .bind(person)
                        .execute(&c.pool)
                        .await
                        .map_err(e)?
                        .last_insert_rowid();
                    log(c, "neu", "tasks", id, None, &full).await;
                    neu += 1;
                    if done_at.is_some() {
                        done += 1;
                    }
                }
            }
        }
    }
    if neu + upd > 0 {
        report.push(format!("{neu} Punkte neu, {upd} aktualisiert, davon {done} erledigt"));
    }
    sqlx::query("UPDATE topics SET last_activity = max(last_activity, strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE id = $1").bind(tid).execute(&c.pool).await.map_err(e)?;
    Ok(report.join(". "))
}

async fn update_task(c: &Ctx, a: &Value) -> R<String> {
    let id = a.get("id").and_then(|v| v.as_i64()).ok_or("id fehlt")?;
    let before = snapshot(c, "tasks", id, &["title", "notes", "due", "done_at", "effort_hours", "topic_id", "person_id"]).await.map_err(|_| format!("Punkt {id} nicht gefunden"))?;
    let mut parts = vec![];
    if let Some(d) = a.get("erledigt").and_then(|v| v.as_bool()) {
        if d {
            sqlx::query("UPDATE tasks SET done_at = coalesce(done_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE id = $1").bind(id).execute(&c.pool).await.map_err(e)?;
            parts.push("abgehakt");
        } else {
            sqlx::query("UPDATE tasks SET done_at = NULL WHERE id = $1").bind(id).execute(&c.pool).await.map_err(e)?;
            parts.push("wieder offen");
        }
    }
    if let Some(h) = a.get("stunden").and_then(|v| v.as_f64()) {
        sqlx::query("UPDATE tasks SET effort_hours = $1 WHERE id = $2").bind(if h > 0.0 { Some(h) } else { None }).bind(id).execute(&c.pool).await.map_err(e)?;
        parts.push("Stunden");
    }
    if a.get("frist").is_some() {
        sqlx::query("UPDATE tasks SET due = $1 WHERE id = $2").bind(day(a, "frist")).bind(id).execute(&c.pool).await.map_err(e)?;
        parts.push("Frist");
    }
    if let Some(t) = s(a, "titel") {
        sqlx::query("UPDATE tasks SET title = $1 WHERE id = $2").bind(t).bind(id).execute(&c.pool).await.map_err(e)?;
        parts.push("Titel");
    }
    if let Some(n) = s(a, "notiz") {
        sqlx::query("UPDATE tasks SET notes = $1 WHERE id = $2").bind(n).bind(id).execute(&c.pool).await.map_err(e)?;
        parts.push("Notiz");
    }
    if let Some(t) = s(a, "thema") {
        let tid = find_topic(c, t).await?.ok_or("Thema nicht gefunden")?;
        sqlx::query("UPDATE tasks SET topic_id = $1 WHERE id = $2").bind(tid).bind(id).execute(&c.pool).await.map_err(e)?;
        parts.push("Thema");
    }
    if let Some(n) = s(a, "angefragt_von") {
        let pid = person_id(c, n).await?;
        sqlx::query("UPDATE tasks SET person_id = $1 WHERE id = $2").bind(pid).bind(id).execute(&c.pool).await.map_err(e)?;
        parts.push("Angefragt von");
    }
    if parts.is_empty() {
        return Ok("Nichts geändert".into());
    }
    let title = before.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string();
    log(c, "geaendert", "tasks", id, Some(before), &title).await;
    Ok(format!("Punkt {id} geändert: {}", parts.join(", ")))
}

async fn person_id(c: &Ctx, name: &str) -> R<i64> {
    if let Some(id) = sqlx::query_scalar::<_, i64>("SELECT id FROM people WHERE name = $1 COLLATE NOCASE").bind(name).fetch_optional(&c.pool).await.map_err(e)? {
        return Ok(id);
    }
    let ts = now(c).await;
    let id = sqlx::query("INSERT INTO people(name, created_at) VALUES ($1, $2)").bind(name).bind(ts).execute(&c.pool).await.map_err(e)?.last_insert_rowid();
    log(c, "neu", "people", id, None, &format!("Person {name}")).await;
    Ok(id)
}

/// Ast per id oder Pfad finden
async fn find_node(c: &Ctx, x: &str) -> R<i64> {
    if let Ok(id) = x.parse::<i64>() {
        if sqlx::query_scalar::<_, i64>("SELECT id FROM nodes WHERE id = $1").bind(id).fetch_optional(&c.pool).await.map_err(e)?.is_some() {
            return Ok(id);
        }
    }
    let parts: Vec<String> = x.split(['›', '>', '/']).map(|p| p.trim().to_string()).filter(|p| !p.is_empty()).collect();
    let mut cur: Option<i64> = None;
    for p in &parts {
        let id: Option<i64> = match cur {
            None => sqlx::query_scalar("SELECT id FROM nodes WHERE parent_id IS NULL AND lower(name) = lower($1)").bind(p).fetch_optional(&c.pool).await.map_err(e)?,
            Some(pid) => sqlx::query_scalar("SELECT id FROM nodes WHERE parent_id = $1 AND lower(name) = lower($2)").bind(pid).bind(p).fetch_optional(&c.pool).await.map_err(e)?,
        };
        cur = Some(id.ok_or_else(|| format!("Ast '{p}' in '{x}' nicht gefunden"))?);
    }
    cur.ok_or_else(|| "Ast nicht gefunden".to_string())
}

/// topics.area (Pfad als Text) nach Änderungen am Baum nachziehen
async fn sync_areas(c: &Ctx) -> R<()> {
    let rows = sqlx::query("SELECT id, node_id FROM topics WHERE node_id IS NOT NULL").fetch_all(&c.pool).await.map_err(e)?;
    for r in rows {
        let p = path_of(c, get_i(&r, "node_id")).await?;
        sqlx::query("UPDATE topics SET area = $1 WHERE id = $2 AND coalesce(area, '') <> $1").bind(p).bind(get_i(&r, "id")).execute(&c.pool).await.map_err(e)?;
    }
    Ok(())
}

async fn change_node(c: &Ctx, a: &Value) -> R<String> {
    let id = find_node(c, s(a, "ast").ok_or("ast fehlt")?).await?;
    let before = snapshot(c, "nodes", id, &["name", "parent_id", "dx", "dy"]).await?;
    if before.get("parent_id").map(|v| v.is_null()).unwrap_or(true) {
        return Err("Das ist ein Strang. Stränge ändert nur Leander.".into());
    }
    let mut parts = vec![];
    if let Some(n) = s(a, "neuer_name") {
        sqlx::query("UPDATE nodes SET name = $1 WHERE id = $2").bind(n).bind(id).execute(&c.pool).await.map_err(e)?;
        parts.push("umbenannt");
    }
    if let Some(p) = s(a, "neuer_pfad") {
        let parent = ensure_path(c, p).await?;
        // nicht unter sich selbst hängen
        let mut x = Some(parent);
        while let Some(cur) = x {
            if cur == id {
                return Err("Ein Ast kann nicht unter sich selbst hängen.".into());
            }
            x = sqlx::query_scalar::<_, Option<i64>>("SELECT parent_id FROM nodes WHERE id = $1").bind(cur).fetch_optional(&c.pool).await.map_err(e)?.flatten();
        }
        sqlx::query("UPDATE nodes SET parent_id = $1, dx = 0, dy = 0 WHERE id = $2").bind(parent).bind(id).execute(&c.pool).await.map_err(e)?;
        parts.push("verschoben");
    }
    if parts.is_empty() {
        return Ok("Nichts geändert".into());
    }
    log(c, "geaendert", "nodes", id, Some(before), "Ast geändert").await;
    sync_areas(c).await?;
    Ok(format!("Ast {} jetzt: {}", parts.join(" und "), path_of(c, id).await?))
}

async fn add_knowledge(c: &Ctx, a: &Value) -> R<String> {
    let q = s(a, "frage").ok_or("frage fehlt")?;
    let q = match s(a, "kuerzel") {
        Some(k) if !q.starts_with(k) => format!("{k}: {q}"),
        _ => q.to_string(),
    };
    let tid = match s(a, "thema") {
        Some(t) => find_topic(c, t).await?,
        None => None,
    };
    let ex: Option<i64> = sqlx::query_scalar("SELECT id FROM knowledge WHERE lower(question) = lower($1)").bind(&q).fetch_optional(&c.pool).await.map_err(e)?;
    let answer = s(a, "antwort");
    let ts = now(c).await;
    if let Some(id) = ex {
        if let Some(ans) = answer {
            let before = snapshot(c, "knowledge", id, &["answer", "status", "answered_at"]).await?;
            sqlx::query("UPDATE knowledge SET answer = $1, status = 'beantwortet', answered_at = $2 WHERE id = $3").bind(ans).bind(&ts).bind(id).execute(&c.pool).await.map_err(e)?;
            log(c, "geaendert", "knowledge", id, Some(before), &q).await;
            return Ok(format!("Wissen {id} beantwortet"));
        }
        return Ok(format!("Gibt es schon (Wissen {id})"));
    }
    let area = match tid {
        Some(t) => sqlx::query_scalar::<_, Option<String>>("SELECT area FROM topics WHERE id = $1").bind(t).fetch_optional(&c.pool).await.map_err(e)?.flatten(),
        None => None,
    };
    let id = sqlx::query("INSERT INTO knowledge(question, answer, why, area, topic_id, status, source, created_at, answered_at) VALUES ($1,$2,$3,$4,$5,$6,'claude',$7,$8)")
        .bind(&q)
        .bind(answer)
        .bind(s(a, "warum"))
        .bind(area)
        .bind(tid)
        .bind(if answer.is_some() { "beantwortet" } else { "offen" })
        .bind(&ts)
        .bind(if answer.is_some() { Some(ts.clone()) } else { None })
        .execute(&c.pool)
        .await
        .map_err(e)?
        .last_insert_rowid();
    log(c, "neu", "knowledge", id, None, &q).await;
    Ok(format!("Wissen {id} angelegt ({})", if answer.is_some() { "Entscheidung" } else { "offene Frage" }))
}

/* ---------- Claude Desktop einrichten ---------- */

/// Mögliche Orte der Claude-Desktop-Konfiguration (normale Installation und Microsoft-Store-Version)
fn claude_configs() -> Vec<PathBuf> {
    let mut v = vec![];
    #[cfg(target_os = "windows")]
    {
        if let Ok(a) = std::env::var("APPDATA") {
            v.push(PathBuf::from(a).join("Claude").join("claude_desktop_config.json"));
        }
        if let Ok(l) = std::env::var("LOCALAPPDATA") {
            if let Ok(rd) = std::fs::read_dir(PathBuf::from(l).join("Packages")) {
                for d in rd.flatten() {
                    if d.file_name().to_string_lossy().starts_with("Claude_") {
                        v.push(d.path().join("LocalCache").join("Roaming").join("Claude").join("claude_desktop_config.json"));
                    }
                }
            }
        }
    }
    #[cfg(target_os = "macos")]
    v.push(PathBuf::from(std::env::var("HOME").unwrap_or_default()).join("Library/Application Support/Claude/claude_desktop_config.json"));
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    v.push(PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".config/Claude/claude_desktop_config.json"));
    v
}

/// Claude Desktop startet eine Kopie von Mortel. So bleibt die eigentliche mortel.exe frei und Updates klappen,
/// auch wenn Claude Desktop gerade läuft.
fn mcp_exe() -> PathBuf {
    let name = if cfg!(windows) { "mortel-claude.exe" } else { "mortel-claude" };
    db_path().parent().map(|d| d.join("claude")).unwrap_or_default().join(name)
}

/// Kopie auf den Stand der installierten Version bringen (wenn sie gerade läuft, klappt es beim nächsten Start)
pub fn refresh_mcp_copy() -> Result<PathBuf, String> {
    let src = std::env::current_exe().map_err(e)?;
    let dst = mcp_exe();
    let same = match (std::fs::metadata(&src), std::fs::metadata(&dst)) {
        (Ok(a), Ok(b)) => a.len() == b.len() && a.modified().ok() <= b.modified().ok(),
        _ => false,
    };
    if !same {
        if let Some(d) = dst.parent() {
            std::fs::create_dir_all(d).map_err(e)?;
        }
        if let Err(x) = std::fs::copy(&src, &dst) {
            if !dst.exists() {
                return Err(format!("Konnte {} nicht anlegen: {x}", dst.display()));
            }
        }
    }
    Ok(dst)
}

fn server_entry() -> Result<Value, String> {
    let exe = mcp_exe();
    Ok(json!({ "command": exe.to_string_lossy(), "args": ["--mcp"] }))
}

#[derive(serde::Serialize)]
pub struct ClaudeStatus {
    /// Claude Desktop scheint installiert (Konfigurationsordner gefunden)
    pub installed: bool,
    /// Mortel ist in mindestens einer Konfiguration eingetragen (mit dem aktuellen Programmpfad)
    pub connected: bool,
    paths: Vec<String>,
    snippet: String,
}

#[tauri::command]
pub fn claude_status() -> Result<ClaudeStatus, String> {
    let entry = server_entry()?;
    let mut installed = false;
    let mut connected = false;
    let mut paths = vec![];
    for p in claude_configs() {
        if p.parent().map(|d| d.exists()).unwrap_or(false) {
            installed = true;
            paths.push(p.to_string_lossy().to_string());
            if let Ok(t) = std::fs::read_to_string(&p) {
                if let Ok(v) = serde_json::from_str::<Value>(&t) {
                    if v.pointer("/mcpServers/mortel") == Some(&entry) {
                        connected = true;
                    }
                }
            }
        }
    }
    let snippet = serde_json::to_string_pretty(&json!({ "mcpServers": { "mortel": entry } })).map_err(e)?;
    Ok(ClaudeStatus { installed, connected, paths, snippet })
}

/// Trägt Mortel in die Claude-Desktop-Konfiguration ein (vorher Sicherung). Andere Einträge bleiben.
#[tauri::command]
pub fn claude_connect(remove: bool) -> Result<usize, String> {
    if !remove {
        refresh_mcp_copy()?;
    }
    let entry = server_entry()?;
    let mut n = 0;
    for p in claude_configs() {
        let Some(dir) = p.parent() else { continue };
        if !dir.exists() {
            continue;
        }
        let mut v: Value = match std::fs::read_to_string(&p) {
            Ok(t) if !t.trim().is_empty() => {
                let _ = std::fs::write(p.with_extension("json.vor-mortel"), &t);
                serde_json::from_str(&t).map_err(|x| format!("{} ist kein gültiges JSON: {x}", p.display()))?
            }
            _ => json!({}),
        };
        if !v.is_object() {
            v = json!({});
        }
        let obj = v.as_object_mut().unwrap();
        let servers = obj.entry("mcpServers").or_insert_with(|| json!({}));
        if !servers.is_object() {
            *servers = json!({});
        }
        let sm = servers.as_object_mut().unwrap();
        if remove {
            sm.remove("mortel");
        } else {
            sm.insert("mortel".into(), entry.clone());
        }
        std::fs::write(&p, serde_json::to_string_pretty(&v).map_err(e)?).map_err(e)?;
        n += 1;
    }
    if n == 0 {
        return Err("Claude Desktop wurde auf diesem Rechner nicht gefunden.".into());
    }
    Ok(n)
}
