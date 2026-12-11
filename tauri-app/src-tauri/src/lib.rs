//! Webview shell only (AD24). Offline play runs inside the webview (game-core as WASM in a Worker,
//! AD6/AD35); there are no Rust commands.

/// Starts the Tauri app. Desktop calls this from `main`; mobile uses it as the entry point.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if let Err(e) = tauri::Builder::default().run(tauri::generate_context!()) {
        eprintln!("error while running tauri application: {e}");
    }
}
