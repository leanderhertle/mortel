//! Geheimnisse (z. B. Claude-API-Schlüssel) liegen in der Windows-Anmeldeinformationsverwaltung,
//! nie in der Datenbank und nie im Klartext auf der Platte.

const SERVICE: &str = "Mortel";

fn entry(name: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, name).map_err(|e| e.to_string())
}

pub fn get(name: &str) -> Option<String> {
    entry(name).ok()?.get_password().ok()
}

#[tauri::command]
pub fn secret_set(name: String, value: String) -> Result<(), String> {
    entry(&name)?.set_password(value.trim()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn secret_exists(name: String) -> bool {
    get(&name).map(|v| !v.is_empty()).unwrap_or(false)
}

#[tauri::command]
pub fn secret_delete(name: String) -> Result<(), String> {
    match entry(&name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
