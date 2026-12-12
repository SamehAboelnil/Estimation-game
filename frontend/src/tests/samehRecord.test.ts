// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initWasmNode } from './wasmNode'
import { WasmEngine } from '../wasm/engine'
import { FAST_PACING, LocalHost, type Clock } from '../transport/localHost'
import { newRecordId } from '../lib/recordId'
import { HISTORY_KEY, MAX_GAMES, loadHistory, mergeGames, saveRecord, summarize } from '../lib/samehHistory'
import type { GameRecord } from '../types/generated/GameRecord'
import type { Outcome } from '../types/generated/Outcome'
import type { ServerMsg } from '../types/generated/ServerMsg'

class MemoryStorage {
  data = new Map<string, string>()
  fail = false
  /** Max number of games a write may hold (0 = unlimited); a bigger write throws like a full quota. */
  limit = 0
  getItem(k: string): string | null { return this.data.get(k) ?? null }
  setItem(k: string, v: string): void {
    if (this.fail) throw new Error('QuotaExceededError')
    if (this.limit > 0 && (JSON.parse(v) as { games: unknown[] }).games.length > this.limit) throw new Error('QuotaExceededError')
    this.data.set(k, v)
  }
}

class StepClock implements Clock {
  private n = 0
  timers: { id: number; at: number; fn: () => void }[] = []
  now = 0
  setTimeout(fn: () => void, ms: number): unknown {
    this.timers.push({ id: ++this.n, at: this.now + ms, fn })
    return this.n
  }
  clearTimeout(h: unknown): void { this.timers = this.timers.filter((t) => t.id !== h) }
  step(): boolean {
    const t = [...this.timers].sort((a, b) => a.at - b.at || a.id - b.id)[0]
    if (t === undefined) return false
    this.timers = this.timers.filter((x) => x !== t)
    this.now = t.at
    t.fn()
    return true
  }
}

let seedCounter = 100
const seed = (): string => (++seedCounter).toString(16).padStart(64, '0')

function rec(id: string, outcome: Outcome = 'Win', rounds = 1): GameRecord {
  return {
    v: 1, id, date: '2026-12-10T10:00:00Z', source: 'Offline', policy: 'p', llm: false, seat: 1,
    rounds: Array.from({ length: rounds }, (_, i) => ({ round: i + 1, trump: null, hand: [], actions: [], result: null })),
    final_result: null, outcome, bot_styles: [null, null, null, null],
  }
}

/** Plays a whole offline game to GameOver, collecting every emitted record. */
function playGame(onRecord: (r: GameRecord) => void): ServerMsg[] {
  const clock = new StepClock()
  const out: ServerMsg[] = []
  const engine = new WasmEngine(seed(), seed())
  const host = new LocalHost({
    engine, username: 'Me', clock, pacing: FAST_PACING, newSeedHex: seed, emit: (m) => out.push(m),
    onRecord, recordId: 'game-1', recordDate: '2026-12-10T12:00:00Z',
  })
  host.start()
  for (let i = 0; i < 20000; i++) {
    const last = out[out.length - 1]
    if (last?.type === 'RoomState' && last.payload.status === 'Finished') break
    if (engine.toAct() === 0) {
      const a = engine.safeAction(0)
      if (a) host.receive({ type: 'Act', payload: { action: a } })
      continue
    }
    if (!clock.step()) break
  }
  return out
}

describe('SamehTheBot offline history', () => {
  let store: MemoryStorage
  beforeAll(() => initWasmNode())
  beforeEach(() => {
    store = new MemoryStorage()
    vi.stubGlobal('localStorage', store)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('a full game emits one record per round, marks game over, and survives a reload', () => {
    const seen: GameRecord[] = []
    playGame((r) => { seen.push(r); saveRecord(r) })
    expect(seen).toHaveLength(18)
    expect(seen.map((r) => r.rounds.length)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1))
    expect(seen.slice(0, 17).every((r) => r.outcome === 'Unfinished')).toBe(true)
    const last = seen[17]
    expect(last?.outcome).not.toBe('Unfinished')
    expect(last?.final_result).not.toBeNull()
    expect(last?.id).toBe('game-1')
    expect(last?.source).toBe('Offline')
    for (const r of last?.rounds ?? []) expect(r.hand).toHaveLength(13)
    // "Reload": a fresh read of the same storage returns exactly that one finished game.
    const h = loadHistory()
    expect(h.games).toHaveLength(1)
    expect(h.games[0]).toEqual(last)
    expect(JSON.stringify(h.games[0])).not.toContain('Me')
    // A finished record must fit the dev endpoint's 64 KB limit and be small enough for localStorage.
    const size = JSON.stringify(h.games[0]).length
    expect(size).toBeLessThan(64 * 1024)
  }, 120000)

  it('saves, replaces by id, and ignores games with no finished round', () => {
    saveRecord(rec('a', 'Unfinished', 1))
    saveRecord(rec('a', 'Win', 2))
    saveRecord(rec('empty', 'Unfinished', 0))
    const h = loadHistory()
    expect(h.games.map((g) => [g.id, g.rounds.length, g.outcome])).toEqual([['a', 2, 'Win']])
  })

  it('caps at 60, remembers dropped games by id, and counts a dropped game that is also in the file once', () => {
    for (let i = 0; i < MAX_GAMES + 3; i++) saveRecord(rec(`g${i}`, i % 2 === 0 ? 'Win' : 'Loss'))
    const h = loadHistory()
    expect(h.games).toHaveLength(MAX_GAMES)
    expect(h.games[0]?.id).toBe('g3')
    expect(h.dropped).toEqual({ g0: 'Win', g1: 'Loss', g2: 'Win' })
    const s = summarize(h.games, h.dropped)
    expect(s.played).toBe(MAX_GAMES + 3)
    // g0 is also in the dev file: merged in, it is counted once, not twice.
    const merged = mergeGames(h.games, [rec('g0', 'Win')])
    const s2 = summarize(merged, h.dropped)
    expect(s2.played).toBe(MAX_GAMES + 3)
    expect(s2.won).toBe(s.won)
  })

  it('on a write error drops the oldest games and retries until it fits', () => {
    for (let i = 0; i < 5; i++) saveRecord(rec(`g${i}`, 'Win'))
    store.limit = 3
    saveRecord(rec('new', 'Loss'))
    const h = loadHistory()
    expect(h.games.map((g) => g.id)).toEqual(['g3', 'g4', 'new'].slice(-3))
    expect(Object.keys(h.dropped).sort()).toEqual(['g0', 'g1', 'g2'])
    store.limit = 1
    saveRecord(rec('only', 'Win'))
    expect(loadHistory().games.map((g) => g.id)).toEqual(['only'])
  })

  it('rejects stored records with an unknown outcome', () => {
    store.data.set(HISTORY_KEY, JSON.stringify({ games: [{ ...rec('a'), outcome: 'Draw' }, rec('b')], dropped: { x: 'Nope', y: 'Win' } }))
    const h = loadHistory()
    expect(h.games.map((g) => g.id)).toEqual(['b'])
    expect(h.dropped).toEqual({ y: 'Win' })
  })

  it('needs no crypto.randomUUID to build a record id', () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
    expect((globalThis.crypto as { randomUUID?: unknown }).randomUUID).toBeUndefined()
    const rnd = (): string => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')
    const id = newRecordId(rnd)
    expect(id).toMatch(/^[0-9a-f]{32}$/)
    expect(newRecordId(rnd)).not.toBe(id)
  })

  it('treats corrupt storage as empty and a quota error as harmless', () => {
    store.data.set(HISTORY_KEY, '{not json')
    expect(loadHistory().games).toEqual([])
    store.data.set(HISTORY_KEY, JSON.stringify({ games: 'x', dropped: 4 }))
    expect(loadHistory()).toEqual({ games: [], dropped: {} })
    store.fail = true
    expect(() => saveRecord(rec('q'))).not.toThrow()
  })
})
