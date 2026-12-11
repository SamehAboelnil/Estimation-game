import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes, Link } from 'react-router-dom'
import { useRoomStore } from '../store/roomStore'
import JoinByCodeScreen from '../components/screens/JoinByCodeScreen'

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})

vi.mock('../store/authStore', async () => {
  const { selectorMock } = await import('./mockStore')
  return { useAuthStore: (sel?: (s: unknown) => unknown) => selectorMock({ user: { username: 'Alice' }, accessToken: 'mock-token' })(sel) }
})

const mockJoin = vi.fn()

function Switcher() {
  // Navigation is mocked; a Link lets a test change the :roomId param.
  return <Link data-testid="switch" to="/join/NEW-222">switch</Link>
}

function renderWithCode(roomId: string, strict = false) {
  const tree = (
    <MemoryRouter initialEntries={[`/join/${roomId}`]}>
      <Routes>
        <Route path="/join/:roomId" element={<><JoinByCodeScreen /><Switcher /></>} />
      </Routes>
    </MemoryRouter>
  )
  return render(strict ? <React.StrictMode>{tree}</React.StrictMode> : tree)
}

describe('JoinByCodeScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    mockJoin.mockReset()
    useRoomStore.setState({ phase: 'idle', errorMessage: null, joinByRoomId: mockJoin })
  })

  it('shows spinner while joinByRoomId is in progress', () => {
    mockJoin.mockReturnValue(new Promise(() => {}))
    renderWithCode('ABC-123')
    expect(screen.getByText('Joining game...')).toBeTruthy()
  })

  it('navigates to /game (replace) on success', async () => {
    mockJoin.mockResolvedValue(undefined)
    renderWithCode('ABC-123')
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/game', { replace: true }))
  })

  it.each([
    ['not found', /invalid or has expired/i],
    ['GAME_STARTED', /already started/i],
    ['ROOM_FULL', /room is full/i],
    ['LEFT_GAME', /you left this game/i],
  ])('shows the message for %s', async (code, re) => {
    mockJoin.mockRejectedValue(new Error(code))
    renderWithCode('BAD-CODE')
    await waitFor(() => expect(screen.getByText(re)).toBeTruthy())
  })

  it('Go home clears the error phase (not reset) and navigates home (R6)', async () => {
    mockJoin.mockImplementation(async () => {
      useRoomStore.setState({ phase: 'error', errorMessage: 'Join failed', roomId: 'LIVE-1' })
      throw new Error('GAME_STARTED')
    })
    renderWithCode('OLD-CODE')
    fireEvent.click(await screen.findByText('Go home'))
    expect(useRoomStore.getState().phase).toBe('idle')
    expect(useRoomStore.getState().errorMessage).toBeNull()
    expect(useRoomStore.getState().roomId).toBe('LIVE-1')
    expect(mockNavigate).toHaveBeenCalledWith('/')
  })

  it('sends one join request under StrictMode', async () => {
    mockJoin.mockResolvedValue(undefined)
    renderWithCode('ABC-123', true)
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/game', { replace: true }))
    expect(mockJoin).toHaveBeenCalledTimes(1)
  })

  it('re-joins when the roomId changes and ignores the old result (R6)', async () => {
    let rejectOld: (e: Error) => void = () => {}
    mockJoin.mockImplementationOnce(() => new Promise((_, rej) => { rejectOld = rej }))
    mockJoin.mockReturnValueOnce(new Promise(() => {}))
    renderWithCode('OLD-111')
    fireEvent.click(screen.getByTestId('switch'))
    await waitFor(() => expect(mockJoin).toHaveBeenCalledTimes(2))
    expect(mockJoin.mock.calls[1][0]).toBe('NEW-222')
    rejectOld(new Error('ROOM_FULL'))
    await Promise.resolve()
    expect(screen.queryByText(/room is full/i)).toBeNull()
    expect(screen.getByText('Joining game...')).toBeTruthy()
  })
})
