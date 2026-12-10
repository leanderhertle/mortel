//! Aufrufe an die Gemini API. Der Schlüssel wird hier aus der
//! Anmeldeinformationsverwaltung gelesen und verlässt Rust nie.

use serde_json::{json, Value};

const BASE: &str = "https://generativelanguage.googleapis.com/v1beta";

fn key() -> Result<String, String> {
    crate::secrets::get("gemini_api_key")
        .filter(|k| !k.is_empty())
        .ok_or_else(|| "Kein Gemini-Schlüssel hinterlegt".to_string())
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(180))
        .build()
        .map_err(|e| e.to_string())
}

async fn read_error(resp: reqwest::Response) -> String {
    let status = resp.status();
    let body: Value = resp.json().await.unwrap_or(Value::Null);
    let msg = body["error"]["message"].as_str().unwrap_or("unbekannter Fehler");
    format!("Gemini antwortet mit {}: {}", status.as_u16(), msg)
}

/// Schickt einen Prompt an Gemini und gibt den Text der Antwort zurück.
/// `schema` (optional) erzwingt eine JSON-Antwort in dieser Form.
#[tauri::command]
pub async fn gemini_generate(
    model: String,
    system: String,
    prompt: String,
    schema: Option<Value>,
) -> Result<String, String> {
    let key = key()?;
    let mut config = json!({ "temperature": 0.2 });
    if let Some(s) = schema {
        config["responseMimeType"] = json!("application/json");
        config["responseSchema"] = s;
    }
    let body = json!({
        "systemInstruction": { "parts": [{ "text": system }] },
        "contents": [{ "role": "user", "parts": [{ "text": prompt }] }],
        "generationConfig": config,
    });
    let model = model.trim().trim_start_matches("models/");
    let resp = client()?
        .post(format!("{BASE}/models/{model}:generateContent"))
        .header("x-goog-api-key", key)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Gemini nicht erreichbar: {e}"))?;
    if !resp.status().is_success() {
        return Err(read_error(resp).await);
    }
    let v: Value = resp.json().await.map_err(|e| e.to_string())?;
    let text: String = v["candidates"][0]["content"]["parts"]
        .as_array()
        .map(|parts| {
            parts
                .iter()
                .filter(|p| !p["thought"].as_bool().unwrap_or(false))
                .filter_map(|p| p["text"].as_str())
                .collect::<Vec<_>>()
                .join("")
        })
        .unwrap_or_default();
    if text.is_empty() {
        return Err("Gemini hat keine Antwort geliefert".into());
    }
    Ok(text)
}

/// Liste der Modelle, die mit dem Schlüssel Text erzeugen können.
#[tauri::command]
pub async fn gemini_models() -> Result<Vec<String>, String> {
    let key = key()?;
    let resp = client()?
        .get(format!("{BASE}/models?pageSize=200"))
        .header("x-goog-api-key", key)
        .send()
        .await
        .map_err(|e| format!("Gemini nicht erreichbar: {e}"))?;
    if !resp.status().is_success() {
        return Err(read_error(resp).await);
    }
    let v: Value = resp.json().await.map_err(|e| e.to_string())?;
    let mut out: Vec<String> = v["models"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter(|m| {
            m["supportedGenerationMethods"]
                .as_array()
                .map(|a| a.iter().any(|x| x == "generateContent"))
                .unwrap_or(false)
        })
        .filter_map(|m| m["name"].as_str().map(|n| n.trim_start_matches("models/").to_string()))
        .filter(|n| n.contains("gemini"))
        .collect();
    out.sort();
    Ok(out)
}
