import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import FriendsScreen from '../components/friends/FriendsScreen'
import FriendLinkScreen from '../components/friends/FriendLinkScreen'
import { FriendsTile } from '../components/friends/FriendsTile'
import { friendsApi } from '../lib/friendsApi'
import { ApiError } from '../lib/api'
import type { FriendsPage } from '../types/generated/FriendsPage'

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})

const page = (over: Partial<FriendsPage> = {}): FriendsPage => ({
  friends: [], requests: [], blocked: [], code: 'ABCD2345', appear_offline: false, allow_invites: true, ...over,
})
const person = (n: string) => ({ user_id: `id-${n}`, username: n, avatar: { face: 1, color: 2 } })

function wrap(ui: React.ReactElement, path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></QueryClientProvider>)
}

describe('FriendsScreen', () => {
  beforeEach(() => { vi.restoreAllMocks(); mockNavigate.mockReset() })

  it('shows loading, then the empty state and my link', async () => {
    vi.spyOn(friendsApi, 'page').mockResolvedValue(page())
    wrap(<FriendsScreen />)
    expect(screen.getByTestId('loading-rows')).toBeTruthy()
    expect((await screen.findByTestId('friends-empty')).textContent).toContain('No friends yet')
    expect(screen.getByTestId('link-text').textContent).toContain('/friend/ABCD2345')
  })

  it('shows an error with Retry', async () => {
    const spy = vi.spyOn(friendsApi, 'page').mockRejectedValueOnce(new ApiError('x', 'NETWORK', 0)).mockRejectedValueOnce(new ApiError('x', 'NETWORK', 0))
    spy.mockResolvedValue(page())
    wrap(<FriendsScreen />)
    expect((await screen.findByRole('alert')).textContent).toContain('Cannot reach')
    fireEvent.click(screen.getByText('Retry'))
    await screen.findByTestId('friends-empty')
  })

  it('lists friends with status and requests; accept and decline call the server', async () => {
    vi.spyOn(friendsApi, 'page').mockResolvedValue(page({
      friends: [
        { person: person('Layla'), status: 'Online', can_invite: true },
        { person: person('Omar'), status: 'Playing', can_invite: false },
        { person: person('Sara'), status: 'Offline', can_invite: false },
      ],
      requests: [person('Nour')],
    }))
    const act = vi.spyOn(friendsApi, 'act').mockResolvedValue(page({ requests: [person('Nour')] }))
    wrap(<FriendsScreen />)
    const rows = await screen.findAllByTestId('friend-row')
    expect(rows.map((r) => within(r).getByTestId('friend-status').textContent)).toEqual(['Online', 'Playing', 'Offline'])
    fireEvent.click(screen.getByTestId('accept'))
    await waitFor(() => expect(act).toHaveBeenCalledWith('id-Nour', 'Accept'))
    fireEvent.click(screen.getByTestId('decline'))
    await waitFor(() => expect(act).toHaveBeenCalledWith('id-Nour', 'Decline'))
  })

  it('add by name always says "Request sent"; errors say their sentence', async () => {
    vi.spyOn(friendsApi, 'page').mockResolvedValue(page())
    const req = vi.spyOn(friendsApi, 'request').mockResolvedValueOnce({ sent: true })
    wrap(<FriendsScreen />)
    await screen.findByTestId('friends-empty')
    fireEvent.change(screen.getByTestId('add-name'), { target: { value: ' layla ' } })
    fireEvent.click(screen.getByTestId('add-submit'))
    expect((await screen.findByTestId('add-notice')).textContent).toBe('Request sent')
    expect(req).toHaveBeenCalledWith({ username: 'layla' })
    req.mockRejectedValueOnce(new ApiError('x', 'RATE_LIMITED', 429))
    fireEvent.change(screen.getByTestId('add-name'), { target: { value: 'omar' } })
    fireEvent.click(screen.getByTestId('add-submit'))
    await waitFor(() => expect(screen.getByTestId('add-notice').textContent).toBe('Try again later.'))
  })

  it('remove and block ask first, then act; blocked people can be unblocked', async () => {
    vi.spyOn(friendsApi, 'page').mockResolvedValue(page({
      friends: [{ person: person('Layla'), status: 'Offline', can_invite: false }], blocked: [person('Zed')],
    }))
    const act = vi.spyOn(friendsApi, 'act').mockResolvedValue(page({ blocked: [person('Zed')] }))
    wrap(<FriendsScreen />)
    fireEvent.click(await screen.findByTestId('friend-menu'))
    fireEvent.click(screen.getByTestId('friend-block'))
    expect(screen.getByTestId('confirm-text').textContent).toContain('Block Layla')
    expect(act).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Block' }))
    await waitFor(() => expect(act).toHaveBeenCalledWith('id-Layla', 'Block'))
    fireEvent.click(screen.getByTestId('unblock'))
    await waitFor(() => expect(act).toHaveBeenCalledWith('id-Zed', 'Unblock'))
  })

  it('switches patch the settings', async () => {
    vi.spyOn(friendsApi, 'page').mockResolvedValue(page())
    const settings = vi.spyOn(friendsApi, 'settings').mockResolvedValue(page({ appear_offline: true }))
    wrap(<FriendsScreen />)
    fireEvent.click(await screen.findByTestId('appear-offline'))
    await waitFor(() => expect(settings).toHaveBeenCalledWith({ appear_offline: true }))
    await waitFor(() => expect(screen.getByTestId('appear-offline').getAttribute('aria-checked')).toBe('true'))
    expect(screen.getByTestId('allow-invites').getAttribute('aria-checked')).toBe('true')
  })

  it('reset link asks first', async () => {
    vi.spyOn(friendsApi, 'page').mockResolvedValue(page())
    const settings = vi.spyOn(friendsApi, 'settings').mockResolvedValue(page({ code: 'NEWCODE22' }))
    wrap(<FriendsScreen />)
    fireEvent.click(await screen.findByTestId('reset-link'))
    expect(settings).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'New link' , hidden: false }))
    await waitFor(() => expect(settings).toHaveBeenCalledWith({ reset_code: true }))
    await waitFor(() => expect(screen.getByTestId('link-text').textContent).toContain('NEWCODE22'))
  })
})

describe('FriendsTile', () => {
  beforeEach(() => { vi.restoreAllMocks() })
  it('shows a count dot only when requests wait, and opens the page', async () => {
    vi.spyOn(friendsApi, 'page').mockResolvedValue(page({ requests: [person('a'), person('b')] }))
    const open = vi.fn()
    wrap(<FriendsTile onOpen={open} />)
    expect((await screen.findByTestId('friends-dot')).textContent).toBe('2')
    fireEvent.click(screen.getByTestId('friends-tile'))
    expect(open).toHaveBeenCalled()
  })
  it('no dot with no requests', async () => {
    const spy = vi.spyOn(friendsApi, 'page').mockResolvedValue(page())
    wrap(<FriendsTile onOpen={() => undefined} />)
    await waitFor(() => expect(spy).toHaveBeenCalled())
    expect(screen.queryByTestId('friends-dot')).toBeNull()
  })
})

describe('FriendLinkScreen', () => {
  beforeEach(() => { vi.restoreAllMocks() })
  const link = () => wrap(<Routes><Route path="/friend/:code" element={<FriendLinkScreen />} /></Routes>, '/friend/ABCD2345')

  it('sends one request and says "Request sent"', async () => {
    const req = vi.spyOn(friendsApi, 'request').mockResolvedValue({ sent: true })
    link()
    expect((await screen.findByText('Request sent')).textContent).toBe('Request sent')
    expect(req).toHaveBeenCalledTimes(1)
    expect(req).toHaveBeenCalledWith({ code: 'ABCD2345' })
  })

  it('an unknown link says "Link not found"', async () => {
    vi.spyOn(friendsApi, 'request').mockRejectedValue(new ApiError('x', 'LINK_NOT_FOUND', 404))
    link()
    expect((await screen.findByTestId('friend-link-result')).textContent).toBe('Link not found')
    await waitFor(() => expect(screen.getByTestId('friend-link-result').textContent).toBe('Link not found'))
  })
})
