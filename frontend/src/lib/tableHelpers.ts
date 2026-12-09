import type { PlayerView } from '../types/generated/PlayerView'
import type { RoomStateMsg } from '../types/generated/RoomStateMsg'
import type { SeatOccupant } from '../types/generated/SeatOccupant'
import type { Trump } from '../types/generated/Trump'
import type { Bid, GameState } from '../types/game'
import type { SlotOccupant } from '../types/room'

export interface TablePlayer {
  name: string
  score: number
  bid: number | null
  tricks: number
  hasDash: boolean
  hasJoined: boolean
}

function bidNum(bid: Bid | null | undefined): number | null {
  if (!bid) return null
  if (typeof bid === 'object' && 'Call' in bid) return bid.Call.num
  return null
}

/** Derive display players from live game state. */
export function playersFromGame(gameState: GameState, playerNames: string[]): TablePlayer[] {
  return Array.from({ length: 4 }, (_, i) => {
    const bid = gameState.players[i]?.bid ?? null
    return {
      name: playerNames[i] ?? `Player ${i + 1}`,
      score: gameState.scores[i] ?? 0,
      bid: bidNum(bid),
      tricks: gameState.tricks_won[i] ?? 0,
      hasDash: bid === 'Dash',
      hasJoined: true,
    }
  })
}

/** Derive display players from room lobby slots (pre-game). */
export function playersFromSlots(slots: SlotOccupant[] | undefined | null): TablePlayer[] {
  return (slots ?? []).map(slot => ({
    name: slot.type === 'Human' ? slot.username : slot.type === 'Bot' ? 'Bot' : '...',
    score: 0,
    bid: null,
    tricks: 0,
    hasDash: false,
    hasJoined: slot.type !== 'Empty',
  }))
}

// ── New-protocol helpers (PlayerView + RoomStateMsg). Display mapping only (D8). ──

export type AvatarSuit = 'hearts' | 'diamonds' | 'spades' | 'clubs' | 'notrump'
export type AvatarBidState = 'waiting' | 'passed' | 'bid' | 'winner'

/** One seat as the table screens draw it. */
export interface SeatPlayer extends TablePlayer {
  seat: number
  away: boolean
  avoid: boolean
  passed: boolean
  bidState: AvatarBidState
  bidSuit: AvatarSuit | undefined
}

const TRUMP_TO_SUIT: Record<Trump, AvatarSuit> = {
  Clubs: 'clubs', Diamonds: 'diamonds', Hearts: 'hearts', Spades: 'spades', NoTrump: 'notrump',
}

/** Maps a server trump to the avatar suit name. */
export function trumpToSuit(t: Trump): AvatarSuit {
  return TRUMP_TO_SUIT[t]
}

function occupantName(o: SeatOccupant | undefined, seat: number): string {
  if (o === undefined || o === 'Empty') return ''
  if (o === 'Bot') return 'Bot'
  return o.Human.username || `Player ${seat + 1}`
}

/** Lobby players from the room snapshot (pre-game). Always 4 entries. */
export function playersFromRoom(room: RoomStateMsg | null): SeatPlayer[] {
  return [0, 1, 2, 3].map((seat) => {
    const o = room?.seats[seat]
    return {
      seat,
      name: occupantName(o, seat),
      score: 0,
      bid: null,
      tricks: 0,
      hasDash: false,
      hasJoined: o !== undefined && o !== 'Empty',
      away: typeof o === 'object' && !o.Human.connected,
      avoid: false,
      passed: false,
      bidState: 'waiting',
      bidSuit: undefined,
    }
  })
}

/** In-game players from the viewer's PlayerView and the room (names, Away). Always 4 entries. */
export function playersFromView(view: PlayerView, room: RoomStateMsg | null): SeatPlayer[] {
  return playersFromRoom(room).map((base) => {
    const seat = base.seat
    const info = view.seats[seat]
    if (info === undefined) return base
    const isWinner = view.caller === seat || (view.phase.type === 'Confirm' && view.high_seat === seat)
    const hasBid = info.last_call !== null || info.estimate !== null
    const bidState: AvatarBidState = info.passed ? 'passed' : isWinner ? 'winner' : hasBid ? 'bid' : 'waiting'
    const call = info.last_call
    const suit: Trump | null =
      call !== null ? call.trump : info.super_trump !== null ? info.super_trump : isWinner ? view.trump : null
    return {
      ...base,
      seat,
      hasJoined: true,
      score: info.score,
      tricks: info.tricks,
      bid: info.estimate ?? call?.num ?? null,
      hasDash: info.dash === true,
      avoid: info.avoid,
      passed: info.passed,
      bidState,
      bidSuit: suit === null ? undefined : TRUMP_TO_SUIT[suit],
    }
  })
}
