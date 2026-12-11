import { describe, it, expect } from 'vitest'
import { playersFromView, playersFromRoom } from '../lib/tableHelpers'
import { makeRoom, makeView } from './fixtures/views'

describe('tableHelpers (new protocol)', () => {
  it('playersFromRoom maps occupants, Empty and Away', () => {
    const room = { ...makeRoom('Waiting'), seats: [{ Human: { user_id: 'u', username: 'Ann', connected: false, avatar: { face: 0, color: 0 } } }, 'Bot', 'Empty', 'Empty'] as never }
    const p = playersFromRoom(room)
    expect(p.map((x) => x.name)).toEqual(['Ann', 'Bot 2', '', ''])
    expect(p.map((x) => x.hasJoined)).toEqual([true, true, false, false])
    expect(p[0].away).toBe(true)
    expect(p[1].away).toBe(false)
  })

  it('playersFromView copies server seat info (avoid, dash, call, pass, score)', () => {
    const view = makeView({ type: 'Auction', payload: { turn: 0 } })
    view.seats[1] = { ...view.seats[1], avoid: true, score: 12, tricks: 2 }
    view.seats[2] = { ...view.seats[2], passed: true }
    view.seats[3] = { ...view.seats[3], last_call: { num: 6, trump: 'Hearts' }, dash: false }
    const p = playersFromView(view, makeRoom('InProgress'))
    expect(p[0].name).toBe('Ann')
    expect(p[1]).toMatchObject({ avoid: true, score: 12, tricks: 2 })
    expect(p[2].bidState).toBe('passed')
    expect(p[3]).toMatchObject({ bid: 6, bidSuit: 'hearts', bidState: 'bid', hasDash: false })
  })

  it('PASS shows only in Auction and Confirm; later phases keep bid, tricks and score (D40)', () => {
    const room = makeRoom('InProgress')
    const mk = (phase: Parameters<typeof makeView>[0], estimate: number | null) => {
      const view = makeView(phase)
      view.seats[2] = { ...view.seats[2], passed: true, tricks: 3, score: 7, estimate }
      return playersFromView(view, room)[2]
    }
    expect(mk({ type: 'Auction', payload: { turn: 0 } }, null).bidState).toBe('passed')
    expect(mk({ type: 'Confirm', payload: { leader: 0 } }, null).bidState).toBe('passed')
    expect(mk({ type: 'Estimation', payload: { turn: 2 } }, null).bidState).toBe('waiting')
    const withEstimate = mk({ type: 'Estimation', payload: { turn: 3 } }, 4)
    expect(withEstimate).toMatchObject({ bidState: 'bid', bid: 4, tricks: 3, score: 7 })
    expect(mk({ type: 'Playing', payload: { turn: 2 } }, null).bidState).toBe('waiting')
    expect(mk({ type: 'Playing', payload: { turn: 2 } }, 4)).toMatchObject({ bidState: 'bid', bid: 4, tricks: 3, score: 7 })
  })
})

describe('bot labels (#13)', () => {
  it('gives each bot seat a distinct label, stable across room updates', () => {
    const before = { ...makeRoom('InProgress'), seats: [{ Human: { user_id: 'u', username: 'Ann', connected: true, avatar: { face: 0, color: 0 } } }, 'SamehTheBot', 'Bot', 'Bot'] as never }
    const names = playersFromRoom(before).map((p) => p.name)
    expect(names).toEqual(['Ann', 'SamehTheBot', 'Bot 3', 'Bot 4'])
    expect(new Set(names).size).toBe(4)
    // A human who drops and is replaced by a bot takes that seat's label; other labels do not move.
    const after = { ...before, seats: [{ Human: { user_id: 'u', username: 'Ann', connected: true, avatar: { face: 0, color: 0 } } }, { Human: { user_id: 'v', username: 'Bea', connected: true, avatar: { face: 0, color: 0 } } }, 'SamehTheBot', 'Bot'] as never }
    expect(playersFromRoom(after).map((p) => p.name)).toEqual(['Ann', 'Bea', 'SamehTheBot', 'Bot 4'])
  })
})
