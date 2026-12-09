import { describe, expect, it } from 'vitest'
import { callGrid, cardKey, confirmChoices, dashChoices, estimateChoices, passAction, playableKeys } from '../lib/legal'
import { makeView } from './fixtures/views'
import type { Action } from '../types/generated/Action'

const phase = { type: 'Auction', payload: { turn: 0 } } as const
const legal: Action[] = [
  { type: 'Call', payload: { call: { num: 4, trump: 'Spades' } } },
  { type: 'Call', payload: { call: { num: 5, trump: 'NoTrump' } } },
  { type: 'Pass' },
  { type: 'DashDecision', payload: { dash: true } },
  { type: 'DashDecision', payload: { dash: false } },
  { type: 'Confirm' },
  { type: 'Raise', payload: { num: 6 } },
  { type: 'Estimate', payload: { num: 3, super_trump: null } },
  { type: 'Play', payload: { card: { suit: 'Hearts', rank: 'Two' } } },
]

describe('legal', () => {
  it('callGrid contains exactly the Call actions', () => {
    const g = callGrid(makeView(phase, legal))
    expect([...g.keys()]).toEqual(['4:Spades', '5:NoTrump'])
    expect(g.get('4:Spades')).toBe(legal[0])
    expect(callGrid(makeView(phase, [{ type: 'Pass' }])).size).toBe(0)
  })
  it('pass, dash and confirm choices return the same action objects', () => {
    const v = makeView(phase, legal)
    expect(passAction(v)).toBe(legal[2])
    expect(dashChoices(v)).toEqual({ dash: legal[3], continue: legal[4] })
    const c = confirmChoices(v)
    expect(c.confirm).toBe(legal[5])
    expect(c.raises).toEqual([legal[6]])
    expect(confirmChoices(makeView(phase, [])).confirm).toBeUndefined()
  })
  it('estimateChoices includes Super Call only when present', () => {
    expect(estimateChoices(makeView(phase, legal)).superCalls).toEqual([])
    const sup: Action = { type: 'Estimate', payload: { num: 8, super_trump: 'Hearts' } }
    const e = estimateChoices(makeView(phase, [...legal, sup]))
    expect(e.superCalls).toEqual([sup])
    expect(e.options).toHaveLength(1)
  })
  it('playableKeys', () => {
    expect([...playableKeys(makeView(phase, legal))]).toEqual([cardKey({ suit: 'Hearts', rank: 'Two' })])
  })
})
