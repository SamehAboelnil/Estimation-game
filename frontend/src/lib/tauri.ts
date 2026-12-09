// Offline (Tauri) game bridge. The Tauri shell is webview-only since M3 (AD24).
// TODO(M5): offline play via game-core compiled to WASM (AD6). Until then every call rejects.

import type { Bid, Card, GameState } from '../types/game'

const OFFLINE_UNAVAILABLE = 'Offline play is unavailable until M5 (TODO(M5): game-core WASM)'

function unavailable(): Promise<GameState> {
  return Promise.reject(new Error(OFFLINE_UNAVAILABLE))
}

export const newGame: (playerName: string) => Promise<GameState> = unavailable

export const playCard: (state: GameState, player: number, card: Card) => Promise<GameState> =
  unavailable

export const placeBid: (state: GameState, player: number, bid: Bid) => Promise<GameState> =
  unavailable
