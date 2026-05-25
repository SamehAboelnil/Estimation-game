import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import JoinByCodeScreen from '../components/screens/JoinByCodeScreen'

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})

const mockJoinByInviteCode = vi.fn()
vi.mock('../store/roomStore', () => ({
  useRoomStore: (sel: (s: unknown) => unknown) =>
    sel({ joinByInviteCode: mockJoinByInviteCode }),
}))

vi.mock('../store/userStore', () => ({
  useUserStore: (sel: (s: unknown) => unknown) =>
    sel({ user: { username: 'Alice' }, accessToken: 'mock-token' }),
}))

function renderWithCode(code: string) {
  return render(
    <MemoryRouter initialEntries={[`/join/${code}`]}>
      <Routes>
        <Route path="/join/:code" element={<JoinByCodeScreen />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('JoinByCodeScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
  })

  it('shows spinner while joinByCode is in progress', () => {
    mockJoinByInviteCode.mockReturnValue(new Promise(() => {}))
    renderWithCode('ABC-123')
    expect(screen.getByText('Joining game...')).toBeTruthy()
  })

  it('navigates to /game on success', async () => {
    mockJoinByInviteCode.mockResolvedValue(undefined)
    renderWithCode('ABC-123')
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/game')
    })
  })

  it('shows error message on ROOM_NOT_FOUND', async () => {
    mockJoinByInviteCode.mockRejectedValue(new Error('ROOM_NOT_FOUND'))
    renderWithCode('BAD-CODE')
    await waitFor(() => {
      expect(screen.getByText(/invalid or has expired/i)).toBeTruthy()
    })
  })

  it('shows error message on GAME_STARTED', async () => {
    mockJoinByInviteCode.mockRejectedValue(new Error('GAME_STARTED'))
    renderWithCode('OLD-CODE')
    await waitFor(() => {
      expect(screen.getByText(/already started/i)).toBeTruthy()
    })
  })

  it('shows error message on ROOM_FULL', async () => {
    mockJoinByInviteCode.mockRejectedValue(new Error('ROOM_FULL'))
    renderWithCode('FUL-123')
    await waitFor(() => {
      expect(screen.getByText(/room is full/i)).toBeTruthy()
    })
  })

  it('shows go home button on error', async () => {
    mockJoinByInviteCode.mockRejectedValue(new Error('ROOM_FULL'))
    renderWithCode('FUL-123')
    await waitFor(() => {
      expect(screen.getByText('Go home')).toBeTruthy()
    })
  })
})
