import { describe, expect, it } from 'vitest'
import { balance, finalRows, isMyTurn, scoreRows, seatNames, turnSeat, uiPhaseOf } from '../lib/viewSelectors'
import { makeRoom, makeView, seatInfo, tiedFinal, workedExample } from './fixtures/views'
import type { Phase } from '../types/generated/Phase'

describe('uiPhaseOf', () => {
  const inProgress = makeRoom('InProgress')
  const cases: [Phase, string][] = [
    [{ type: 'Dash', payload: { turn: 0 } }, 'dash'],
    [{ type: 'Auction', payload: { turn: 0 } }, 'auction'],
    [{ type: 'Confirm', payload: { leader: 0 } }, 'confirm'],
    [{ type: 'Estimation', payload: { turn: 0 } }, 'estimation'],
    [{ type: 'Playing', payload: { turn: 0 } }, 'playing'],
    [{ type: 'RoundOver' }, 'roundEnd'],
    [{ type: 'GameOver' }, 'gameEnd'],
  ]
  it.each(cases)('maps %j', (phase, name) => {
    expect(uiPhaseOf(inProgress, makeView(phase), null, 0)).toBe(name)
  })

  it('maps room status', () => {
    const v = makeView({ type: 'Dash', payload: { turn: 0 } })
    expect(uiPhaseOf(null, null, null, 0)).toBe('connecting')
    expect(uiPhaseOf(makeRoom('Waiting'), null, null, 0)).toBe('waiting')
    expect(uiPhaseOf(makeRoom('Starting'), null, null, 0)).toBe('starting')
    expect(uiPhaseOf(inProgress, null, null, 0)).toBe('connecting')
    expect(uiPhaseOf(makeRoom('Finished'), null, null, 0)).toBe('gameEnd')
    expect(uiPhaseOf(makeRoom('Waiting'), v, null, 0)).toBe('waiting')
  })

  it('previews only before the first action of a round', () => {
    const fresh = makeView({ type: 'Dash', payload: { turn: 0 } })
    expect(uiPhaseOf(inProgress, fresh, 100, 50)).toBe('preview')
    expect(uiPhaseOf(inProgress, fresh, 100, 100)).toBe('dash')
    const acted = makeView({ type: 'Auction', payload: { turn: 0 } }, [], {
      seats: [0, 1, 2, 3].map((s) => seatInfo(s, s === 1 ? { dash: false } : {})),
    })
    expect(uiPhaseOf(inProgress, acted, 100, 50)).toBe('auction')
    const playing = makeView({ type: 'Playing', payload: { turn: 0 } })
    expect(uiPhaseOf(inProgress, playing, 100, 50)).toBe('playing')
  })
})

describe('turn and balance', () => {
  it('turnSeat / isMyTurn', () => {
    expect(turnSeat(makeView({ type: 'Confirm', payload: { leader: 2 } }))).toBe(2)
    expect(turnSeat(makeView({ type: 'RoundOver' }))).toBeNull()
    expect(isMyTurn(makeView({ type: 'Playing', payload: { turn: 0 } }))).toBe(true)
    expect(isMyTurn(makeView({ type: 'Playing', payload: { turn: 3 } }))).toBe(false)
  })
  it('balance', () => {
    const p: Phase = { type: 'Playing', payload: { turn: 0 } }
    expect(balance(makeView(p))).toBeNull()
    expect(balance(makeView(p, [], { estimate_total: 10, over_under: 'Under' }))).toEqual({ over_under: 'Under', n: 3 })
  })
})

describe('rows', () => {
  const names = seatNames(makeRoom('InProgress'))
  it('seatNames', () => expect(names).toEqual(['Ann', 'SamehTheBot', 'Bot 3', 'Bot 4']))
  it('scoreRows reproduces the worked example', () => {
    const rows = scoreRows(workedExample, names)
    expect(rows.map((r) => r.total)).toEqual([35, -1, -1, -1])
    expect(rows[0]).toMatchObject({ name: 'Ann', role: 'Caller', made: true, scoreAfter: 35 })
  })
  it('finalRows ties share rank 1', () => {
    const rows = finalRows(tiedFinal, names, 0)
    expect(rows.map((r) => [r.seat, r.rank])).toEqual([[1, 1], [2, 1], [0, 3], [3, 4]])
    expect(rows.filter((r) => r.winner).map((r) => r.seat)).toEqual([1, 2])
    expect(rows.find((r) => r.isMe)?.seat).toBe(0)
  })
})
