import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within, act } from '@testing-library/react'
import { PlayingTable } from '../components/PlayingTable'
import { useTableStore } from '../store/tableStore'
import { makeRoom, makeView, seedTable } from './fixtures/views'
import type { Action } from '../types/generated/Action'
import type { Card } from '../types/generated/Card'

vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => null }))
const sound = vi.hoisted(() => vi.fn())
vi.mock('../lib/sounds', () => ({ playSound: sound, resumeAudio: vi.fn() }))

const spadeAce: Card = { suit: 'Spades', rank: 'Ace' }
const heartTwo: Card = { suit: 'Hearts', rank: 'Two' }
const play = (card: Card): Action => ({ type: 'Play', payload: { card } })
const playing = (turn: number) => ({ type: 'Playing', payload: { turn } }) as const

beforeEach(() => {
  sound.mockClear()
  useTableStore.getState().disconnect()
})

describe('PlayingTable', () => {
  it('only playable cards are enabled; clicking one sends Play with the legal action', async () => {
    const t = await seedTable(makeView(playing(0), [play(spadeAce)], { trump: 'Hearts' }), makeRoom('InProgress'))
    render(<PlayingTable />)
    expect(screen.getByTestId('hand-card-Spades-Ace').getAttribute('data-playable')).toBe('true')
    expect(screen.getByTestId('hand-card-Hearts-Two').getAttribute('data-playable')).toBe('false')
    fireEvent.click(screen.getByTestId('hand-card-Spades-Ace').firstElementChild as HTMLElement)
    expect(t.sent).toEqual([{ type: 'Act', payload: { action: play(spadeAce) } }])
  })

  it('must follow: the label names the led suit and a tap on an illegal card shakes it and says why', async () => {
    const led = makeView(playing(0), [play(heartTwo)], { trump: 'Spades', current_trick: [{ seat: 3, card: { suit: 'Hearts', rank: 'Nine' } }] })
    await seedTable(led, makeRoom('InProgress'))
    render(<PlayingTable />)
    expect(screen.getByTestId('your-turn').textContent).toContain('play a heart')
    fireEvent.click(screen.getByTestId('hand-card-Spades-Ace').firstElementChild as HTMLElement)
    expect(screen.getByTestId('follow-hint').textContent).toBe('You must follow hearts.')
    expect(screen.queryByTestId('avoid-badge')).toBeNull()
    expect(sound).not.toHaveBeenCalled()
    expect(screen.getByTestId('hand-card-Spades-Ace').className).toContain('card-shake')
  })

  it('the instruction pill carries the turn line, swaps to the warning for 2.4s, and never shows the warning when any card is legal', async () => {
    vi.useFakeTimers()
    try {
      const led = makeView(playing(0), [play(heartTwo)], { trump: 'Spades', current_trick: [{ seat: 3, card: { suit: 'Hearts', rank: 'Nine' } }] })
      await seedTable(led, makeRoom('InProgress'))
      render(<PlayingTable />)
      const pill = () => screen.getByTestId('instruction-slot').querySelector('[data-testid="instruction-line"]')
      expect(pill()?.getAttribute('data-tone')).toBe('turn')
      expect(within(screen.getByTestId('instruction-slot')).getByTestId('your-turn')).toBeTruthy()
      fireEvent.click(screen.getByTestId('hand-card-Spades-Ace').firstElementChild as HTMLElement)
      expect(pill()?.getAttribute('data-tone')).toBe('warn')
      act(() => { vi.advanceTimersByTime(2399) })
      expect(screen.queryByTestId('follow-hint')).not.toBeNull()
      act(() => { vi.advanceTimersByTime(2) })
      expect(screen.queryByTestId('follow-hint')).toBeNull()
      expect(pill()?.getAttribute('data-tone')).toBe('turn')
    } finally {
      vi.useRealTimers()
    }
  })

  it('no pill while another seat is to play', async () => {
    await seedTable(makeView(playing(2), [], { trump: 'Hearts' }), makeRoom('InProgress'))
    render(<PlayingTable />)
    expect(screen.queryByTestId('instruction-line')).toBeNull()
  })

  it('cannot follow: the label says play any card', async () => {
    await seedTable(makeView(playing(0), [play(spadeAce), play(heartTwo)], { trump: 'Spades', current_trick: [{ seat: 3, card: { suit: 'Clubs', rank: 'Nine' } }] }), makeRoom('InProgress'))
    render(<PlayingTable />)
    expect(screen.getByTestId('your-turn').textContent).toContain('play any card')
  })

  it('an illegal card shows only the Avoid hint and sends nothing', async () => {
    const t = await seedTable(makeView(playing(0), [play(spadeAce)], { trump: 'Hearts' }), makeRoom('InProgress'))
    render(<PlayingTable />)
    fireEvent.click(screen.getByTestId('hand-card-Hearts-Two').firstElementChild as HTMLElement)
    expect(t.sent).toEqual([])
    expect(screen.queryByTestId('avoid-badge')).toBeNull()
    expect(sound).not.toHaveBeenCalled()
  })

  it('does nothing when it is not my turn', async () => {
    const t = await seedTable(makeView(playing(2), [], { trump: 'Hearts' }), makeRoom('InProgress'))
    render(<PlayingTable />)
    fireEvent.click(screen.getByTestId('hand-card-Spades-Ace').firstElementChild as HTMLElement)
    expect(t.sent).toEqual([])
    expect(screen.queryByTestId('your-turn')).toBeNull()
  })

  it('pot shows current_trick in fixed slots; the sweep trick while active', async () => {
    const view = makeView(playing(0), [], {
      trump: 'Hearts',
      current_trick: [{ seat: 1, card: { suit: 'Clubs', rank: 'Five' } }],
    })
    await seedTable(view, makeRoom('InProgress'))
    const { rerender } = render(<PlayingTable />)
    expect(within(screen.getByTestId('pot-slot-1')).getAllByText('5').length).toBeGreaterThan(0)
    expect(screen.getByTestId('pot-slot-0').children).toHaveLength(0)
    useTableStore.setState({
      sweep: {
        trick: { leader: 0, winner: 3, cards: [0, 1, 2, 3].map((seat) => ({ seat, card: { suit: 'Diamonds', rank: 'Nine' } as Card })) },
        until: performance.now() + 60_000,
      },
    })
    rerender(<PlayingTable />)
    for (const rel of [0, 1, 2, 3]) expect(screen.getByTestId(`pot-slot-${rel}`).children).toHaveLength(1)
  })

  it('shows the trump indicator with the server balance, and the last trick face up', async () => {
    const view = makeView(playing(1), [], {
      trump: 'Hearts', over_under: 'Over', estimate_total: 16,
      last_trick: { leader: 0, winner: 1, cards: [{ seat: 0, card: spadeAce }, { seat: 1, card: heartTwo }] },
    })
    await seedTable(view, makeRoom('InProgress'))
    render(<PlayingTable />)
    expect(screen.getByTestId('trump-symbol').textContent).toBe('♥')
    expect(screen.getByTestId('trump-balance').textContent).toBe('+3')
    expect(screen.getAllByTestId('last-trick-card')).toHaveLength(2)
    expect(screen.getByTestId('over-under-pill').textContent).toBe('OVER')
  })

  it('Under shows a minus balance', async () => {
    await seedTable(makeView(playing(1), [], { trump: 'NoTrump', over_under: 'Under', estimate_total: 10 }), makeRoom('InProgress'))
    render(<PlayingTable />)
    expect(screen.getByTestId('trump-symbol').textContent).toBe('☀')
    expect(screen.getByTestId('trump-balance').textContent).toBe('−3')
  })
})

describe('SamehTheBot is named in full', () => {
  it('seat label and score widget do not truncate his name at phone width', async () => {
    const room = { ...makeRoom('InProgress'), seats: [{ Human: { user_id: 'u0', username: 'Ann', connected: true, avatar: { face: 0, color: 0 } } }, 'SamehTheBot', 'Bot', 'Bot'] as never }
    await seedTable(makeView(playing(0), [play(spadeAce)], { trump: 'Hearts' }), room)
    render(<PlayingTable />)
    const seat = within(screen.getByTestId('seat-1')).getByText('SamehTheBot')
    expect(seat.className).toContain('max-w-[104px]')
    const cell = within(screen.getByTestId('score-widget-row-1')).getByText('SamehTheBot')
    expect(cell.style.maxWidth).toBe('92px')
  })
})
