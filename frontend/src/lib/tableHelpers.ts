import type { PlayerView } from '../types/generated/PlayerView'
import type { RoomStateMsg } from '../types/generated/RoomStateMsg'
import type { Trump } from '../types/generated/Trump'
import type { Standing } from '../types/generated/Standing'
import type { AvatarChoice } from './avatarArt'
import { avatarChoiceFor, avatarUrlFor } from './avatars'
import { occupantName } from './seatLabels'

export interface TablePlayer {
  name: string
  score: number
  bid: number | null
  tricks: number
  hasDash: boolean
  hasJoined: boolean
}

// ── New-protocol helpers (PlayerView + RoomStateMsg). Display mapping only (D8). ──

export type AvatarSuit = 'hearts' | 'diamonds' | 'spades' | 'clubs' | 'notrump'
export type AvatarBidState = 'waiting' | 'passed' | 'bid' | 'winner'

/** One seat as the table screens draw it. */
export interface SeatPlayer extends TablePlayer {
  seat: number
  away: boolean
  avoid: boolean
  /** Picture of whoever sits here: the person's avatar, the bot's robot, or the neutral empty seat. */
  avatarUrl: string
  /** The person's avatar choice (drawn in 3D when that is on); null for bots and empty seats, which stay 2D. */
  avatar: AvatarChoice | null
  /** King or Kouz by the running totals (D61). */
  standing: Standing | null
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
      avatarUrl: avatarUrlFor(o, seat),
      avatar: avatarChoiceFor(o),
      standing: null,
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
    // A pass is stale once the auction is over (D40): PASS shows only in Auction and Confirm.
    const passBadge = info.passed && (view.phase.type === 'Auction' || view.phase.type === 'Confirm')
    const bidState: AvatarBidState = passBadge ? 'passed' : isWinner ? 'winner' : hasBid ? 'bid' : 'waiting'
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
      standing: info.standing,
      passed: info.passed,
      bidState,
      bidSuit: suit === null ? undefined : TRUMP_TO_SUIT[suit],
    }
  })
}

/** The seat the signed-in user holds in the lobby snapshot, or null (not seated, or no snapshot). */
export function seatOfUser(room: RoomStateMsg | null, userId: string | undefined): number | null {
  if (room === null || userId === undefined) return null
  const i = room.seats.findIndex((o) => typeof o === 'object' && o.Human.user_id === userId)
  return i >= 0 ? i : null
}

/** Number of human seats in the lobby snapshot (bots and empty seats do not count). */
export function humanCount(room: RoomStateMsg | null): number {
  return room === null ? 0 : room.seats.filter((o) => typeof o === 'object').length
}
