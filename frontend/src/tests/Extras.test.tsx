import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, renderHook } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PlayingTable } from '../components/PlayingTable'
import { TableShell } from '../components/TableShell'
import { HomeScreen } from '../components/screens/HomeScreen'
import { SettingsSheet } from '../components/settings/SettingsSheet'
import { CoachTips } from '../components/game/CoachTips'
import { useTableStore } from '../store/tableStore'
import { useSettingsStore, DEFAULT_SETTINGS } from '../store/settingsStore'
import { useReduceMotion } from '../hooks/useReduceMotion'
import { trickCounter } from '../lib/viewSelectors'
import { buzz } from '../lib/haptics'
import { playSound } from '../lib/sounds'
import { cardMetrics } from '../lib/cardMetrics'
import { makeRoom, makeView, seedTable, seatInfo } from './fixtures/views'
import type { CompletedTrick } from '../types/generated/CompletedTrick'

vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => null }))

const playing = (turn: number) => ({ type: 'Playing', payload: { turn } }) as const
const trick: CompletedTrick = {
  leader: 1, winner: 2,
  cards: [
    { seat: 1, card: { suit: 'Spades', rank: 'Four' } }, { seat: 2, card: { suit: 'Spades', rank: 'Ace' } },
    { seat: 3, card: { suit: 'Spades', rank: 'Three' } }, { seat: 0, card: { suit: 'Spades', rank: 'Five' } },
  ],
}

beforeEach(() => {
  useTableStore.getState().disconnect()
  useSettingsStore.setState({ ...DEFAULT_SETTINGS })
})
afterEach(() => { vi.restoreAllMocks() })

describe('trickCounter', () => {
  it('counts finished tricks plus one, and the total from the cards still held', () => {
    const v = makeView(playing(0), [], { round_tricks: [trick, trick], hand: new Array(11).fill({ suit: 'Hearts', rank: 'Two' }) })
    expect(trickCounter(v)).toEqual({ n: 3, total: 13 })
  })
  it('counts the viewer\'s card on the table in the total', () => {
    const v = makeView(playing(1), [], { hand: new Array(12).fill({ suit: 'Hearts', rank: 'Two' }), current_trick: [{ seat: 0, card: { suit: 'Spades', rank: 'Ace' } }] })
    expect(trickCounter(v)).toEqual({ n: 1, total: 13 })
  })
  it('is null outside the play phase', () => {
    expect(trickCounter(makeView({ type: 'Auction', payload: { turn: 0 } }))).toBeNull()
  })
})

describe('trick counter and sheets at the table', () => {
  it('shows "Trick N of M" while playing', async () => {
    await seedTable(makeView(playing(1), [], { round_tricks: [trick] }), makeRoom('InProgress'))
    render(<PlayingTable />)
    expect(screen.getByTestId('trick-counter').textContent).toBe('Trick 2 of 3')
  })

  it('opens the score sheet from the top bar with the last round points, and closes it', async () => {
    const { workedExample } = await import('./fixtures/views')
    await seedTable(makeView(playing(1), [], { last_result: workedExample, seats: [0, 1, 2, 3].map((s) => seatInfo(s, { score: s * 10 })) }), makeRoom('InProgress'))
    render(<PlayingTable />)
    fireEvent.click(screen.getByTestId('open-scores'))
    expect(screen.getByTestId('score-sheet-last-0').textContent).toBe('+35')
    expect(screen.getByTestId('score-sheet-last-1').textContent).toBe('\u22121')
    expect(screen.getByTestId('score-sheet-row-3').textContent).toContain('30')
    fireEvent.click(screen.getByTestId('score-sheet-close'))
    expect(screen.queryByTestId('score-sheet')).toBeNull()
  })

  it('opens the last-trick sheet from public cards and names the winner; no button without a last trick', async () => {
    await seedTable(makeView(playing(1), [], { last_trick: null }), makeRoom('InProgress'))
    const first = render(<PlayingTable />)
    expect(screen.queryByTestId('open-last-trick')).toBeNull()
    first.unmount()
    await seedTable(makeView(playing(1), [], { last_trick: trick }), makeRoom('InProgress'))
    render(<PlayingTable />)
    fireEvent.click(screen.getByTestId('open-last-trick'))
    expect(screen.getByTestId('last-trick-sheet')).toBeTruthy()
    expect(screen.getByTestId('last-trick-sheet-card-2')).toBeTruthy()
    expect(screen.getAllByTestId('last-trick-winner')).toHaveLength(1)
  })

  it('closes an open sheet as soon as it becomes the viewer\'s turn, and the hand band is never inside it', async () => {
    await seedTable(makeView(playing(1), [], { last_trick: trick }), makeRoom('InProgress'))
    render(<PlayingTable />)
    fireEvent.click(screen.getByTestId('open-scores'))
    expect(screen.getByTestId('score-sheet')).toBeTruthy()
    expect(screen.getByTestId('table-overlay').contains(screen.getByTestId('score-sheet'))).toBe(true)
    expect(screen.getByTestId('table-overlay').contains(screen.getByTestId('my-hand'))).toBe(false)
    await act(async () => { useTableStore.setState({ view: makeView(playing(0), [], { last_trick: trick }) }) })
    expect(screen.queryByTestId('score-sheet')).toBeNull()
  })
})

describe('settings', () => {
  it('card size comes from the settings', async () => {
    await seedTable(makeView(playing(0)), makeRoom('InProgress'))
    useSettingsStore.setState({ cardSize: 'xl' })
    render(<TableShell testId="t" />)
    const m = cardMetrics({ widthPx: window.innerWidth, heightPx: window.innerHeight }, 'xl')
    const card = screen.getByTestId('hand-card-Spades-Ace').firstElementChild as HTMLElement
    expect(card.style.width).toBe(`${m.cw}px`)
  })

  it('left-handed mirrors the control row, nothing else', async () => {
    await seedTable(makeView(playing(0)), makeRoom('InProgress'))
    const { rerender } = render(<TableShell testId="t" />)
    expect(screen.getByTestId('table-strip').className).toContain('land:flex-row-reverse')
    expect(screen.getByTestId('table-topbar').className).toContain('land:pl-[142px]')
    act(() => useSettingsStore.setState({ leftHanded: true }))
    rerender(<TableShell testId="t" />)
    expect(screen.getByTestId('table-strip').className).toContain('land:flex-row ')
    // The top bar column stays beside your seat card (top-left); only the control row mirrors (D80).
    expect(screen.getByTestId('table-topbar').className).toContain('land:pl-[142px]')
    // Seat order is untouched.
    expect(screen.getByTestId('seat-2')).toBeTruthy()
  })

  it('sound off silences playSound; vibration off silences buzz', () => {
    const vibrate = vi.fn()
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    buzz(30)
    expect(vibrate).toHaveBeenCalledWith(30)
    useSettingsStore.setState({ vibration: false, sound: false })
    buzz(30)
    expect(vibrate).toHaveBeenCalledTimes(1)
    const ctor = vi.fn()
    vi.stubGlobal('AudioContext', ctor)
    playSound('play')
    expect(ctor).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('the settings sheet changes the store and resets it', () => {
    render(<SettingsSheet onClose={() => undefined} />)
    fireEvent.click(screen.getByTestId('setting-sound'))
    fireEvent.click(screen.getByTestId('setting-card-size-large'))
    fireEvent.click(screen.getByTestId('setting-left-handed'))
    fireEvent.click(screen.getByTestId('setting-reduce-motion'))
    fireEvent.click(screen.getByTestId('setting-avatars-2d'))
    expect(useSettingsStore.getState()).toMatchObject({ sound: false, cardSize: 'large', leftHanded: true, reduceMotion: true, avatars: '2d' })
    fireEvent.click(screen.getByTestId('settings-reset'))
    expect(useSettingsStore.getState()).toMatchObject(DEFAULT_SETTINGS)
  })

  it('Settings opens from Home, not from the table', async () => {
    const home = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><HomeScreen /></MemoryRouter></QueryClientProvider>)
    fireEvent.click(screen.getByTestId('home-settings'))
    expect(screen.getByTestId('settings-sheet')).toBeTruthy()
    fireEvent.click(screen.getByTestId('settings-close'))
    expect(screen.queryByTestId('settings-sheet')).toBeNull()
    home.unmount()
    await seedTable(makeView(playing(0)), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    expect(screen.queryByText('Settings')).toBeNull()
  })
})

describe('reduce motion', () => {
  it('follows the setting as well as the device', () => {
    const { result } = renderHook(() => useReduceMotion())
    expect(result.current).toBe(false)
    act(() => useSettingsStore.setState({ reduceMotion: true }))
    expect(result.current).toBe(true)
  })
})

describe('coach tips', () => {
  it('walk through three generic tips and are never shown again once done', () => {
    const { unmount } = render(<CoachTips />)
    expect(screen.getByTestId('coach-tip').textContent).toContain('gold ring')
    fireEvent.click(screen.getByTestId('coach-next'))
    fireEvent.click(screen.getByTestId('coach-next'))
    expect(screen.getByTestId('coach-next').textContent).toBe('Got it')
    fireEvent.click(screen.getByTestId('coach-next'))
    expect(screen.queryByTestId('coach-tip')).toBeNull()
    expect(useSettingsStore.getState().coachSeen).toBe(true)
    unmount()
    render(<CoachTips />)
    expect(screen.queryByTestId('coach-tip')).toBeNull()
  })

  it('Skip dismisses at once; tips never mention the player\'s hand', async () => {
    const { COACH_TEXT } = await import('../config/sheetText')
    for (const tip of COACH_TEXT.tips) expect(tip.toLowerCase()).not.toMatch(/your (hand|cards)|you should|best card/)
    render(<CoachTips />)
    fireEvent.click(screen.getByTestId('coach-skip'))
    expect(useSettingsStore.getState().coachSeen).toBe(true)
  })

  it('show in the play phase only until seen', async () => {
    await seedTable(makeView(playing(0)), makeRoom('InProgress'))
    const { unmount } = render(<PlayingTable />)
    expect(screen.getByTestId('coach-tip')).toBeTruthy()
    unmount()
    useSettingsStore.setState({ coachSeen: true })
    render(<PlayingTable />)
    expect(screen.queryByTestId('coach-tip')).toBeNull()
    expect(screen.queryByTestId('table-panel')).toBeNull()
  })
})