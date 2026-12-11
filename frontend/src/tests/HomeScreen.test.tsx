import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { clubsApi } from '../lib/clubsApi'
import { weeklyApi } from '../lib/weeklyApi'
import { card } from './fixtures/clubs'
import { useRoomStore } from '../store/roomStore'
import { stashJoinError, clearJoinError } from '../lib/joinCode'
import { HomeScreen } from '../components/screens/HomeScreen'

const mockNavigate = vi.fn()
vi.mock('react-router', async (importActual) => {
  const actual = await importActual<typeof import('react-router')>()
  return { ...actual, useNavigate: () => mockNavigate }
})

vi.mock('../store/authStore', async () => {
  const { selectorMock } = await import('./mockStore')
  return { useAuthStore: (sel?: (s: unknown) => unknown) => selectorMock({ user: { id: 'u1', username: 'Alice', coins: 1234 } })(sel) }
})

const mockJoin = vi.fn()

function renderHome() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter><HomeScreen /></MemoryRouter></QueryClientProvider>)
}

describe('HomeScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useRoomStore.setState({ phase: 'idle', errorMessage: null, joinByInviteCode: mockJoin })
    vi.spyOn(clubsApi, 'list').mockResolvedValue({ mine: [], public: [] })
    vi.spyOn(weeklyApi, 'get').mockResolvedValue({ ends_at: new Date(Date.now() + 3 * 86_400_000 + 60_000).toISOString(), top: [], me: null, champions: [], running: false })
  })

  it('shows the real coin balance once and no invented data', () => {
    renderHome()
    expect(screen.getAllByText('1,234')).toHaveLength(1)
    for (const fake of [/670/, /Kamiloz/, /GHORILLA/, /BOOSTED/i, /SUBSCRIBE/, /Booster/, /Championship/]) {
      expect(screen.queryByText(fake)).toBeNull()
    }
  })

  it('shows the player\'s own avatar picture in the top bar, never a letter circle', () => {
    renderHome()
    const img = screen.getByTestId('home-avatar')
    expect(img.getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
  })

  it('offers Back to your table only for a fresh remembered room of this user, and enters it on tap', () => {
    sessionStorage.clear()
    localStorage.clear()
    const { unmount } = renderHome()
    expect(screen.queryByTestId('back-to-table')).toBeNull()
    unmount()
    localStorage.setItem('remembered_room', JSON.stringify({ roomId: 'r7', userId: 'u1', at: Date.now() }))
    renderHome()
    fireEvent.click(screen.getByTestId('back-to-table'))
    expect(sessionStorage.getItem('active_room_id')).toBe('r7')
    expect(mockNavigate).toHaveBeenCalledWith('/game')
    sessionStorage.clear()
    localStorage.clear()
  })

  it('Clubs tile says Create one with no clubs, N clubs otherwise, and opens /clubs', async () => {
    renderHome()
    expect((await screen.findByTestId('clubs-tile-line')).textContent).toBe('Create one')
    fireEvent.click(screen.getByTestId('clubs-tile'))
    expect(mockNavigate).toHaveBeenCalledWith('/clubs')
  })

  it('Weekly tile says when it ends and opens /weekly', async () => {
    renderHome()
    expect((await screen.findByTestId('weekly-tile-line')).textContent).toBe('Ends in 3 d')
    fireEvent.click(screen.getByTestId('weekly-tile'))
    expect(mockNavigate).toHaveBeenCalledWith('/weekly')
  })

  it('Weekly tile names last week\'s champion when there is one', async () => {
    vi.spyOn(weeklyApi, 'get').mockResolvedValue({ ends_at: new Date(Date.now() + 86_400_000 * 3 + 60_000).toISOString(), top: [], me: null, champions: ['Noor'], running: false })
    renderHome()
    expect((await screen.findByTestId('weekly-tile-champion')).textContent).toBe('Champion: Noor')
  })

  it('Clubs tile shows the count', async () => {
    vi.spyOn(clubsApi, 'list').mockResolvedValue({ mine: [card({ id: 'a' }), card({ id: 'b' }), card({ id: 'c' })], public: [] })
    renderHome()
    expect((await screen.findByTestId('clubs-tile-line')).textContent).toBe('3 clubs')
  })

  it('has labelled links: Ranks, Rules, Shop, Profile', () => {
    renderHome()
    fireEvent.click(screen.getByRole('button', { name: 'Rules' }))
    expect(mockNavigate).toHaveBeenCalledWith('/rules')
    for (const name of ['Ranks', 'Shop', 'Profile']) expect(screen.getByRole('button', { name })).toBeTruthy()
  })

  it('joins by code, normalising what was typed', async () => {
    mockJoin.mockResolvedValue(undefined)
    renderHome()
    fireEvent.change(screen.getByTestId('join-code-input'), { target: { value: 'k7x92m' } })
    fireEvent.click(screen.getByTestId('join-code-submit'))
    await waitFor(() => expect(mockJoin).toHaveBeenCalledWith('K7X-92M', 'Alice'))
  })

  it.each([
    ['ROOM_NOT_FOUND', 'No game with that code.'],
    ['not found', 'No game with that code.'],
    ['GAME_STARTED', 'That game has already started.'],
    ['ROOM_FULL', 'That game is full.'],
  ])('shows a clear error for %s and stays on Home', async (code, text) => {
    mockJoin.mockRejectedValue(new Error(code))
    useRoomStore.setState({ phase: 'error' })
    renderHome()
    fireEvent.change(screen.getByTestId('join-code-input'), { target: { value: 'ABC-123' } })
    fireEvent.click(screen.getByTestId('join-code-submit'))
    expect((await screen.findByTestId('join-code-error')).textContent).toBe(text)
    expect(useRoomStore.getState().phase).toBe('idle')
  })

  it('shows a join error that arrived while Home was unmounted', () => {
    stashJoinError('That game is full.')
    renderHome()
    expect(screen.getByTestId('join-code-error').textContent).toBe('That game is full.')
    clearJoinError()
  })

  it('rejects a malformed code without calling the server', () => {
    renderHome()
    fireEvent.change(screen.getByTestId('join-code-input'), { target: { value: 'AB' } })
    fireEvent.click(screen.getByTestId('join-code-submit'))
    expect(mockJoin).not.toHaveBeenCalled()
    expect(screen.getByTestId('join-code-error')).toBeTruthy()
  })
})
