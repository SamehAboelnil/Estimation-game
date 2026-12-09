#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// Webview shell only (AD24). TODO(M5): offline play via game-core compiled to WASM (AD6).

fn main() {
    if let Err(e) = tauri::Builder::default().run(tauri::generate_context!()) {
        eprintln!("error while running tauri application: {e}");
    }
}
