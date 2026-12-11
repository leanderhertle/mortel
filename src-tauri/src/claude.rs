//! Aufrufe an die Claude API (Anthropic). Der Schlüssel wird hier aus der
//! Anmeldeinformationsverwaltung gelesen und verlässt Rust nie.

use serde_json::{json, Value};

const BASE: &str = "https://api.anthropic.com/v1";
const VERSION: &str = "2026-10-21";
const FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";

fn key() -> Result<String, String> {
    crate::secrets::get("anthropic_api_key")
        .filter(|k| !k.is_empty())
        .ok_or_else(|| "Kein Claude-Schlüssel hinterlegt".to_string())
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())
}

async fn read_error(resp: reqwest::Response) -> String {
    let status = resp.status();
    let body: Value = resp.json().await.unwrap_or(Value::Null);
    let msg = body["error"]["message"].as_str().unwrap_or("unbekannter Fehler");
    match status.as_u16() {
        401 => "Claude lehnt den Schlüssel ab (401). Bitte in Einstellungen → KI neu eintragen.".into(),
        429 => format!("Claude ist gerade ausgelastet oder das Limit ist erreicht (429): {msg}"),
        529 => "Claude ist gerade überlastet (529). Später nochmal.".into(),
        s => format!("Claude antwortet mit {s}: {msg}"),
    }
}

/// Schickt einen Prompt an Claude und gibt den Text der Antwort zurück.
/// `schema` (optional, JSON Schema) erzwingt eine JSON-Antwort in dieser Form.
/// `effort`: low | medium | high (Standard medium).
#[tauri::command]
pub async fn claude_generate(
    model: String,
    system: String,
    prompt: String,
    schema: Option<Value>,
    effort: Option<String>,
) -> Result<String, String> {
    let key = key()?;
    let model = model.trim().to_string();
    let mut output = json!({ "effort": effort.unwrap_or_else(|| "medium".into()) });
    if let Some(s) = schema {
        output["format"] = json!({ "type": "json_schema", "schema": s });
    }
    let mut body = json!({
        "model": model,
        "max_tokens": 32000,
        "system": system,
        "messages": [{ "role": "user", "content": prompt }],
        "output_config": output,
    });
    // Haiku hat keinen serverseitigen Ersatz bei Ablehnungen, die anderen schon
    let fallback = !model.contains("haiku");
    if fallback {
        body["fallbacks"] = json!("default");
    }
    let mut req = client()?
        .post(format!("{BASE}/messages"))
        .header("x-api-key", key)
        .header("anthropic-version", VERSION)
        .json(&body);
    if fallback {
        req = req.header("anthropic-beta", FALLBACK_BETA);
    }
    let resp = req.send().await.map_err(|e| format!("Claude nicht erreichbar: {e}"))?;
    if !resp.status().is_success() {
        return Err(read_error(resp).await);
    }
    let v: Value = resp.json().await.map_err(|e| e.to_string())?;
    match v["stop_reason"].as_str() {
        Some("refusal") => return Err("Claude hat diese Anfrage abgelehnt".into()),
        Some("max_tokens") => return Err("Claudes Antwort war zu lang und wurde abgeschnitten".into()),
        _ => {}
    }
    let text: String = v["content"]
        .as_array()
        .map(|blocks| {
            blocks
                .iter()
                .filter(|b| b["type"] == "text")
                .filter_map(|b| b["text"].as_str())
                .collect::<Vec<_>>()
                .join("")
        })
        .unwrap_or_default();
    if text.trim().is_empty() {
        return Err("Claude hat keine Antwort geliefert".into());
    }
    Ok(text)
}

/// Liste der Claude-Modelle, die der Schlüssel nutzen darf.
#[tauri::command]
pub async fn claude_models() -> Result<Vec<String>, String> {
    let key = key()?;
    let resp = client()?
        .get(format!("{BASE}/models?limit=100"))
        .header("x-api-key", key)
        .header("anthropic-version", VERSION)
        .send()
        .await
        .map_err(|e| format!("Claude nicht erreichbar: {e}"))?;
    if !resp.status().is_success() {
        return Err(read_error(resp).await);
    }
    let v: Value = resp.json().await.map_err(|e| e.to_string())?;
    Ok(v["data"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|m| m["id"].as_str().map(String::from))
        .collect())
}
