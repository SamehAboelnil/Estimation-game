import { describe, it, expect } from 'vitest'
import { playersFromView, playersFromRoom } from '../lib/tableHelpers'
import { makeRoom, makeView } from './fixtures/views'

describe('tableHelpers (new protocol)', () => {
  it('playersFromRoom maps occupants, Empty and Away', () => {
    const room = { ...makeRoom('Waiting'), seats: [{ Human: { user_id: 'u', username: 'Ann', connected: false } }, 'Bot', 'Empty', 'Empty'] as never }
    const p = playersFromRoom(room)
    expect(p.map((x) => x.name)).toEqual(['Ann', 'Bot', '', ''])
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
})
