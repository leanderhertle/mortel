// Kein Konsolenfenster unter Windows im Release-Build
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // "mortel --mcp": Claude-Verbindung über stdin/stdout statt Fenster
    if std::env::args().any(|a| a == "--mcp") {
        mortel_lib::mcp::serve();
        return;
    }
    mortel_lib::run()
}
