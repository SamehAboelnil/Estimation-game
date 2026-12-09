#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use game_core::{
    legacy::bid::Bid,
    card::Card,
    legacy::game::{GameState, NUM_PLAYERS},
};

/// Creates a new 4-player game with `player_name` as the human and 3 AI bots.
#[tauri::command]
fn new_game(player_name: String) -> GameState {
    let ids = vec![
        player_name,
        "Bot 1".to_string(),
        "Bot 2".to_string(),
        "Bot 3".to_string(),
    ];
    let mut state = GameState::new(ids, NUM_PLAYERS - 1);
    state.start_round();
    state
}

/// Places a bid for `player` and returns the updated game state.
#[tauri::command]
fn place_bid(mut state: GameState, player: usize, bid: Bid) -> Result<GameState, String> {
    state.place_bid(player, bid).map_err(|e| e.to_string())?;
    Ok(state)
}

/// Plays `card` for `player` and returns the updated game state.
#[tauri::command]
fn play_card(mut state: GameState, player: usize, card: Card) -> Result<GameState, String> {
    state.play_card(player, card).map_err(|e| e.to_string())?;
    Ok(state)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![new_game, place_bid, play_card])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
