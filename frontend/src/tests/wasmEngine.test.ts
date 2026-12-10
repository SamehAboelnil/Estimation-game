// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import { initWasmNode } from './wasmNode'
import { EngineError, WasmEngine } from '../wasm/engine'
import { WasmGame } from '../wasm/pkg/game_wasm'
import type { PlayerView } from '../types/generated/PlayerView'

const SEED = '01'.repeat(32)
const BOT = '03'.repeat(32)

describe('game-wasm in Node', () => {
  beforeAll(() => initWasmNode())

  it('deals 13 cards and nothing legal for seat 0 at round 1', () => {
    const g = new WasmGame(SEED, BOT)
    const view = JSON.parse(g.view(0)) as PlayerView
    expect(view.hand).toHaveLength(13)
    expect(view.legal_actions).toEqual([])
    expect(g.to_act()).toBe(1)
    expect(g.safe_action(0)).toBeUndefined()
    expect(g.bot_action(1)).toBeDefined()
  })

  it('throws an error JSON for an illegal action', () => {
    const g = new WasmGame(SEED, BOT)
    expect(() => g.apply(0, '{"type":"Pass"}')).toThrow(/NotYourTurn/)
    expect(() => new WasmGame('xyz', BOT)).toThrow(/InvalidSeed/)
  })
})

describe('EngineError', () => {
  it('carries code and message', () => {
    const e = new EngineError('NotYourTurn', 'not your turn')
    expect(e.code).toBe('NotYourTurn')
    expect(e.message).toBe('not your turn')
  })
})

describe('WasmEngine', () => {
  beforeAll(() => initWasmNode())

  it('maps wasm error JSON to EngineError and exposes typed views', () => {
    const e = new WasmEngine(SEED, BOT)
    expect(e.view(0).hand).toHaveLength(13)
    expect(e.toAct()).toBe(1)
    expect(e.safeAction(0)).toBeNull()
    expect(e.botAction(1)).not.toBeNull()
    expect(e.samehSeat()).toBe(1)
    try {
      e.apply(0, { type: 'Pass' })
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(EngineError)
      expect((err as EngineError).code).toBe('NotYourTurn')
    }
  })
})
