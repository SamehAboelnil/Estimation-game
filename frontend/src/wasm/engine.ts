import init, { WasmGame, audit_deal } from './pkg/game_wasm'
import wasmUrl from './pkg/game_wasm_bg.wasm?url'
import type { Action } from '../types/generated/Action'
import type { Card } from '../types/generated/Card'
import type { CompletedTrick } from '../types/generated/CompletedTrick'
import type { DealAudit } from '../types/generated/DealAudit'
import type { Event } from '../types/generated/Event'
import type { GameRecord } from '../types/generated/GameRecord'
import type { PlayerView } from '../types/generated/PlayerView'

/** Error thrown by the engine: the wire `ErrorMsg` shape. */
export class EngineError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'EngineError'
    this.code = code
  }
}

interface ErrorShape {
  code: string
  message: string
}

function isErrorShape(x: unknown): x is ErrorShape {
  return (
    typeof x === 'object' &&
    x !== null &&
    typeof (x as Record<string, unknown>).code === 'string' &&
    typeof (x as Record<string, unknown>).message === 'string'
  )
}

/** Converts whatever wasm-bindgen threw (an error JSON string) into an EngineError. */
function toEngineError(e: unknown): EngineError {
  if (typeof e === 'string') {
    try {
      const parsed: unknown = JSON.parse(e)
      if (isErrorShape(parsed)) return new EngineError(parsed.code, parsed.message)
    } catch {
      // fall through
    }
    return new EngineError('Internal', e)
  }
  return new EngineError('Internal', e instanceof Error ? e.message : 'unknown error')
}

/** The single typed JSON entry point: callers state the expected shape (produced by game-core). */
function parseJson<T>(s: string): T {
  return JSON.parse(s) as T
}

function guard<T>(f: () => T): T {
  try {
    return f()
  } catch (e) {
    throw toEngineError(e)
  }
}

/** Loads the wasm module in the browser (call once before constructing a WasmEngine). */
export async function initWasmBrowser(): Promise<void> {
  await init({ module_or_path: wasmUrl })
}

/** Typed wrapper over the WASM game. The wasm module must be initialised first. */
export class WasmEngine {
  private readonly game: WasmGame

  constructor(seedHex: string, botSeedHex: string) {
    this.game = guard(() => new WasmGame(seedHex, botSeedHex))
  }

  /** The redacted view for `seat`. */
  view(seat: number): PlayerView {
    return guard(() => parseJson<PlayerView>(this.game.view(seat)))
  }

  /** Applies an action for `seat`; throws EngineError when illegal. */
  apply(seat: number, a: Action): Event[] {
    return guard(() => parseJson<Event[]>(this.game.apply(seat, JSON.stringify(a))))
  }

  /** Deals the next round. */
  startRound(seedHex: string): Event[] {
    return guard(() => parseJson<Event[]>(this.game.start_round(seedHex)))
  }

  /** Seat whose decision is pending, or null. */
  toAct(): number | null {
    return this.game.to_act() ?? null
  }

  /** The safe action (D13) for `seat`, or null. */
  safeAction(seat: number): Action | null {
    const s = this.game.safe_action(seat)
    return s === undefined ? null : parseJson<Action>(s)
  }

  /** The seat played by SamehTheBot (D45). */
  samehSeat(): number {
    return this.game.sameh_seat()
  }

  /** SamehTheBot's record so far as a typed object, stamped with the host's id and date (D46). */
  samehRecord(id: string, date: string): GameRecord {
    return guard(() => parseJson<GameRecord>(this.game.sameh_record(id, date)))
  }

  /** The bot's action for `seat` (SamehTheBot's policy for his seat, Expert for the others), or null. */
  botAction(seat: number): Action | null {
    const s = this.game.bot_action(seat)
    return s === undefined ? null : parseJson<Action>(s)
  }
}

/** Runs the engine's `audit_deal` (AD38). The wasm module must be initialised first. */
export function auditDeal(
  seedHex: string,
  commitment: string,
  seat: number,
  handAtDeal: Card[] | null,
  tricks: CompletedTrick[],
): DealAudit {
  return guard(() =>
    parseJson<DealAudit>(audit_deal(seedHex, commitment, seat, JSON.stringify(handAtDeal), JSON.stringify(tricks))),
  )
}

/** Browser audit: loads the wasm module on first use (online play never needs it otherwise). */
export async function auditDealBrowser(
  seedHex: string,
  commitment: string,
  seat: number,
  handAtDeal: Card[] | null,
  tricks: CompletedTrick[],
): Promise<DealAudit> {
  await initWasmBrowser()
  return auditDeal(seedHex, commitment, seat, handAtDeal, tricks)
}
