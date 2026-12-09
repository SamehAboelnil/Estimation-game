import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { selectorMock } from './mockStore'
import JoinByCodeScreen from '../components/screens/JoinByCodeScreen'

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})

const mockJoinByRoomId = vi.fn()
vi.mock('../store/roomStore', () => ({
  useRoomStore: (sel?: (s: unknown) => unknown) =>
    selectorMock({ joinByRoomId: mockJoinByRoomId })(sel),
}))

vi.mock('../store/authStore', () => ({
  useAuthStore: (sel?: (s: unknown) => unknown) =>
    selectorMock({ user: { username: 'Alice' }, accessToken: 'mock-token' })(sel),
}))

function renderWithCode(roomId: string) {
  return render(
    <MemoryRouter initialEntries={[`/join/${roomId}`]}>
      <Routes>
        <Route path="/join/:roomId" element={<JoinByCodeScreen />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('JoinByCodeScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
  })

  it('shows spinner while joinByRoomId is in progress', () => {
    mockJoinByRoomId.mockReturnValue(new Promise(() => {}))
    renderWithCode('ABC-123')
    expect(screen.getByText('Joining game...')).toBeTruthy()
  })

  it('navigates to /game on success', async () => {
    mockJoinByRoomId.mockResolvedValue(undefined)
    renderWithCode('ABC-123')
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/game')
    })
  })

  it('shows error message on ROOM_NOT_FOUND', async () => {
    mockJoinByRoomId.mockRejectedValue(new Error('not found'))
    renderWithCode('BAD-CODE')
    await waitFor(() => {
      expect(screen.getByText(/invalid or has expired/i)).toBeTruthy()
    })
  })

  it('shows error message on GAME_STARTED', async () => {
    mockJoinByRoomId.mockRejectedValue(new Error('GAME_STARTED'))
    renderWithCode('OLD-CODE')
    await waitFor(() => {
      expect(screen.getByText(/already started/i)).toBeTruthy()
    })
  })

  it('shows error message on ROOM_FULL', async () => {
    mockJoinByRoomId.mockRejectedValue(new Error('ROOM_FULL'))
    renderWithCode('FUL-123')
    await waitFor(() => {
      expect(screen.getByText(/room is full/i)).toBeTruthy()
    })
  })

  it('shows go home button on error', async () => {
    mockJoinByRoomId.mockRejectedValue(new Error('ROOM_FULL'))
    renderWithCode('FUL-123')
    await waitFor(() => {
      expect(screen.getByText('Go home')).toBeTruthy()
    })
  })
})
