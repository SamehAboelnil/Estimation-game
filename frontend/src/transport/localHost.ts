import type { Avatar } from '../types/generated/Avatar'
import type { Action } from '../types/generated/Action'
import type { ClientMsg } from '../types/generated/ClientMsg'
import type { Event } from '../types/generated/Event'
import type { GameRecord } from '../types/generated/GameRecord'
import type { PlayerView } from '../types/generated/PlayerView'
import type { SeatOccupant } from '../types/generated/SeatOccupant'
import type { RoomStatus } from '../types/generated/RoomStatus'
import type { ServerMsg } from '../types/generated/ServerMsg'

/** The engine surface LocalHost needs; `WasmEngine` satisfies it. */
export interface Engine {
  view(seat: number): PlayerView
  apply(seat: number, a: Action): Event[]
  startRound(seedHex: string): Event[]
  toAct(): number | null
  safeAction(seat: number): Action | null
  botAction(seat: number): Action | null
  /** The seat played by SamehTheBot (D45). */
  samehSeat(): number
  /** SamehTheBot's record of the game so far, stamped with the host's id and date (D46). */
  samehRecord(id: string, date: string): GameRecord
}

/** Injectable timer source (a fake queue in tests). */
export interface Clock {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(h: unknown): void
}

/** Pacing in milliseconds (AD33, D25). */
export interface LocalPacing {
  botMove: number
  afterTrick: number
  dealPreview: number
  nextRound: number
  /** Bot pause per seat during Dash Call (#45); falls back to botMove. */
  dashMove?: number
}

/** Production pacing. */
export const DEFAULT_PACING: LocalPacing = {
  botMove: 900,
  afterTrick: 2000,
  dealPreview: 10000,
  nextRound: 5000,
  dashMove: 1600,
}

/** Fast pacing for end-to-end runs. */
export const FAST_PACING: LocalPacing = { botMove: 10, afterTrick: 50, dealPreview: 0, nextRound: 200 }

/** D22: at most one phrase per 3 s. */
const PHRASE_COOLDOWN_MS = 3000
const HUMAN_SEAT = 0
const LOCAL_ID = 'local'

/** Constructor options for LocalHost. */
export interface LocalHostOptions {
  engine: Engine
  username: string
  /** The human's picture (a worker has no localStorage, so the page sends it). */
  avatar?: Avatar
  clock: Clock
  pacing: LocalPacing
  newSeedHex: () => string
  emit: (m: ServerMsg) => void
  /** Called with SamehTheBot's record after every scored or void round (D46). */
  onRecord?: (r: GameRecord) => void
  /** Id and ISO date stamped on the record; only used with `onRecord`. */
  recordId?: string
  recordDate?: string
}

function errorShape(e: unknown): { code: string; message: string } {
  if (typeof e === 'object' && e !== null) {
    const r = e as { code?: unknown; message?: unknown }
    if (typeof r.code === 'string') {
      return { code: r.code, message: typeof r.message === 'string' ? r.message : r.code }
    }
  }
  return { code: 'Internal', message: e instanceof Error ? e.message : 'unknown error' }
}

/**
 * Offline room: one human at seat 0, three bots. Sequences engine calls, AD33 pacing and bot
 * turns, and emits the server's messages. Contains no game rules.
 */
export class LocalHost {
  private readonly o: LocalHostOptions
  private timer: unknown = null
  private phraseCooling = false
  private phraseTimer: unknown = null
  private stopped = false
  private roomStatus: RoomStatus = 'InProgress'
  private avatar: Avatar

  constructor(o: LocalHostOptions) {
    this.o = o
    this.avatar = o.avatar ?? { face: 0, color: 0 }
  }

  /** The player picked another picture: tell the table (the same room again, with the new avatar). */
  setAvatar(a: Avatar): void {
    this.avatar = a
    if (!this.stopped) this.room(this.roomStatus)
  }

  /** Announces the room and the first view, then schedules the first decision. */
  start(): void {
    this.room('InProgress')
    this.sendView([])
    this.schedule(true, false)
  }

  /** Handles a message from the human client. */
  receive(m: ClientMsg): void {
    if (this.stopped) return
    switch (m.type) {
      case 'Act':
        this.act(m.payload.action)
        return
      case 'Phrase':
        if (this.phraseCooling) return
        this.phraseCooling = true
        this.phraseTimer = this.o.clock.setTimeout(() => {
          this.phraseCooling = false
        }, PHRASE_COOLDOWN_MS)
        this.o.emit({ type: 'Phrase', payload: { seat: HUMAN_SEAT, phrase: m.payload.phrase } })
        return
      case 'Leave':
        this.stop()
        return
      case 'Ping':
        return
    }
  }

  /** Cancels all timers; no more messages are emitted. */
  stop(): void {
    this.stopped = true
    this.clear()
    if (this.phraseTimer !== null) this.o.clock.clearTimeout(this.phraseTimer)
    this.phraseTimer = null
  }

  private clear(): void {
    if (this.timer !== null) this.o.clock.clearTimeout(this.timer)
    this.timer = null
  }

  private room(status: RoomStatus): void {
    this.roomStatus = status
    this.o.emit({
      type: 'RoomState',
      payload: {
        room_id: LOCAL_ID,
        status,
        seats: [
          { Human: { user_id: LOCAL_ID, username: this.o.username, connected: true, avatar: this.avatar } },
          ...[1, 2, 3].map((s): SeatOccupant => (s === this.o.engine.samehSeat() ? 'SamehTheBot' : 'Bot')),
        ],
        private: true,
        invite_code: null,
        turn_seconds: 0,
        starts_in_ms: null,
        host: 0,
        bots_in_ms: null,
        start_in_ms: null,
      },
    })
  }

  private sendView(events: Event[]): void {
    this.o.emit({
      type: 'View',
      payload: { view: this.o.engine.view(HUMAN_SEAT), events, deadline_ms: null },
    })
  }

  private act(a: Action): void {
    let events: Event[]
    try {
      events = this.o.engine.apply(HUMAN_SEAT, a)
    } catch (e) {
      this.o.emit({ type: 'Error', payload: errorShape(e) })
      return
    }
    this.changed(events)
  }

  /** Emits the new view and arms the next timer (schedule first, like the actor). */
  private changed(events: Event[]): void {
    this.emitRecord(events)
    const phase = this.o.engine.view(HUMAN_SEAT).phase.type
    this.sendView(events)
    if (phase === 'GameOver') {
      this.clear()
      this.room('Finished')
      return
    }
    this.schedule(
      events.some((e) => e.type === 'RoundStarted'),
      events.some((e) => e.type === 'TrickWon'),
    )
  }

  /** Hands the record to the host after a round-ending batch; a failure never interrupts the game. */
  private emitRecord(events: Event[]): void {
    const { onRecord } = this.o
    if (onRecord === undefined) return
    if (!events.some((e) => e.type === 'RoundScored' || e.type === 'RoundVoid')) return
    try {
      onRecord(this.o.engine.samehRecord(this.o.recordId ?? '', this.o.recordDate ?? ''))
    } catch {
      // history must never interrupt a game
    }
  }

  private schedule(first: boolean, afterTrick: boolean): void {
    this.clear()
    const p = this.o.pacing
    if (this.o.engine.view(HUMAN_SEAT).phase.type === 'RoundOver') {
      this.timer = this.o.clock.setTimeout(() => this.nextRound(), p.nextRound)
      return
    }
    const seat = this.o.engine.toAct()
    if (seat === null || seat === HUMAN_SEAT) return // offline: the human has no deadline (D30)
    let pause = 0
    if (afterTrick) pause += p.afterTrick
    if (first) pause += p.dealPreview
    const inDash = this.o.engine.view(HUMAN_SEAT).phase.type === 'Dash'
    const move = inDash ? (p.dashMove ?? p.botMove) : p.botMove
    this.timer = this.o.clock.setTimeout(() => this.botTurn(), Math.max(pause, move))
  }

  private botTurn(): void {
    this.timer = null
    const seat = this.o.engine.toAct()
    if (seat === null || seat === HUMAN_SEAT) return
    const candidates = [this.o.engine.botAction(seat), this.o.engine.safeAction(seat)]
    for (const a of candidates) {
      if (a === null) continue
      let events: Event[]
      try {
        events = this.o.engine.apply(seat, a)
      } catch {
        continue
      }
      this.changed(events)
      return
    }
  }

  private nextRound(): void {
    this.timer = null
    let events: Event[]
    try {
      events = this.o.engine.startRound(this.o.newSeedHex())
    } catch (e) {
      this.o.emit({ type: 'Error', payload: errorShape(e) })
      return
    }
    this.changed(events)
  }
}
