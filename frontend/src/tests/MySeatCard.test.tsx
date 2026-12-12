import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { TableShell } from '../components/TableShell'
import { avatarUrl } from '../lib/avatars'
import { useTableStore } from '../store/tableStore'
import type { ScoreEffect } from '../components/game/ScoreTicker'
import { makeRoom, makeView, seatInfo, seedTable } from './fixtures/views'

vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => <i /> }))
const flags = vi.hoisted(() => ({ threeD: false, land: false }))
vi.mock('../components/Avatar3dLazy', () => ({
  useAvatars3d: () => flags.threeD,
  SeatCanvas: () => null,
  SeatPicture: (p: { seat: number; wide?: boolean }) => <i data-testid="seat-picture" data-seat={p.seat} data-wide={String(p.wide === true)} />,
}))
vi.mock('../hooks/useLandscape', () => ({ useLandscape: () => flags.land }))

const playing = (turn: number) => ({ type: 'Playing', payload: { turn } }) as const

beforeEach(() => {
  flags.threeD = false
  flags.land = false
  useTableStore.getState().disconnect()
})

describe('my-seat-card (D80, land: only)', () => {
  it('is a 128 px card in the top-left corner, shown only in land: (hidden elsewhere)', async () => {
    await seedTable(makeView(playing(1)), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    const cls = screen.getByTestId('my-seat-card').className
    for (const c of ['hidden', 'land:flex', 'w-[128px]', 'left-2', 'top-1']) expect(cls).toContain(c)
  })

  it('has no emote button, settings or info, and no backdrop-filter, while the unwired UI is off (D74, D42, D80)', async () => {
    await seedTable(makeView(playing(0)), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    const card = screen.getByTestId('my-seat-card')
    expect(card.querySelector('button')).toBeNull()
    expect(screen.queryByTestId('emote-slot')).toBeNull()
    expect(card.querySelector('svg.lucide-settings, svg.lucide-info')).toBeNull()
    for (const el of [card, ...Array.from(card.querySelectorAll<HTMLElement>('*'))]) {
      expect(el.className.toString()).not.toMatch(/backdrop/)
      expect(el.style.backdropFilter ?? '').toBe('')
    }
  })

  it('falls back to the 2D portrait of the viewer when 3D is off', async () => {
    await seedTable(makeView(playing(1)), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    expect(screen.getByTestId('my-seat-portrait').getAttribute('src')).toBe(avatarUrl({ face: 0, color: 0 }))
    expect(screen.queryByTestId('my-seat-3d')).toBeNull()
  })

  it('draws the viewer in 3D with the wide camera on the card, and not in the hidden strip, while land: matches', async () => {
    flags.threeD = true
    flags.land = true
    await seedTable(makeView(playing(1)), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    const pic = within(screen.getByTestId('my-seat-3d')).getByTestId('seat-picture')
    expect(pic.getAttribute('data-wide')).toBe('true')
    expect(screen.queryByTestId('my-seat-portrait')).toBeNull()
    expect(within(screen.getByTestId('seat-0')).queryByTestId('seat-picture')).toBeNull()
    // Opponents keep their normal bust (the strip is the only other place a viewer picture could be).
    expect(within(screen.getByTestId('seat-3')).queryByTestId('seat-picture')).toBeNull()
  })

  it('upright, the strip keeps the viewer 3D picture and the card holds an empty frame', async () => {
    flags.threeD = true
    flags.land = false
    await seedTable(makeView(playing(1)), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    expect(within(screen.getByTestId('seat-0')).getByTestId('seat-picture').getAttribute('data-wide')).toBe('false')
    expect(within(screen.getByTestId('my-seat-3d')).queryByTestId('seat-picture')).toBeNull()
  })

  it('shows "Your turn" and the gold turn state only on the viewer\'s turn', async () => {
    await seedTable(makeView(playing(1)), makeRoom('InProgress'))
    const { unmount } = render(<TableShell testId="t" />)
    expect(screen.queryByTestId('my-seat-turn')).toBeNull()
    expect(screen.getByTestId('my-seat-card').getAttribute('data-turn')).toBe('false')
    unmount()
    await seedTable(makeView(playing(0)), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    expect(screen.getByTestId('my-seat-turn').textContent).toContain('Your turn')
    expect(screen.getByTestId('my-seat-card').getAttribute('data-turn')).toBe('true')
  })

  it('shows You, the score badge (14 px bold, red below zero) and bid / won from the server numbers', async () => {
    const seats = [0, 1, 2, 3].map((s) => seatInfo(s, s === 0 ? { score: -15, estimate: 5, tricks: 2 } : {}))
    await seedTable(makeView(playing(1), [], { seats }), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    const score = screen.getByTestId('my-seat-score')
    expect(score.textContent).toBe('-15')
    expect(score.style.background).toContain('220, 38, 38')
    expect(score.querySelector('span')?.className).toMatch(/text-sm.*font-bold|font-bold.*text-sm/)
    expect(screen.getByTestId('my-seat-card').textContent).toContain('You')
    expect(screen.getByTestId('my-seat-chip').textContent).toBe('Bid 5 · Won 2')
  })

  it('keeps Dash, Avoid and the King mark readable on the card, under card-only ids', async () => {
    const seats = [0, 1, 2, 3].map((s) => seatInfo(s, s === 0 ? { dash: true, avoid: true, standing: 'King', score: 40 } : {}))
    await seedTable(makeView(playing(1), [], { seats }), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    expect(screen.getByTestId('my-seat-dash').textContent).toBe('DASH')
    expect(screen.getByTestId('my-seat-avoid').textContent).toBe('AVOID')
    expect(screen.getByTestId('my-seat-standing').getAttribute('aria-label')).toContain('King')
    // The strip keeps its own marks (one per id, so existing queries stay unique).
    expect(screen.getAllByTestId('avoid-badge')).toHaveLength(1)
    expect(screen.getAllByTestId('king-mark')).toHaveLength(1)
  })

  it('after a round it counts in place: data-result comes from `made`, never from the sign of the points', async () => {
    await seedTable(makeView({ type: 'RoundOver' }, [], { seats: [0, 1, 2, 3].map((s) => seatInfo(s, { score: 5 })) }), makeRoom('InProgress'))
    const effects = new Map<number, ScoreEffect>([[0, { to: 5, delta: -3, made: true, delay: 0 }]])
    const { unmount } = render(<TableShell testId="t" scoreEffects={effects} />)
    expect(screen.getByTestId('my-seat-score').getAttribute('data-result')).toBe('win')
    expect(screen.getByTestId('my-seat-card').className).toContain('seat-glow')
    expect(screen.getByTestId('my-seat-score-delta').textContent).toBe('−3')
    unmount()
    const missed = new Map<number, ScoreEffect>([[0, { to: 5, delta: 4, made: false, delay: 0 }]])
    render(<TableShell testId="t" scoreEffects={missed} />)
    expect(screen.getByTestId('my-seat-score').getAttribute('data-result')).toBe('loss')
    // Dimmed with brightness/saturate (the seat-dim filter), never by opacity alone (AD64c).
    expect(screen.getByTestId('my-seat-card').className).toContain('seat-dim')
    expect(screen.getByTestId('my-seat-card').style.opacity).toBe('')
  })
})

describe('sideways table layout (D80)', () => {
  it('hides the bottom you-strip seat in land: and keeps the instruction centred above the hand', async () => {
    await seedTable(makeView(playing(1)), makeRoom('InProgress'))
    render(<TableShell testId="t" instruction={<i data-testid="line" />} />)
    expect(screen.getByTestId('seat-0').className).toContain('land:hidden')
    expect(screen.getByTestId('table-strip').contains(screen.getByTestId('line'))).toBe(true)
    // The opponents are not hidden.
    for (const s of [1, 2, 3]) expect(screen.getByTestId(`seat-${s}`).className).not.toContain('land:hidden')
  })

  it('offsets the top bar past the seat card and stacks round and trick in a column (scores buttons go top-right)', async () => {
    await seedTable(makeView(playing(1)), makeRoom('InProgress'))
    render(<TableShell testId="t" lastTrick={null} />)
    const bar = screen.getByTestId('table-topbar').className
    expect(bar).toContain('land:pl-[142px]')
    expect(bar).toContain('land:flex-col')
    expect(screen.getByTestId('round-pill').parentElement?.className).toContain('flex-col')
    expect(screen.getByTestId('round-pill').parentElement?.className).toContain('land:items-start')
  })

  it('left-handed keeps the card and the top-bar column top-left (only the control row mirrors)', async () => {
    const { useSettingsStore } = await import('../store/settingsStore')
    useSettingsStore.setState({ leftHanded: true })
    await seedTable(makeView(playing(1)), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    expect(screen.getByTestId('my-seat-card').className).toContain('left-2')
    expect(screen.getByTestId('table-topbar').className).toContain('land:pl-[142px]')
    useSettingsStore.setState({ leftHanded: false })
  })

  it('upright layout is unchanged: no land: change leaks into the portrait classes of the opponents', async () => {
    await seedTable(makeView(playing(1)), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    const west = screen.getByTestId('seat-3').className
    expect(west).toContain('top-[30%]')
    expect(west).toContain('left-4')
    expect(screen.getByTestId('seat-1').className).toContain('land:top-[22%]')
  })

  it('has no card before there is a hand (waiting room)', async () => {
    await seedTable(null, makeRoom('Waiting'))
    render(<TableShell testId="t" showHand={false} />)
    expect(screen.queryByTestId('my-seat-card')).toBeNull()
  })
})
