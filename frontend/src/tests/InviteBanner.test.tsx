import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { InviteBanner } from '../components/friends/InviteBanner'
import { friendsApi } from '../lib/friendsApi'
import { useAuthStore } from '../store/authStore'
import { useRoomStore } from '../store/roomStore'
import type { FriendsPulse } from '../types/generated/FriendsPulse'

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})

const pulse = (rooms: string[] = ['room-1']): FriendsPulse => ({
  requests: 0,
  invites: rooms.map((r) => ({ room_id: r, from: { user_id: 'u-layla', username: 'Layla', avatar: { face: 1, color: 2 } }, expires_in_ms: 290_000 })),
})

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><InviteBanner /></MemoryRouter></QueryClientProvider>)
}

describe('InviteBanner', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockNavigate.mockReset()
    useAuthStore.setState({ user: { id: 'me', username: 'Omar' } as never })
  })

  it('shows "Layla invites you" and Join seats me and opens the table', async () => {
    vi.spyOn(friendsApi, 'pulse').mockResolvedValue(pulse())
    const join = vi.fn().mockResolvedValue(undefined)
    useRoomStore.setState({ joinByRoomId: join })
    renderAt('/')
    expect((await screen.findByTestId('invite-text')).textContent).toBe('Layla invites you')
    fireEvent.click(screen.getByTestId('invite-join'))
    await waitFor(() => expect(join).toHaveBeenCalledWith('room-1', 'Omar'))
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/game'))
  })

  it('a failed join says the table is no longer open', async () => {
    vi.spyOn(friendsApi, 'pulse').mockResolvedValue(pulse())
    useRoomStore.setState({ joinByRoomId: vi.fn().mockRejectedValue(new Error('full')), reset: vi.fn() })
    renderAt('/')
    fireEvent.click(await screen.findByTestId('invite-join'))
    expect((await screen.findByTestId('invite-closed')).textContent).toBe('This table is no longer open')
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('a failed join keeps the room I already hold and never shows the search screen', async () => {
    vi.spyOn(friendsApi, 'pulse').mockResolvedValue(pulse())
    const reset = vi.fn()
    useRoomStore.setState({ roomId: 'held', phase: 'joined', joinByRoomId: vi.fn().mockRejectedValue(new Error('full')), reset })
    renderAt('/')
    fireEvent.click(await screen.findByTestId('invite-join'))
    await screen.findByTestId('invite-closed')
    expect(reset).not.toHaveBeenCalled()
    expect(useRoomStore.getState().phase).toBe('joined')
  })

  it('Not now hides the invite and tells the server', async () => {
    vi.spyOn(friendsApi, 'pulse').mockResolvedValue(pulse())
    const notNow = vi.spyOn(friendsApi, 'notNow').mockResolvedValue({ sent: true })
    renderAt('/')
    fireEvent.click(await screen.findByTestId('invite-not-now'))
    await waitFor(() => expect(notNow).toHaveBeenCalledWith('room-1'))
    await waitFor(() => expect(screen.queryByTestId('invite-banner')).toBeNull())
  })

  it('shows one invite at a time', async () => {
    vi.spyOn(friendsApi, 'pulse').mockResolvedValue(pulse(['room-1', 'room-2']))
    renderAt('/')
    await screen.findByTestId('invite-text')
    expect(screen.getAllByTestId('invite-banner')).toHaveLength(1)
  })

  it('stays hidden on the game page and when there is no invite', async () => {
    const spy = vi.spyOn(friendsApi, 'pulse').mockResolvedValue(pulse())
    renderAt('/game')
    await waitFor(() => expect(spy).toHaveBeenCalled())
    expect(screen.queryByTestId('invite-banner')).toBeNull()
  })

  it('no banner and no pulse when signed out', async () => {
    useAuthStore.setState({ user: null })
    const spy = vi.spyOn(friendsApi, 'pulse').mockResolvedValue(pulse())
    renderAt('/')
    await new Promise((r) => setTimeout(r, 50))
    expect(spy).not.toHaveBeenCalled()
    expect(screen.queryByTestId('invite-banner')).toBeNull()
  })
})
