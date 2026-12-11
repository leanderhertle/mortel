mod claude;
pub mod mcp;
mod secrets;

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent,
};
use tauri_plugin_sql::{Migration, MigrationKind};

/// Ob das Schließen des Hauptfensters die App nur in den Infobereich legt.
static CLOSE_TO_TRAY: AtomicBool = AtomicBool::new(true);
/// Wird gesetzt, wenn wirklich beendet werden soll (Tray > Beenden).
static QUITTING: AtomicBool = AtomicBool::new(false);

pub const DB_URL: &str = "sqlite:mortel.db";

fn migrations() -> Vec<Migration> {
    vec![Migration {
        version: 1,
        description: "grundschema",
        sql: include_str!("../migrations/001_init.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 2,
        description: "import_herkunft",
        sql: include_str!("../migrations/002_import.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 3,
        description: "aufwand",
        sql: include_str!("../migrations/003_effort.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 4,
        description: "wissen",
        sql: include_str!("../migrations/004_knowledge.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 5,
        description: "tagesplan_phasen",
        sql: include_str!("../migrations/005_plan.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 6,
        description: "workbench",
        sql: include_str!("../migrations/006_workbench.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 7,
        description: "workbench_positionen",
        sql: include_str!("../migrations/007_positions.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 8,
        description: "claude_verbindung",
        sql: include_str!("../migrations/008_claude.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 9,
        description: "workbench_farben",
        sql: include_str!("../migrations/009_colors.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 10,
        description: "stadt_builder",
        sql: include_str!("../migrations/010_city.sql"),
        kind: MigrationKind::Up,
    }]
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn open_capture(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("capture") {
        let _ = w.center();
        let _ = w.show();
        let _ = w.set_focus();
        let _ = w.emit("capture://opened", ());
    }
}

#[tauri::command]
fn show_capture(app: AppHandle) {
    open_capture(&app);
}

#[tauri::command]
fn hide_capture(app: AppHandle) {
    if let Some(w) = app.get_webview_window("capture") {
        let _ = w.hide();
    }
}

#[tauri::command]
fn show_main_window(app: AppHandle) {
    show_main(&app);
}

#[tauri::command]
fn set_close_to_tray(enabled: bool) {
    CLOSE_TO_TRAY.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn data_dir(app: AppHandle) -> Result<String, String> {
    app.path()
        .app_config_dir()
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

/// Ordner für automatische Sicherungen anlegen, alte Sicherungen (über `keep`) entfernen.
#[tauri::command]
fn backup_dir(app: AppHandle, keep: usize) -> Result<String, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("Sicherungen");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut files: Vec<_> = std::fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.extension().map(|x| x == "db").unwrap_or(false))
        .collect();
    files.sort();
    if files.len() > keep {
        for old in &files[..files.len() - keep] {
            let _ = std::fs::remove_file(old);
        }
    }
    Ok(dir.to_string_lossy().to_string())
}

/// Datei an einen vom Nutzer gewählten Ort schreiben (Export).
#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(path, contents).map_err(|e| e.to_string())
}

/// Existiert die Datei schon? (Sicherung heute schon gemacht)
#[tauri::command]
fn file_exists(path: String) -> bool {
    std::path::Path::new(&path).exists()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Kopie für die Claude-Verbindung aktuell halten, falls eingerichtet
    std::thread::spawn(|| {
        if mcp::claude_status().map(|s| s.connected).unwrap_or(false) {
            let _ = mcp::refresh_mcp_copy();
        }
    });
    tauri::Builder::default()
        // Zweiter Start öffnet einfach das vorhandene Fenster
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app);
        }))
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DB_URL, migrations())
                .build(),
        )
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .invoke_handler(tauri::generate_handler![
            show_capture,
            hide_capture,
            show_main_window,
            set_close_to_tray,
            data_dir,
            backup_dir,
            write_text_file,
            file_exists,
            secrets::secret_set,
            secrets::secret_exists,
            secrets::secret_delete,
            claude::claude_generate,
            mcp::claude_status,
            mcp::claude_connect,
            claude::claude_models,
        ])
        .setup(|app| {
            // Infobereich (Tray)
            let open = MenuItem::with_id(app, "open", "Mortel öffnen", true, None::<&str>)?;
            let capture = MenuItem::with_id(app, "capture", "Schnell notieren", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Beenden", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &capture, &quit])?;
            TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Mortel")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main(app),
                    "capture" => open_capture(app),
                    "quit" => {
                        QUITTING.store(true, Ordering::Relaxed);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            // Mit Windows gestartet? Dann versteckt im Infobereich bleiben.
            let hidden = std::env::args().any(|a| a == "--hidden");
            if !hidden {
                show_main(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                match window.label() {
                    "capture" => {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                    "main" => {
                        if CLOSE_TO_TRAY.load(Ordering::Relaxed) && !QUITTING.load(Ordering::Relaxed) {
                            api.prevent_close();
                            let _ = window.hide();
                        } else {
                            window.app_handle().exit(0);
                        }
                    }
                    _ => {}
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("Mortel konnte nicht gestartet werden");
}
