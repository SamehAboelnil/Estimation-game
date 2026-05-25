// Tauri command bridge. Only works inside the Tauri shell.
// In online (WebSocket) mode the game store bypasses these entirely.

import type { Bid, Card, GameState } from '../types/game'

// Check if we're running inside Tauri
function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI__' in window
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauri()) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tauriCore = await import('@tauri-apps/api/core') as any
    return tauriCore.invoke(cmd, args) as Promise<T>
  }
  return Promise.reject(new Error(`Tauri not available: cannot invoke "${cmd}" outside Tauri shell`))
}

// ── Public API ─────────────────────────────────────────────────────────────────

export async function newGame(playerName: string): Promise<GameState> {
  return invoke<GameState>('new_game', { player_name: playerName })
}

export async function playCard(state: GameState, player: number, card: Card): Promise<GameState> {
  return invoke<GameState>('play_card', { state, player, card })
}

export async function placeBid(state: GameState, player: number, bid: Bid): Promise<GameState> {
  return invoke<GameState>('place_bid', { state, player, bid })
}
