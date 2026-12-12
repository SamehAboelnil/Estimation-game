// Pure read-only selectors over server state. No rules or scoring (D8, AD36).
import type { FinalResult } from '../types/generated/FinalResult'
import type { OverUnder } from '../types/generated/OverUnder'
import type { PlayerView } from '../types/generated/PlayerView'
import type { Role } from '../types/generated/Role'
import type { RoomStateMsg } from '../types/generated/RoomStateMsg'
import type { RoundResult } from '../types/generated/RoundResult'
import type { Seat } from '../types/generated/Seat'
import { occupantName } from './seatLabels'

export type UiPhase =
  | 'connecting' | 'waiting' | 'starting' | 'preview' | 'dash' | 'auction'
  | 'confirm' | 'estimation' | 'playing' | 'roundEnd' | 'gameEnd'

function nobodyActed(view: PlayerView): boolean {
  return (
    view.current_trick.length === 0 &&
    view.seats.every((s) => s.dash === null && s.last_call === null && !s.passed && s.estimate === null)
  )
}

/** Derives the screen phase from (room, view, previewUntil, now). Never stored. */
export function uiPhaseOf(
  room: RoomStateMsg | null,
  view: PlayerView | null,
  previewUntil: number | null,
  now: number,
): UiPhase {
  if (room === null) return 'connecting'
  if (room.status === 'Waiting') return 'waiting'
  if (room.status === 'Starting') return 'starting'
  if (view === null) return room.status === 'Finished' ? 'gameEnd' : 'connecting'
  switch (view.phase.type) {
    case 'GameOver': return 'gameEnd'
    case 'RoundOver': return 'roundEnd'
    case 'Confirm': return 'confirm'
    case 'Playing': return 'playing'
    case 'Dash':
    case 'Auction':
    case 'Estimation': {
      if (previewUntil !== null && now < previewUntil && nobodyActed(view)) return 'preview'
      return view.phase.type === 'Dash' ? 'dash' : view.phase.type === 'Auction' ? 'auction' : 'estimation'
    }
  }
}

/** Seat that must decide now, or null between rounds / after the game. */
export function turnSeat(view: PlayerView): Seat | null {
  const p = view.phase
  switch (p.type) {
    case 'Dash': case 'Auction': case 'Estimation': case 'Playing': return p.payload.turn
    case 'Confirm': return p.payload.leader
    default: return null
  }
}

/** Whether the viewer is the seat to decide. */
export function isMyTurn(view: PlayerView): boolean {
  return turnSeat(view) === view.seat
}

/** Display-only distance of the estimate total from 13, as supplied by the server. */
export function balance(view: PlayerView): { over_under: OverUnder; n: number } | null {
  if (view.over_under === null || view.estimate_total === null) return null
  return { over_under: view.over_under, n: Math.abs(view.estimate_total - 13) }
}

/** Display names by seat. */
export function seatNames(room: RoomStateMsg | null): string[] {
  const out: string[] = []
  for (let i = 0; i < 4; i++) {
    out.push(occupantName(room?.seats[i], i))
  }
  return out
}

export interface ScoreRow {
  seat: Seat
  name: string
  role: Role
  estimate: number
  tricks: number
  made: boolean
  total: number
  scoreAfter: number
}

/** Renders a RoundResult as rows; copies server numbers, computes nothing. */
export function scoreRows(result: RoundResult, names: string[]): ScoreRow[] {
  return result.players.map((p) => ({
    seat: p.seat,
    name: names[p.seat] ?? '',
    role: p.role,
    estimate: p.estimate,
    tricks: p.tricks,
    made: p.made,
    total: p.total,
    scoreAfter: result.scores_after[p.seat] ?? 0,
  }))
}

export interface FinalRow {
  seat: Seat
  name: string
  score: number
  rank: number
  isMe: boolean
  winner: boolean
}

/** Final standings ordered by score, ties sharing a rank (display ordering only). */
export function finalRows(result: FinalResult, names: string[], mySeat: Seat): FinalRow[] {
  const rows = result.scores.map((score, seat) => ({ seat, score }))
  rows.sort((a, b) => b.score - a.score || a.seat - b.seat)
  return rows.map((r) => ({
    seat: r.seat,
    name: names[r.seat] ?? '',
    score: r.score,
    rank: 1 + rows.filter((o) => o.score > r.score).length,
    isMe: r.seat === mySeat,
    winner: result.winners.includes(r.seat),
  }))
}

/**
 * "Trick N of M" while cards are being played, read from the view: N is the tricks finished plus one, M adds the cards
 * still in the viewer's hand (and the one they have on the table). Null in every other phase. Display only.
 */
export function trickCounter(view: PlayerView): { n: number; total: number } | null {
  if (view.phase.type !== 'Playing') return null
  const done = view.round_tricks.length
  const mineOnTable = view.current_trick.some((p) => p.seat === view.seat) ? 1 : 0
  return { n: done + 1, total: done + view.hand.length + mineOnTable }
}