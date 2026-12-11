// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import { initWasmNode } from './wasmNode'
import { WasmEngine } from '../wasm/engine'
import { DEFAULT_PACING, LocalHost, type Clock, type Engine } from '../transport/localHost'
import type { ServerMsg } from '../types/generated/ServerMsg'
import type { ViewMsg } from '../types/generated/ViewMsg'

interface Timer {
  id: number
  at: number
  delay: number
  fn: () => void
}

class FakeClock implements Clock {
  now = 0
  timers: Timer[] = []
  private n = 0
  setTimeout(fn: () => void, ms: number): unknown {
    const t = { id: ++this.n, at: this.now + ms, delay: ms, fn }
    this.timers.push(t)
    return t.id
  }
  clearTimeout(h: unknown): void {
    this.timers = this.timers.filter((t) => t.id !== h)
  }
  next(): Timer | undefined {
    return [...this.timers].sort((a, b) => a.at - b.at || a.id - b.id)[0]
  }
  /** Runs the earliest timer; false when none is pending. */
  step(): boolean {
    const t = this.next()
    if (t === undefined) return false
    this.timers = this.timers.filter((x) => x !== t)
    this.now = t.at
    t.fn()
    return true
  }
  advance(ms: number): void {
    const end = this.now + ms
    for (let t = this.next(); t !== undefined && t.at <= end; t = this.next()) this.step()
    this.now = end
  }
}

let seedCounter = 0
const seed = (): string => (++seedCounter).toString(16).padStart(64, '0')

function make(avatar?: { face: number; color: number }): { host: LocalHost; clock: FakeClock; out: ServerMsg[]; engine: Engine } {
  const clock = new FakeClock()
  const out: ServerMsg[] = []
  const engine: Engine = new WasmEngine(seed(), seed())
  const host = new LocalHost({
    engine,
    username: 'Me',
    avatar,
    clock,
    pacing: DEFAULT_PACING,
    newSeedHex: seed,
    emit: (m) => out.push(m),
  })
  return { host, clock, out, engine }
}

describe('LocalHost', () => {
  beforeAll(() => initWasmNode())

  it('seats the human with the given avatar and re-announces the room when it changes', () => {
    const { host, out } = make({ face: 5, color: 7 })
    host.start()
    const seat0 = (m: ServerMsg | undefined): unknown => (m?.type === 'RoomState' ? m.payload.seats[0] : undefined)
    expect(seat0(out[0])).toMatchObject({ Human: { avatar: { face: 5, color: 7 } } })
    host.setAvatar({ face: 9, color: 2 })
    expect(seat0(out[out.length - 1])).toMatchObject({ Human: { avatar: { face: 9, color: 2 } } })
  })

  it('plays a full game with the human on safeAction, with AD33 pacing', () => {
    const { host, clock, out, engine } = make()
    host.start()
    expect(out[0]?.type).toBe('RoomState')
    expect(out[1]?.type).toBe('View')
    expect(clock.next()?.delay).toBe(10000) // round's first bot decision
    let sawTrick = false
    let sawRoundOver = false
    let sawBot = false
    for (let i = 0; i < 20000; i++) {
      const last = out[out.length - 1]
      if (last?.type === 'RoomState' && last.payload.status === 'Finished') break
      const me = engine.toAct()
      if (me === 0) {
        const a = engine.safeAction(0)
        expect(a).not.toBeNull()
        if (a) host.receive({ type: 'Act', payload: { action: a } })
        continue
      }
      expect(clock.step()).toBe(true)
      const m = out[out.length - 1]
      if (m?.type !== 'View') continue
      const ev = m.payload.events
      const t = clock.next()
      if (ev.some((e) => e.type === 'RoundScored' || e.type === 'RoundVoid')) {
        if (m.payload.view.phase.type === 'RoundOver') {
          expect(t?.delay).toBe(5000)
          sawRoundOver = true
        }
      } else if (ev.some((e) => e.type === 'TrickWon') && engine.toAct() !== null && engine.toAct() !== 0) {
        expect(t?.delay).toBe(2000)
        sawTrick = true
      } else if (ev.length > 0 && !ev.some((e) => e.type === 'RoundStarted') && engine.toAct() !== null && engine.toAct() !== 0) {
        expect(t?.delay).toBe(engine.view(0).phase.type === 'Dash' ? 1600 : 900)
        sawBot = true
      }
    }
    expect(sawTrick && sawRoundOver && sawBot).toBe(true)
    const last = out[out.length - 1]
    expect(last?.type === 'RoomState' && last.payload.status).toBe('Finished')
    const views = out.filter((m): m is Extract<ServerMsg, { type: 'View' }> => m.type === 'View')
    expect(views[views.length - 1]?.payload.view.round).toBe(18)
    expect(views[views.length - 1]?.payload.view.phase.type).toBe('GameOver')
    for (const m of out) {
      expect(['RoomState', 'View', 'Error', 'Phrase']).toContain(m.type)
      if (m.type === 'View') {
        const p: ViewMsg = m.payload
        expect(p.view.seat).toBe(0)
        expect(p.deadline_ms).toBeNull()
      }
    }
  }, 120000)

  it('answers an illegal Act with one Error and no state change', () => {
    const { host, out, engine } = make()
    host.start()
    const before = out.length
    const view = JSON.stringify(engine.view(0))
    host.receive({ type: 'Act', payload: { action: { type: 'Pass' } } })
    expect(out).toHaveLength(before + 1)
    const e = out[before]
    expect(e?.type === 'Error' && e.payload.code).toBe('NotYourTurn')
    expect(JSON.stringify(engine.view(0))).toBe(view)
  })

  it('echoes a phrase at most once per 3 s', () => {
    const { host, clock, out } = make()
    host.start()
    const count = (): number => out.filter((m) => m.type === 'Phrase').length
    host.receive({ type: 'Phrase', payload: { phrase: 'Hello' } })
    clock.advance(1000)
    host.receive({ type: 'Phrase', payload: { phrase: 'Thanks' } })
    expect(count()).toBe(1)
    clock.advance(2100)
    host.receive({ type: 'Phrase', payload: { phrase: 'Thanks' } })
    expect(count()).toBe(2)
  })

  it('seats exactly one SamehTheBot, at samehSeat(), in every new game', () => {
    for (let i = 0; i < 2; i++) {
      const { host, out, engine } = make()
      host.start()
      const first = out[0]
      expect(first?.type).toBe('RoomState')
      if (first?.type !== 'RoomState') return
      const seats = first.payload.seats
      expect(seats.filter((s) => s === 'SamehTheBot')).toHaveLength(1)
      expect(seats[engine.samehSeat()]).toBe('SamehTheBot')
      expect(seats[0]).toMatchObject({ Human: { username: 'Me' } })
      expect(seats.filter((s) => s === 'Bot')).toHaveLength(2)
    }
  })

  it('stops on Leave', () => {
    const { host, clock, out } = make()
    host.start()
    host.receive({ type: 'Leave' })
    const n = out.length
    expect(clock.next()).toBeUndefined()
    host.receive({ type: 'Ping' })
    expect(out).toHaveLength(n)
  })
})
