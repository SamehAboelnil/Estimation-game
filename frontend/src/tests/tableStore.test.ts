import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTableStore } from '../store/tableStore'
import { SWEEP_MS } from '../config/gameSettings'
import { FakeTransport, makeRoom, makeView } from './fixtures/views'
import type { Event } from '../types/generated/Event'
import type { ServerMsg } from '../types/generated/ServerMsg'

const dash = { type: 'Dash', payload: { turn: 0 } } as const
const viewMsg = (over: { events?: Event[]; deadline_ms?: number | null; round?: number } = {}): ServerMsg => ({
  type: 'View',
  payload: { view: makeView(dash, [], { round: over.round ?? 1 }), events: over.events ?? [], deadline_ms: over.deadline_ms ?? null },
})
const trick = { leader: 0, cards: [], winner: 2 }

let t: FakeTransport
beforeEach(() => {
  vi.spyOn(performance, 'now').mockReturnValue(1000)
  useTableStore.getState().disconnect()
  t = new FakeTransport()
  useTableStore.getState().connect(t)
})
afterEach(() => { vi.restoreAllMocks() })

describe('tableStore', () => {
  it('connect opens the transport and tracks status', () => {
    expect(t.opened).toBe(true)
    expect(useTableStore.getState().status).toBe('connecting')
    t.emitStatus('open')
    expect(useTableStore.getState().status).toBe('open')
  })

  it('stores RoomState, Error and Phrase', () => {
    t.emit({ type: 'RoomState', payload: makeRoom('Waiting') })
    t.emit({ type: 'Error', payload: { code: 'NotYourTurn', message: 'x' } })
    t.emit({ type: 'Phrase', payload: { seat: 2, phrase: 'Hello' } })
    const s = useTableStore.getState()
    expect(s.room?.status).toBe('Waiting')
    expect(s.error?.code).toBe('NotYourTurn')
    expect(s.phrases).toEqual([{ seat: 2, phrase: 'Hello', at: 1000 }])
  })

  it('ingest(View) sets deadlineAt from deadline_ms and clears on null', () => {
    t.emit(viewMsg({ deadline_ms: 5000 }))
    expect(useTableStore.getState().deadlineAt).toBe(6000)
    t.emit(viewMsg({ deadline_ms: null }))
    expect(useTableStore.getState().deadlineAt).toBeNull()
  })

  it('sets previewUntil only when the round changes', () => {
    t.emit(viewMsg())
    const first = useTableStore.getState().previewUntil
    expect(first).toBe(1000 + 10_000)
    vi.spyOn(performance, 'now').mockReturnValue(2000)
    t.emit(viewMsg())
    expect(useTableStore.getState().previewUntil).toBe(first)
    t.emit(viewMsg({ round: 2 }))
    expect(useTableStore.getState().previewUntil).toBe(12_000)
  })

  it('TrickWon sets sweep', () => {
    t.emit(viewMsg({ events: [{ type: 'TrickWon', payload: { trick, number: 1 } }] }))
    expect(useTableStore.getState().sweep).toEqual({ trick, until: 1000 + SWEEP_MS })
  })

  it('events queue FIFO and takeEvents drains', () => {
    const a: Event = { type: 'Passed', payload: { seat: 1 } }
    const b: Event = { type: 'Passed', payload: { seat: 2 } }
    const c: Event = { type: 'Passed', payload: { seat: 3 } }
    t.emit(viewMsg({ events: [a, b] }))
    t.emit(viewMsg({ events: [c] }))
    expect(useTableStore.getState().takeEvents()).toEqual([a, b, c])
    expect(useTableStore.getState().takeEvents()).toEqual([])
  })

  it('act, sayPhrase and leave send client messages', () => {
    const action = { type: 'Pass' } as const
    useTableStore.getState().act(action)
    useTableStore.getState().sayPhrase('Thanks')
    useTableStore.getState().leave()
    expect(t.sent).toEqual([
      { type: 'Act', payload: { action } },
      { type: 'Phrase', payload: { phrase: 'Thanks' } },
      { type: 'Leave' },
    ])
    expect(t.closed).toBe(true)
    expect(useTableStore.getState().transport).toBeNull()
  })

  it('disconnect unsubscribes and resets', () => {
    t.emit(viewMsg())
    useTableStore.getState().disconnect()
    t.emit(viewMsg())
    expect(useTableStore.getState().view).toBeNull()
  })
})

describe('tableStore history (Verify deal)', () => {
  const hand13 = Array.from({ length: 13 }, () => ({ suit: 'Spades' as const, rank: 'Two' as const }))
  const send = (view: ReturnType<typeof makeView>, events: Event[] = []) =>
    t.emit({ type: 'View', payload: { view, events, deadline_ms: null } })

  it('captures commitment and hand at the deal, then tricks and seed at the reveal', () => {
    send(makeView(dash, [], { round: 1, hand: hand13, deal_commitment: 'c1' }))
    const tricks = [{ leader: 0, cards: [], winner: 1 }]
    send(makeView(dash, [], { round: 1, hand: [], deal_commitment: 'c1', round_tricks: tricks }), [
      { type: 'DealRevealed', payload: { round: 1, seed: 's1', commitment: 'c1' } },
    ])
    const [r] = useTableStore.getState().history
    expect(r).toMatchObject({ round: 1, commitment: 'c1', seed: 's1', void: false })
    expect(r.handAtDeal).toEqual(hand13)
    expect(r.tricks).toEqual(tricks)
  })

  it('marks void rounds and keeps one record per round', () => {
    send(makeView(dash, [], { round: 1, hand: hand13, deal_commitment: 'c1' }))
    send(makeView(dash, [], { round: 1, hand: hand13, deal_commitment: 'c1' }), [
      { type: 'RoundVoid', payload: { round: 1, next_multiplier: 2 } },
      { type: 'DealRevealed', payload: { round: 1, seed: 's1', commitment: 'c1' } },
    ])
    send(makeView(dash, [], { round: 2, hand: hand13, deal_commitment: 'c2' }))
    const h = useTableStore.getState().history
    expect(h.map((r) => r.round)).toEqual([1, 2])
    expect(h[0].void).toBe(true)
    expect(h[1].seed).toBeNull()
  })

  it('reconnect mid-round: handAtDeal is null', () => {
    send(makeView(dash, [], { round: 3, hand: hand13.slice(0, 9), deal_commitment: 'c3', round_tricks: [{ leader: 0, cards: [], winner: 1 }] }))
    expect(useTableStore.getState().history[0].handAtDeal).toBeNull()
    expect(useTableStore.getState().history[0].commitment).toBe('c3')
  })

  it('is cleared on disconnect', () => {
    send(makeView(dash, [], { round: 1, hand: hand13, deal_commitment: 'c1' }))
    useTableStore.getState().disconnect()
    expect(useTableStore.getState().history).toEqual([])
  })
})
