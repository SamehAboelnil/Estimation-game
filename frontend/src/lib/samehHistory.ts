import type { GameRecord } from '../types/generated/GameRecord'
import type { Outcome } from '../types/generated/Outcome'

/** localStorage key of SamehTheBot's offline history (D46). */
export const HISTORY_KEY = 'sameh-history-v1'
/** Newest games kept (a finished record is about 40 KB and localStorage holds about 5 MB, shared with the login). */
export const MAX_GAMES = 60
/** Dev-server endpoint that appends finished games to a local file (dev builds only). */
const FILE_ENDPOINT = '/__sameh-history'

const OUTCOMES: readonly Outcome[] = ['Unfinished', 'Win', 'Tie', 'Loss']

/** Stored games, oldest first, and the outcome of every game dropped from storage, by game id. */
export interface History {
  games: GameRecord[]
  dropped: Record<string, Outcome>
}

const isOutcome = (x: unknown): x is Outcome => typeof x === 'string' && (OUTCOMES as readonly string[]).includes(x)

function isRecord(x: unknown): x is GameRecord {
  if (typeof x !== 'object' || x === null) return false
  const r = x as Record<string, unknown>
  return typeof r.id === 'string' && Array.isArray(r.rounds) && isOutcome(r.outcome)
}

/** Reads the stored history; missing or unreadable data counts as empty. */
export function loadHistory(): History {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    if (raw === null) return { games: [], dropped: {} }
    const p: unknown = JSON.parse(raw)
    if (typeof p !== 'object' || p === null) return { games: [], dropped: {} }
    const o = p as { games?: unknown; dropped?: unknown }
    const games = Array.isArray(o.games) ? o.games.filter(isRecord) : []
    const dropped: Record<string, Outcome> = {}
    if (typeof o.dropped === 'object' && o.dropped !== null) {
      for (const [id, v] of Object.entries(o.dropped)) if (isOutcome(v)) dropped[id] = v
    }
    return { games, dropped }
  } catch {
    return { games: [], dropped: {} }
  }
}

/** True when the dev-only history file is in use (never in production builds, tests or fast E2E). */
export function fileEnabled(): boolean {
  return import.meta.env.DEV && import.meta.env.MODE !== 'test' && import.meta.env.VITE_LOCAL_PACE !== 'fast'
}

function postToFile(r: GameRecord): void {
  if (!fileEnabled() || r.outcome === 'Unfinished') return
  try {
    void fetch(FILE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(r),
    }).catch(() => undefined)
  } catch {
    // the browser copy exists
  }
}

/**
 * Stores a game after a round: inserts it or replaces the stored copy with the same id and keeps the
 * newest MAX_GAMES. A game that leaves storage is remembered by id and outcome, so it still counts once.
 * When the write fails (quota) the oldest other game is dropped and the write retried, until it fits or
 * only the current game is left. Games with no finished round are not saved. Any storage error is
 * swallowed: history must never interrupt a game.
 */
export function saveRecord(r: GameRecord): void {
  if (r.rounds.length === 0) return
  try {
    const h = loadHistory()
    const i = h.games.findIndex((g) => g.id === r.id)
    if (i >= 0) h.games[i] = r
    else h.games.push(r)
    delete h.dropped[r.id]
    const drop = (): boolean => {
      const j = h.games.findIndex((g) => g.id !== r.id)
      if (j < 0) return false
      const [gone] = h.games.splice(j, 1)
      if (gone !== undefined) h.dropped[gone.id] = gone.outcome
      return true
    }
    while (h.games.length > MAX_GAMES && drop()) {
      // keep the newest MAX_GAMES
    }
    for (;;) {
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(h))
        break
      } catch (e) {
        if (!drop()) throw e
      }
    }
  } catch {
    // quota or private mode: the game goes on
  }
  postToFile(r)
}

/** One record per line, as the history file and the Export button use. */
export function toJsonl(games: readonly GameRecord[]): string {
  return games.map((g) => JSON.stringify(g)).join('\n') + (games.length > 0 ? '\n' : '')
}

/** The browser's stored games as JSON lines. */
export function exportJsonl(): string {
  return toJsonl(loadHistory().games)
}

/** Reads the dev history file; `[]` when it is unavailable (production, other device, server down). */
export async function loadFileGames(): Promise<GameRecord[]> {
  if (!fileEnabled()) return []
  try {
    const res = await fetch(FILE_ENDPOINT)
    if (!res.ok) return []
    const body: unknown = await res.json()
    return Array.isArray(body) ? body.filter(isRecord) : []
  } catch {
    return []
  }
}

/** Merges stored and file games by id, keeping the copy with more rounds; newest first by date. */
export function mergeGames(a: readonly GameRecord[], b: readonly GameRecord[]): GameRecord[] {
  const byId = new Map<string, GameRecord>()
  for (const g of [...a, ...b]) {
    const cur = byId.get(g.id)
    if (cur === undefined || g.rounds.length > cur.rounds.length) byId.set(g.id, g)
  }
  return [...byId.values()].sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0))
}

/**
 * Headline counts over the merged games plus dropped games whose id is not among them, so a game that
 * left browser storage but is still in the file counts once. Played = won + shared + lost.
 */
export function summarize(games: readonly GameRecord[], dropped: Record<string, Outcome>): {
  played: number
  won: number
  shared: number
  lost: number
  unfinished: number
} {
  const c: Record<Outcome, number> = { Unfinished: 0, Win: 0, Tie: 0, Loss: 0 }
  const ids = new Set(games.map((g) => g.id))
  for (const g of games) c[g.outcome] += 1
  for (const [id, o] of Object.entries(dropped)) if (!ids.has(id)) c[o] += 1
  return { played: c.Win + c.Tie + c.Loss, won: c.Win, shared: c.Tie, lost: c.Loss, unfinished: c.Unfinished }
}

/** Local date and time of a record's ISO date, `YYYY-MM-DD HH:MM`; the text itself if it does not parse. */
export function localDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
