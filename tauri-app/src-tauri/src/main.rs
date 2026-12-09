#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// Webview shell only (AD24). Offline play runs inside the webview (game-core as WASM in a Worker, AD6/AD35); no Rust commands.

fn main() {
    if let Err(e) = tauri::Builder::default().run(tauri::generate_context!()) {
        eprintln!("error while running tauri application: {e}");
    }
}
