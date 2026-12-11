import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RoomInviteButton } from '../components/friends/RoomInviteButton'
import { AddFriendButton } from '../components/friends/AddFriendButton'
import { friendsApi } from '../lib/friendsApi'
import { useAuthStore } from '../store/authStore'
import type { FriendsPage } from '../types/generated/FriendsPage'

const av = { face: 1, color: 2 }
const page = (friends: FriendsPage['friends']): FriendsPage => ({ friends, requests: [], blocked: [], code: 'X', appear_offline: false, allow_invites: true })
const friend = (n: string, can: boolean) => ({ person: { user_id: `id-${n}`, username: n, avatar: av }, status: 'Online' as const, can_invite: can })
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>)

describe('RoomInviteButton', () => {
  beforeEach(() => { vi.restoreAllMocks(); useAuthStore.setState({ user: { id: 'me', username: 'Me' } as never }) })

  it('lists only invitable friends; Invite sends once and says Invited', async () => {
    vi.spyOn(friendsApi, 'page').mockResolvedValue(page([friend('Layla', true), friend('Omar', false)]))
    const invite = vi.spyOn(friendsApi, 'invite').mockResolvedValue({ sent: true })
    wrap(<RoomInviteButton roomId="r1" message="Join" url="http://x/join/r1" />)
    await waitFor(() => expect(screen.getByTestId('invite-button')).toBeTruthy())
    await waitFor(async () => { fireEvent.click(screen.getByTestId('invite-button')); expect(await screen.findAllByTestId('invite-friend-row')).toHaveLength(1) })
    fireEvent.click(screen.getByTestId('invite-friend'))
    await waitFor(() => expect(invite).toHaveBeenCalledWith('r1', 'id-Layla'))
    await waitFor(() => expect(screen.getByTestId('invite-friend').textContent).toBe('Invited'))
    expect(screen.getByTestId('invite-friend').hasAttribute('disabled')).toBe(true)
  })

  it('with nobody to list it shows the plain share menu', async () => {
    vi.spyOn(friendsApi, 'page').mockResolvedValue(page([friend('Omar', false)]))
    wrap(<RoomInviteButton roomId="r1" message="Join" url="http://x/join/r1" />)
    fireEvent.click(await screen.findByTestId('invite-button'))
    await screen.findByTestId('invite-menu')
    expect(screen.queryByTestId('invite-friends')).toBeNull()
  })
})

describe('AddFriendButton', () => {
  beforeEach(() => { vi.restoreAllMocks(); useAuthStore.setState({ user: { id: 'me', username: 'Me' } as never }) })

  it('sends a request by user id and says Request sent', async () => {
    vi.spyOn(friendsApi, 'page').mockResolvedValue(page([]))
    const req = vi.spyOn(friendsApi, 'request').mockResolvedValue({ sent: true })
    wrap(<AddFriendButton userId="u9" />)
    fireEvent.click(await screen.findByTestId('add-friend'))
    await waitFor(() => expect(req).toHaveBeenCalledWith({ user_id: 'u9' }))
    expect((await screen.findByTestId('add-friend-sent')).textContent).toBe('Request sent')
  })

  it('is hidden for a friend and for myself', async () => {
    const spy = vi.spyOn(friendsApi, 'page').mockResolvedValue(page([friend('Layla', true)]))
    wrap(<><AddFriendButton userId="id-Layla" /><AddFriendButton userId="me" /></>)
    await waitFor(() => expect(spy).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('add-friend')).toBeNull()
  })
})
