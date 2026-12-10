import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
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
  return render(<MemoryRouter><HomeScreen /></MemoryRouter>)
}

describe('HomeScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useRoomStore.setState({ phase: 'idle', errorMessage: null, joinByInviteCode: mockJoin })
  })

  it('shows the real coin balance once and no invented data', () => {
    renderHome()
    expect(screen.getAllByText('1,234')).toHaveLength(1)
    for (const fake of [/670/, /Kamiloz/, /GHORILLA/, /BOOSTED/i, /SUBSCRIBE/, /Booster/, /Championship/]) {
      expect(screen.queryByText(fake)).toBeNull()
    }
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
