import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { TableShell } from '../components/TableShell'
import { SAMEH_AVATAR_URL, avatarUrl, botAvatarUrl } from '../lib/avatars'
import { useTableStore } from '../store/tableStore'
import { cardMetrics } from '../lib/cardMetrics'
import { makeRoom, makeView, seatInfo, seedTable } from './fixtures/views'
import type { Card } from '../types/generated/Card'
import type { CompletedTrick } from '../types/generated/CompletedTrick'

vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => <i data-testid="chat" /> }))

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
  it('chat={false} hides the phrase button', async () => {
    await seedTable(makeView(playing), makeRoom('InProgress'))
    const { unmount } = render(<TableShell testId="t" />)
    expect(screen.queryByTestId('chat')).not.toBeNull()
    unmount()
    render(<TableShell testId="t" chat={false} />)
    expect(screen.queryByTestId('chat')).toBeNull()
  })

  it('illegal cards are dark and opaque (no see-through art), legal ones rise 14% of the card height with a gold ring', async () => {
    await seedTable(makeView(playing), makeRoom('InProgress'))
    render(<TableShell testId="t" playable={new Set(['Spades:Ace'])} />)
    const dim = screen.getByTestId('hand-card-Hearts-Two')
    expect(dim.style.opacity).toBe('')
    expect(dim.style.filter).toBe('brightness(0.5) saturate(0.5)')
    expect(screen.getByTestId('hand-card-Spades-Ace').style.filter).toBe('')
    expect(screen.getByTestId('hand-card-Spades-Ace').style.boxShadow).toContain('#E8C96A')
    expect(dim.style.boxShadow).toBe('')
    const ty = (id: string) => Number(/translateY\((-?[\d.]+)px\)/.exec(screen.getByTestId(id).style.transform)?.[1])
    // Same distance from the middle of a 2-card hand, so the difference is exactly the lift.
    const lift = Math.round(0.14 * cardMetrics({ widthPx: window.innerWidth, heightPx: window.innerHeight }, 'normal').ch)
    expect(ty('hand-card-Hearts-Two') - ty('hand-card-Spades-Ace')).toBe(lift)
  })

  it('has no LAST TRICK box before the first trick (it would cover a seat)', async () => {
    await seedTable(makeView(playing), makeRoom('InProgress'))
    render(<TableShell testId="t" lastTrick={null} />)
    expect(screen.queryByTestId('last-trick-box')).toBeNull()
  })

  it('scales the LAST TRICK box down below sm so it clears the round pill and across seat (R7)', async () => {
    await seedTable(makeView(playing), makeRoom('InProgress'))
    render(<TableShell testId="t" lastTrick={trick} />)
    const cls = screen.getByTestId('last-trick-box').className
    expect(cls).toContain('origin-top-right')
    expect(cls).toContain('scale-50')
    expect(cls).toContain('sm:scale-100')
  })

  it('shows four face-up cards after a trick', async () => {
    await seedTable(makeView(playing), makeRoom('InProgress'))
    render(<TableShell testId="t" lastTrick={trick} />)
    expect(screen.getAllByTestId('last-trick-card')).toHaveLength(4)
    expect(screen.queryByTestId('last-trick-empty')).toBeNull()
  })

  it('each seat shows its own picture: person, SamehTheBot, one robot per bot seat', async () => {
    await seedTable(makeView(playing), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    const src = (s: number) => screen.getByTestId(`seat-${s}`).querySelector('img')?.getAttribute('src')
    expect(src(0)).toBe(avatarUrl({ face: 0, color: 0 }))
    expect(src(1)).toBe(SAMEH_AVATAR_URL)
    expect(src(2)).toBe(botAvatarUrl(2))
    expect(src(3)).toBe(botAvatarUrl(3))
    expect(new Set([src(0), src(1), src(2), src(3)]).size).toBe(4)
  })

  it('every seat shows its score as a chip (red with a minus below zero) and King and Kouz marks with their names', async () => {
    const seats = [0, 1, 2, 3].map((s) => seatInfo(s, s === 0 ? { score: 120, standing: 'King' } : s === 3 ? { score: -15, standing: 'Kouz' } : {}))
    await seedTable(makeView(playing, [], { seats }), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    expect(within(screen.getByTestId('seat-0')).getByTestId('score-chip').textContent).toBe('120')
    const kouzChip = within(screen.getByTestId('seat-3')).getByTestId('score-chip')
    expect(kouzChip.textContent).toBe('-15')
    expect(kouzChip.style.background).toContain('220, 38, 38')
    expect(screen.getByRole('img', { name: 'King, leading with 120 points' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Kouz, last with -15 points' })).toBeTruthy()
    expect(screen.getAllByTestId(/^(king|kouz)-mark$/)).toHaveLength(2)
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

describe('TableShell bottom band (#11, #14)', () => {
  it('with a hand, the local seat sits in the strip above the cards (never inside the hand row), beside the instruction line', async () => {
    await seedTable(makeView(playing, [], { hand: unsorted }), makeRoom('InProgress'))
    render(<TableShell testId="t" instruction={<i data-testid="line" />} />)
    const strip = screen.getByTestId('table-strip')
    expect(strip.contains(screen.getByTestId('seat-0'))).toBe(true)
    expect(strip.contains(screen.getByTestId('line'))).toBe(true)
    expect(screen.getByTestId('my-hand').contains(screen.getByTestId('seat-0'))).toBe(false)
    expect(strip.className).toContain('land:flex-row-reverse')
    expect(screen.queryByTestId('cards-placeholder')).toBeNull()
  })

  it('before the deal, the seat stacks under the placeholder instead of sharing its line, in normal flow', async () => {
    await seedTable(null, makeRoom('Waiting'))
    render(<TableShell testId="t" showHand={false} />)
    const band = screen.getByTestId('table-band')
    expect(band.className).toContain('flex-col-reverse')
    expect(screen.getByTestId('cards-placeholder')).toBeTruthy()
    const cls = screen.getByTestId('seat-0').className
    expect(cls).not.toContain('absolute')
    expect(band.contains(screen.getByTestId('seat-0'))).toBe(true)
  })

  it('the table is a column: the band takes its own height, so it cannot be pushed off screen', async () => {
    await seedTable(null, makeRoom('Waiting'))
    render(<TableShell testId="t" showHand={false} />)
    expect(screen.getByTestId('t').className).toContain('flex-col')
    expect(screen.getByTestId('table-band').className).toContain('shrink-0')
    expect(screen.getByTestId('table-middle').className).toContain('min-h-0')
  })
})

describe('TableShell top-left corner (#10)', () => {
  it('keeps the left opponent below the score widget band (same slot height as the right opponent)', async () => {
    await seedTable(makeView(playing), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    const left = screen.getByTestId('seat-3').className
    const right = screen.getByTestId('seat-1').className
    const tops = (c: string) => c.split(' ').filter((x) => x.includes('top-[') && !x.startsWith('land:')).sort()
    expect(tops(left)).toEqual(tops(right))
    expect(left).not.toMatch(/top-\[1[0-9]%\]/)
  })
})

describe('TableShell landscape (D68)', () => {
  it('has no rotate hint; the top bar floats and the seat strip sits beside the instruction line in land:', async () => {
    await seedTable(makeView(playing, [], { hand: unsorted }), makeRoom('InProgress'))
    const { container } = render(<TableShell testId="t" />)
    expect(screen.queryByTestId('turn-phone')).toBeNull()
    expect(container.textContent).not.toContain('Turn your phone')
    expect(screen.getByTestId('table-topbar').className).toContain('land:absolute')
    expect(screen.getByTestId('table-strip').className).toContain('land:absolute')
    expect(screen.getByTestId('seat-1').className).toContain('land:top-[22%]')
    // The west seat sits lower and further right so it clears your seat card and the top-bar column (D80).
    expect(screen.getByTestId('seat-3').className).toContain('land:top-[58%]')
    expect(screen.getByTestId('seat-3').className).toContain('land:left-[146px]')
  })

  it('draws hand cards from cardMetrics: one scaled card per card, in one row', async () => {
    await seedTable(makeView(playing, [], { hand: unsorted }), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    const row = screen.getByTestId('my-hand')
    expect(row.className).toContain('flex')
    expect(row.className).not.toContain('flex-wrap')
    expect(row.children).toHaveLength(unsorted.length)
  })
})