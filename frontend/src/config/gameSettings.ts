// frontend/src/config/gameSettings.ts
// Single source of truth for all timer values used in the game UI.
// Change values here to affect every timer — never hardcode numbers in components.

export interface GameSettings {
  // Turn timers (seconds). null = no limit.
  dashDecisionSeconds: number | null
  biddingSeconds: number | null
  playCardSeconds: number | null
  /** Seconds to preview your hand before the Dash Declaration overlay appears. */
  previewSeconds: number

  // Future settings (add here as the game grows, do not implement yet)
  // maxRounds: number
  // allowSpectators: boolean
  // showOpponentBidHints: boolean
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  dashDecisionSeconds: 10,
  biddingSeconds: 10,
  playCardSeconds: 10,
  previewSeconds: 10,
}

// Will eventually load from user preferences / server config.
// For now always returns the defaults.
export function getGameSettings(): GameSettings {
  return { ...DEFAULT_GAME_SETTINGS }
}

/** Milliseconds a new round's hand is previewed before the first decision (VITE_PREVIEW_MS overrides). */
function readPreviewMs(): number {
  const raw: unknown = import.meta.env.VITE_PREVIEW_MS
  const n = typeof raw === 'string' ? Number(raw) : Number.NaN
  return Number.isFinite(n) && n >= 0 ? n : 10_000
}
export const PREVIEW_MS: number = readPreviewMs()
/** Milliseconds the finished trick stays on the table after TrickWon. */
export const SWEEP_MS = 1_500
