import { create } from 'zustand'
import { PREVIEW_MS, SWEEP_MS } from '../config/gameSettings'
import type { GameTransport, TransportStatus } from '../transport/GameTransport'
import type { Action } from '../types/generated/Action'
import type { CompletedTrick } from '../types/generated/CompletedTrick'
import type { ErrorMsg } from '../types/generated/ErrorMsg'
import type { Event } from '../types/generated/Event'
import type { PhraseId } from '../types/generated/PhraseId'
import type { PlayerView } from '../types/generated/PlayerView'
import type { RoomStateMsg } from '../types/generated/RoomStateMsg'
import type { Seat } from '../types/generated/Seat'
import type { ServerMsg } from '../types/generated/ServerMsg'

const MAX_PHRASES = 20

export interface TableState {
  transport: GameTransport | null
  status: TransportStatus
  room: RoomStateMsg | null
  view: PlayerView | null
  /** performance.now() + deadline_ms at receipt; null when absent. */
  deadlineAt: number | null
  /** Set when view.round changes: receipt + PREVIEW_MS. */
  previewUntil: number | null
  /** FIFO for sounds/animations; consumers call takeEvents(). */
  events: Event[]
  sweep: { trick: CompletedTrick; until: number } | null
  phrases: { seat: Seat; phrase: PhraseId; at: number }[]
  /** Last void round announced by a `RoundVoid` event (D3); the round-end screen shows its notice. */
  voided: { round: number; nextMultiplier: number } | null
  error: ErrorMsg | null
  connect(t: GameTransport): void
  disconnect(): void
  act(a: Action): void
  sayPhrase(p: PhraseId): void
  leave(): void
  takeEvents(): Event[]
  ingest(m: ServerMsg): void
}

const EMPTY = {
  transport: null,
  status: 'closed' as TransportStatus,
  room: null,
  view: null,
  deadlineAt: null,
  previewUntil: null,
  events: [] as Event[],
  sweep: null,
  phrases: [] as TableState['phrases'],
  voided: null as TableState['voided'],
  error: null,
}

// Unsubscribe handles of the connected transport (not UI state).
let unsubs: Array<() => void> = []

function dropTransport(t: GameTransport | null): void {
  for (const u of unsubs) u()
  unsubs = []
  if (t) t.close()
}

/** Transport-agnostic table state: server messages in, intents out. No game logic. */
export const useTableStore = create<TableState>((set, get) => ({
  ...EMPTY,

  connect(t) {
    dropTransport(get().transport)
    set({ ...EMPTY, transport: t, status: 'connecting' })
    unsubs = [
      t.onMessage((m) => get().ingest(m)),
      t.onStatus((s) => set({ status: s })),
    ]
    t.open()
  },

  disconnect() {
    dropTransport(get().transport)
    set({ ...EMPTY })
  },

  act(action) {
    get().transport?.send({ type: 'Act', payload: { action } })
  },

  sayPhrase(phrase) {
    get().transport?.send({ type: 'Phrase', payload: { phrase } })
  },

  leave() {
    get().transport?.send({ type: 'Leave' })
    get().disconnect()
  },

  takeEvents() {
    const out = get().events
    if (out.length > 0) set({ events: [] })
    return out
  },

  ingest(m) {
    const now = performance.now()
    switch (m.type) {
      case 'RoomState':
        set({ room: m.payload })
        break
      case 'View': {
        const { view, events, deadline_ms } = m.payload
        const prev = get().view
        let sweep = get().sweep
        let voided = get().voided
        for (const e of events) {
          if (e.type === 'TrickWon') sweep = { trick: e.payload.trick, until: now + SWEEP_MS }
          if (e.type === 'RoundVoid') voided = { round: e.payload.round, nextMultiplier: e.payload.next_multiplier }
        }
        set((s) => ({
          view,
          events: [...s.events, ...events],
          sweep,
          voided,
          deadlineAt: deadline_ms === null ? null : now + deadline_ms,
          previewUntil: prev === null || prev.round !== view.round ? now + PREVIEW_MS : s.previewUntil,
        }))
        break
      }
      case 'Error':
        set({ error: m.payload })
        break
      case 'Phrase':
        set((s) => ({
          phrases: [...s.phrases, { seat: m.payload.seat, phrase: m.payload.phrase, at: now }].slice(-MAX_PHRASES),
        }))
        break
    }
  },
}))
