import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { TableShell } from '../components/TableShell'
import { DEFAULT_AVATAR_URL } from '../lib/avatars'
import { useTableStore } from '../store/tableStore'
import { makeRoom, makeView, seedTable } from './fixtures/views'
import type { Card } from '../types/generated/Card'
import type { CompletedTrick } from '../types/generated/CompletedTrick'

vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => null }))

const unsorted: Card[] = [
  { suit: 'Diamonds', rank: 'Two' }, { suit: 'Hearts', rank: 'Three' }, { suit: 'Spades', rank: 'Two' },
  { suit: 'Clubs', rank: 'King' }, { suit: 'Hearts', rank: 'King' }, { suit: 'Spades', rank: 'Ace' },
]

const trick: CompletedTrick = {
  leader: 0, winner: 0,
  cards: [
    { seat: 0, card: { suit: 'Spades', rank: 'Ace' } }, { seat: 1, card: { suit: 'Spades', rank: 'Four' } },
    { seat: 2, card: { suit: 'Spades', rank: 'Three' } }, { seat: 3, card: { suit: 'Spades', rank: 'Five' } },
  ],
}

const playing = { type: 'Playing', payload: { turn: 0 } } as const

beforeEach(() => {
  useTableStore.getState().disconnect()
})

describe('TableShell hand', () => {
  it('renders the hand sorted spades, hearts, clubs, diamonds, Ace first', async () => {
    await seedTable(makeView(playing, [], { hand: unsorted }), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    const ids = Array.from(screen.getByTestId('my-hand').children).map((e) => e.getAttribute('data-testid'))
    expect(ids).toEqual([
      'hand-card-Spades-Ace', 'hand-card-Spades-Two', 'hand-card-Hearts-King', 'hand-card-Hearts-Three',
      'hand-card-Clubs-King', 'hand-card-Diamonds-Two',
    ])
  })
})

describe('TableShell chrome', () => {
  it('shows an empty LAST TRICK placeholder (no card backs) before any trick', async () => {
    await seedTable(makeView(playing), makeRoom('InProgress'))
    render(<TableShell testId="t" lastTrick={null} />)
    const box = screen.getByTestId('last-trick-empty')
    expect(box.children).toHaveLength(4)
    expect(box.querySelectorAll('img, svg')).toHaveLength(0)
    expect(screen.queryAllByTestId('last-trick-card')).toHaveLength(0)
  })

  it('shows four face-up cards after a trick', async () => {
    await seedTable(makeView(playing), makeRoom('InProgress'))
    render(<TableShell testId="t" lastTrick={trick} />)
    expect(screen.getAllByTestId('last-trick-card')).toHaveLength(4)
    expect(screen.queryByTestId('last-trick-empty')).toBeNull()
  })

  it('every seat uses the default avatar image', async () => {
    await seedTable(makeView(playing), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    for (const s of [0, 1, 2, 3]) {
      const img = screen.getByTestId(`seat-${s}`).querySelector('img')
      expect(img?.getAttribute('src')).toBe(DEFAULT_AVATAR_URL)
    }
    expect(DEFAULT_AVATAR_URL.length).toBeGreaterThan(20)
  })

  it('has no gear or info button', async () => {
    await seedTable(makeView(playing), makeRoom('InProgress'))
    const { container } = render(<TableShell testId="t" />)
    expect(container.querySelector('svg.lucide-settings')).toBeNull()
    expect(container.querySelector('svg.lucide-info')).toBeNull()
  })

  it('layers: seats z-10, centre z-20, overlay z-30', async () => {
    await seedTable(makeView(playing), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    expect(screen.getByTestId('table-center').className).toContain('z-20')
    expect(screen.getByTestId('table-overlay').className).toContain('z-30')
    for (const s of [0, 1, 2, 3]) expect(screen.getByTestId(`seat-${s}`).className).toContain('z-10')
  })
})
