import { avatarUrl } from '../lib/avatars'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import WeeklyScreen from '../components/weekly/WeeklyScreen'
import ExitConfirmModal from '../components/rooms/ExitConfirmModal'
import { weeklyApi, type WeeklyPage } from '../lib/weeklyApi'
import { ApiError } from '../lib/api'
import { useRoomStore } from '../store/roomStore'
import { endsInAmount, formatPoints } from '../config/weeklyText'

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})
const pending = vi.hoisted(() => ({ wait: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../store/roomStore', async () => {
  const actual = await vi.importActual<typeof import('../store/roomStore')>('../store/roomStore')
  return { ...actual, waitForPendingLeave: () => pending.wait() }
})
vi.mock('../store/authStore', async () => {
  const { selectorMock } = await import('./mockStore')
  return { useAuthStore: (sel?: (s: unknown) => unknown) => selectorMock({ user: { id: 'me', username: 'Ann' } })(sel) }
})

const row = (rank: number, id: string, name: string, points: number, games = 3) =>
  ({ rank, user_id: id, username: name, games, wins: 0, points, score: 0, avatar: { face: rank, color: 1 } })
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000 + 60_000).toISOString()
const page = (over: Partial<WeeklyPage> = {}): WeeklyPage => ({
  ends_at: inDays(3), top: [row(1, 'u2', 'Noor', 30), row(2, 'u3', 'Karim', 24)], me: null, champions: [], running: false, ...over,
})

function renderScreen() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><Routes><Route path="*" element={<WeeklyScreen />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('WeeklyScreen', () => {
  beforeEach(() => { vi.restoreAllMocks(); mockNavigate.mockReset(); useRoomStore.getState().reset() })

  it('loading shows grey rows', () => {
    vi.spyOn(weeklyApi, 'get').mockReturnValue(new Promise(() => undefined))
    renderScreen()
    expect(screen.getByTestId('loading-rows')).toBeTruthy()
  })

  it('error shows a sentence and Retry', async () => {
    vi.spyOn(weeklyApi, 'get').mockRejectedValue(new Error('x'))
    renderScreen()
    expect((await screen.findByRole('alert', {}, { timeout: 3000 })).textContent).toContain('Could not load Weekly.')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  })

  it('empty board: Be the first, not played, Play button', async () => {
    vi.spyOn(weeklyApi, 'get').mockResolvedValue(page({ top: [] }))
    renderScreen()
    expect((await screen.findByTestId('weekly-empty')).textContent).toBe('Be the first this week.')
    expect(screen.getByTestId('weekly-you').textContent).toBe('You have not played this week.')
    expect(screen.getByTestId('weekly-play').textContent).toBe('Play')
    expect(screen.getByTestId('weekly-ends').textContent).toBe('Ends in 3 d')
    expect(screen.queryByTestId('weekly-champion')).toBeNull()
  })

  it('says plainly: alone against bots, best 3 count, leave = 4th, bot takeover = uncounted', async () => {
    vi.spyOn(weeklyApi, 'get').mockResolvedValue(page())
    renderScreen()
    await screen.findByTestId('weekly-play')
    const text = document.body.textContent ?? ''
    expect(text).toContain('You play alone against SamehTheBot and two other bots.')
    expect(text).toContain('Your best 3 games count. 1st 10, 2nd 6, 3rd 3, 4th 1.')
    expect(text).toContain('Leaving counts this game as 4th place (1 point).')
    expect(text).toContain('a bot takes over, and then this game does not count')
  })

  it('ranked in the top 20: my row is highlighted and the line shows my numbers', async () => {
    vi.spyOn(weeklyApi, 'get').mockResolvedValue(page({ top: [row(1, 'u2', 'Noor', 30), row(2, 'me', 'Ann', 22)], me: row(2, 'me', 'Ann', 22) }))
    renderScreen()
    expect((await screen.findByTestId('weekly-you')).textContent).toBe('You: #2 - 22 points - 3 games')
    const rows = screen.getAllByTestId('weekly-row')
    expect(rows[1].getAttribute('data-me')).toBe('true')
    expect(rows[0].getAttribute('data-me')).toBe('false')
    expect(screen.queryByTestId('weekly-gap')).toBeNull()
  })

  it('ranked below the top 20: gap line, then my row', async () => {
    const top = Array.from({ length: 20 }, (_, i) => row(i + 1, `u${i}`, `P${i}`, 50 - i))
    vi.spyOn(weeklyApi, 'get').mockResolvedValue(page({ top, me: row(27, 'me', 'Ann', 5, 1) }))
    renderScreen()
    await screen.findByTestId('weekly-gap')
    const rows = screen.getAllByTestId('weekly-row')
    expect(rows).toHaveLength(21)
    expect(rows[20].getAttribute('data-me')).toBe('true')
    expect(screen.getByTestId('weekly-you').textContent).toBe('You: #27 - 5 points - 1 game')
  })

  it('players who share a rank are shown as T-n', async () => {
    vi.spyOn(weeklyApi, 'get').mockResolvedValue(page({ top: [row(1, 'u2', 'Noor', 6), row(1, 'u3', 'Karim', 6), row(3, 'u4', 'Lea', 3)] }))
    renderScreen()
    const rows = await screen.findAllByTestId('weekly-row')
    expect(rows.map((r) => r.querySelector('td')?.textContent)).toEqual(['T-1', 'T-1', '3'])
  })

  it('champions: one or several', async () => {
    vi.spyOn(weeklyApi, 'get').mockResolvedValue(page({ champions: ['Noor'] }))
    const { unmount } = renderScreen()
    expect((await screen.findByTestId('weekly-champion')).textContent).toBe("Last week's champion: Noor")
    unmount()
    vi.spyOn(weeklyApi, 'get').mockResolvedValue(page({ champions: ['Noor', 'Karim'] }))
    renderScreen()
    expect((await screen.findByTestId('weekly-champion')).textContent).toBe("Last week's champions: Noor, Karim")
  })

  it('running shows Continue', async () => {
    vi.spyOn(weeklyApi, 'get').mockResolvedValue(page({ running: true }))
    renderScreen()
    expect((await screen.findByTestId('weekly-play')).textContent).toBe('Continue')
  })

  it('Play enters the room as a weekly table without start rights and opens /game', async () => {
    vi.spyOn(weeklyApi, 'get').mockResolvedValue(page())
    vi.spyOn(weeklyApi, 'play').mockResolvedValue({ room_id: 'w1' })
    const enter = vi.fn()
    useRoomStore.setState({ enterRoom: enter })
    renderScreen()
    fireEvent.click(await screen.findByTestId('weekly-play'))
    await waitFor(() => expect(enter).toHaveBeenCalledWith('w1', { weekly: true }))
    expect(mockNavigate).toHaveBeenCalledWith('/game')
  })

  it('Play waits for a pending Leave before asking the server', async () => {
    vi.spyOn(weeklyApi, 'get').mockResolvedValue(page({ running: true }))
    const play = vi.spyOn(weeklyApi, 'play').mockResolvedValue({ room_id: 'w2' })
    let release: () => void = () => undefined
    pending.wait.mockReturnValueOnce(new Promise<void>((r) => { release = r }))
    renderScreen()
    fireEvent.click(await screen.findByTestId('weekly-play'))
    await new Promise((r) => setTimeout(r, 20))
    expect(play).not.toHaveBeenCalled()
    release()
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1))
  })

  it('a 429 on Play reads as a plain sentence', async () => {
    vi.spyOn(weeklyApi, 'get').mockResolvedValue(page())
    vi.spyOn(weeklyApi, 'play').mockRejectedValue(new ApiError('too many requests', 'RATE_LIMITED', 429))
    renderScreen()
    fireEvent.click(await screen.findByTestId('weekly-play'))
    expect((await screen.findByTestId('weekly-play-error')).textContent).toBe('Too many games started. Try again later.')
  })
})

describe('weekly helpers and the Leave dialog', () => {
  it('endsInAmount', () => {
    const now = new Date('2026-12-11T10:00:00Z')
    expect(endsInAmount('2026-12-14T10:00:00Z', now)).toBe('3 d')
    expect(endsInAmount('2026-12-11T15:00:00Z', now)).toBe('5 h')
    expect(endsInAmount('2026-12-11T10:30:00Z', now)).toBe('30 min')
    expect(endsInAmount('2026-12-11T09:00:00Z', now)).toBeNull()
  })

  it('formatPoints', () => {
    expect(formatPoints(22)).toBe('22')
    expect(formatPoints(2.5)).toBe('2.5')
  })

  it('the Leave dialog carries the 4th-place line only at a weekly table', () => {
    useRoomStore.setState({ weekly: false })
    const { unmount } = render(<ExitConfirmModal />)
    expect(screen.queryByTestId('weekly-leave-note')).toBeNull()
    unmount()
    useRoomStore.setState({ weekly: true })
    render(<ExitConfirmModal />)
    expect(screen.getByTestId('weekly-leave-note').textContent).toBe('Leaving counts this game as 4th place (1 point). You cannot come back to it.')
    expect(document.body.textContent).not.toContain('A bot will take your place')
  })
})

describe('WeeklyScreen avatars (PLAY2 P3.3)', () => {
  it('each row shows the picture of its avatar', async () => {
    vi.spyOn(weeklyApi, 'get').mockResolvedValue(page())
    renderScreen()
    const imgs = await screen.findAllByTestId('weekly-avatar')
    expect(imgs.map((i) => i.getAttribute('src'))).toEqual([avatarUrl({ face: 1, color: 1 }), avatarUrl({ face: 2, color: 1 })])
  })
})
