import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import { act } from 'react'
import { soundForEvent, useGameSounds } from '../hooks/useGameSounds'
import { useTableStore } from '../store/tableStore'
import { makeView, workedExample } from './fixtures/views'
import type { Event } from '../types/generated/Event'

const play = vi.hoisted(() => vi.fn())
vi.mock('../lib/sounds', () => ({ playSound: play, resumeAudio: vi.fn() }))

const card = { suit: 'Spades', rank: 'Ace' } as const
const trick = { leader: 0, winner: 1, cards: [{ seat: 0, card }] }

function Probe() { useGameSounds(); return null }

beforeEach(() => { play.mockClear(); useTableStore.getState().disconnect() })

describe('event sounds', () => {
  it('maps events to sounds', () => {
    expect(soundForEvent({ type: 'CardPlayed', payload: { seat: 0, card } }, 0)).toBe('play')
    expect(soundForEvent({ type: 'TrickWon', payload: { trick, number: 1 } }, 0)).toBe('trick')
    expect(soundForEvent({ type: 'Avoid', payload: { seat: 1, led: 'Hearts' } }, 0)).toBe('avoid')
    expect(soundForEvent({ type: 'RoundScored', payload: { result: workedExample } }, 0)).toBe('win')
    expect(soundForEvent({ type: 'RoundScored', payload: { result: workedExample } }, 1)).toBe('fail')
    expect(soundForEvent({ type: 'Passed', payload: { seat: 1 } }, 0)).toBeNull()
  })

  it('the hook drains the store FIFO and plays each sound once', () => {
    render(<Probe />)
    const events: Event[] = [
      { type: 'CardPlayed', payload: { seat: 0, card } },
      { type: 'Avoid', payload: { seat: 1, led: 'Hearts' } },
      { type: 'TrickWon', payload: { trick, number: 1 } },
    ]
    act(() => { useTableStore.setState({ events }) })
    expect(play.mock.calls.map((c) => c[0])).toEqual(['play', 'avoid', 'trick'])
    expect(useTableStore.getState().events).toEqual([])
  })

  it('ingest records RoundVoid in the store', () => {
    useTableStore.getState().ingest({ type: 'View', payload: { view: makeView({ type: 'Dash', payload: { turn: 0 } }), events: [{ type: 'RoundVoid', payload: { round: 5, next_multiplier: 2 } }], deadline_ms: null } })
    expect(useTableStore.getState().voided).toEqual({ round: 5, nextMultiplier: 2 })
  })
})
