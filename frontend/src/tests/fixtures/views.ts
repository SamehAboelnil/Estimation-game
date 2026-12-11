import type { Action } from '../../types/generated/Action'
import type { Phase } from '../../types/generated/Phase'
import type { PlayerView } from '../../types/generated/PlayerView'
import type { RoomStateMsg } from '../../types/generated/RoomStateMsg'
import type { RoundResult } from '../../types/generated/RoundResult'
import type { SeatInfo } from '../../types/generated/SeatInfo'
import type { FinalResult } from '../../types/generated/FinalResult'
import type { ClientMsg } from '../../types/generated/ClientMsg'
import type { ServerMsg } from '../../types/generated/ServerMsg'
import type { GameTransport, TransportStatus } from '../../transport/GameTransport'

export function seatInfo(seat: number, over: Partial<SeatInfo> = {}): SeatInfo {
  return {
    seat, card_count: 13, dash: null, last_call: null, passed: false, estimate: null,
    super_trump: null, role: null, tricks: 0, score: 0, avoid: false, standing: null, ...over,
  }
}

export function makeView(phase: Phase, legal: Action[] = [], over: Partial<PlayerView> = {}): PlayerView {
  return {
    seat: 0, round: 1, total_rounds: 18, color_round: false, phase, opener: 1,
    high_call: null, high_seat: null, caller: null, trump: null, preset_trump: null,
    hand: [{ suit: 'Spades', rank: 'Ace' }, { suit: 'Hearts', rank: 'Two' }],
    seats: [0, 1, 2, 3].map((s) => seatInfo(s)),
    estimate_total: null, over_under: null, risk: null, multiplier: 1,
    current_trick: [], last_trick: null, round_tricks: [], legal_actions: legal,
    last_result: null, final_result: null, deal_commitment: null, ...over,
  }
}

export function makeRoom(status: RoomStateMsg['status']): RoomStateMsg {
  return {
    room_id: 'r1', status, private: false, invite_code: null, turn_seconds: 10, starts_in_ms: null, host: null, bots_in_ms: null, start_in_ms: null,
    seats: [{ Human: { user_id: 'u0', username: 'Ann', connected: true, avatar: { face: 0, color: 0 } } }, 'SamehTheBot', 'Bot', 'Bot'],
  }
}

/** Decision-log worked example: caller A 5, estimates 5/3/2/4 (14), tricks 5/4/1/3. */
export const workedExample: RoundResult = {
  round: 1, saaydeh: false, estimate_total: 14, over_under: 'Over', multiplier: 1, next_multiplier: 1,
  players: [
    { seat: 0, role: 'Caller', estimate: 5, tricks: 5, made: true, base: 15, call_bonus: 10, sole_bonus: 10, risk: 0, dash: 0, multiplier: 1, total: 35 },
    { seat: 1, role: 'Estimator', estimate: 3, tricks: 4, made: false, base: -1, call_bonus: 0, sole_bonus: 0, risk: 0, dash: 0, multiplier: 1, total: -1 },
    { seat: 2, role: 'Estimator', estimate: 2, tricks: 1, made: false, base: -1, call_bonus: 0, sole_bonus: 0, risk: 0, dash: 0, multiplier: 1, total: -1 },
    { seat: 3, role: 'Estimator', estimate: 4, tricks: 3, made: false, base: -1, call_bonus: 0, sole_bonus: 0, risk: 0, dash: 0, multiplier: 1, total: -1 },
  ],
  scores_after: [35, -1, -1, -1],
}

export const tiedFinal: FinalResult = { scores: [50, 80, 80, 10], winners: [1, 2] }

export class FakeTransport implements GameTransport {
  readonly kind = 'local' as const
  sent: ClientMsg[] = []
  opened = false
  closed = false
  private msgHs = new Set<(m: ServerMsg) => void>()
  private statusHs = new Set<(s: TransportStatus) => void>()
  open(): void { this.opened = true }
  send(m: ClientMsg): void { this.sent.push(m) }
  onMessage(h: (m: ServerMsg) => void): () => void { this.msgHs.add(h); return () => { this.msgHs.delete(h) } }
  onStatus(h: (s: TransportStatus) => void): () => void { this.statusHs.add(h); return () => { this.statusHs.delete(h) } }
  close(): void { this.closed = true }
  emit(m: ServerMsg): void { this.msgHs.forEach((h) => h(m)) }
  emitStatus(s: TransportStatus): void { this.statusHs.forEach((h) => h(s)) }
}

/** Seeds tableStore with a view (and room) plus a FakeTransport; returns the transport. */
export async function seedTable(
  view: PlayerView | null,
  room: RoomStateMsg | null,
  extra: { deadlineAt?: number | null; previewUntil?: number | null } = {},
): Promise<FakeTransport> {
  const { useTableStore } = await import('../../store/tableStore')
  const t = new FakeTransport()
  useTableStore.setState({
    transport: t, status: 'open', view, room, deadlineAt: extra.deadlineAt ?? null,
    previewUntil: extra.previewUntil ?? null, events: [], sweep: null, error: null,
  })
  return t
}
