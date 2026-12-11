import { avatarUrl } from '../lib/avatars'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ClubScreen, { formatWhen } from '../components/clubs/ClubScreen'
import { ApiError } from '../lib/api'
import { clubsApi } from '../lib/clubsApi'
import { page } from './fixtures/clubs'
import { CLUB_TEXT } from '../config/clubText'

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})
vi.mock('../store/authStore', async () => {
  const { selectorMock } = await import('./mockStore')
  return { useAuthStore: (sel?: (s: unknown) => unknown) => selectorMock({ user: { id: 'me', username: 'Ann' } })(sel) }
})
const entry = { startTable: vi.fn(), joinTable: vi.fn(), openTable: vi.fn() }
vi.mock('../components/clubs/roomEntry', () => ({ useClubRoomEntry: () => entry }))

function renderScreen() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/clubs/c1']}><Routes><Route path="/clubs/:id" element={<ClubScreen />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ClubScreen', () => {
  beforeEach(() => { vi.restoreAllMocks(); mockNavigate.mockReset(); entry.startTable.mockReset(); entry.joinTable.mockReset(); entry.openTable.mockReset() })

  it('loading shows grey rows', () => {
    vi.spyOn(clubsApi, 'page').mockReturnValue(new Promise(() => undefined))
    renderScreen()
    expect(screen.getByTestId('loading-rows')).toBeTruthy()
  })

  it('error shows a sentence and Retry', async () => {
    vi.spyOn(clubsApi, 'page').mockRejectedValue(new ApiError('x', 'NETWORK', 0))
    renderScreen()
    expect((await screen.findByRole('alert', {}, { timeout: 3000 })).textContent).toContain('Could not load this club.')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  })

  it('NOT_IN_CLUB replaces the page', async () => {
    vi.spyOn(clubsApi, 'page').mockRejectedValue(new ApiError('x', 'NOT_IN_CLUB', 403))
    renderScreen()
    expect((await screen.findByTestId('not-in-club')).textContent).toContain('You are not in this club.')
    fireEvent.click(screen.getByRole('button', { name: 'Back to clubs' }))
    expect(mockNavigate).toHaveBeenCalledWith('/clubs')
  })

  it('empty club: main button, empty tables, alone rank line, empty history', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page({}, 'Member'))
    renderScreen()
    await screen.findByTestId('start-table')
    expect(screen.getByTestId('tables-empty').textContent).toMatch(/No tables yet/)
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Rank' }), { button: 0 })
    fireEvent.click(screen.getByRole('tab', { name: 'Rank' }))
    expect((await screen.findByTestId('rank-alone')).textContent).toMatch(/Play with a friend/)
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'History' }), { button: 0 })
    fireEvent.click(screen.getByRole('tab', { name: 'History' }))
    expect((await screen.findByTestId('history-empty')).textContent).toBe('No games yet.')
  })

  it('Start a table calls the room entry with the club id', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page())
    entry.startTable.mockResolvedValue(undefined)
    renderScreen()
    fireEvent.click(await screen.findByTestId('start-table'))
    await waitFor(() => expect(entry.startTable).toHaveBeenCalledWith('c1'))
  })

  it('tables: Join on waiting, Playing without button, Back to your table when mine', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page({
      tables: [
        { room_id: 'r1', status: 'Waiting', players: ['Bo'], open_seats: 3, mine: false },
        { room_id: 'r2', status: 'InProgress', players: ['Cy', 'Di'], open_seats: 0, mine: false },
      ],
    }))
    entry.joinTable.mockResolvedValue(undefined)
    renderScreen()
    const rows = await screen.findAllByTestId('table-row')
    expect(within(rows[1]).queryByRole('button')).toBeNull()
    expect(rows[1].textContent).toContain('Playing')
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Join' }))
    await waitFor(() => expect(entry.joinTable).toHaveBeenCalledWith('r1'))
  })

  it('joining a table that just closed says so and refetches', async () => {
    const get = vi.spyOn(clubsApi, 'page').mockResolvedValue(page({ tables: [{ room_id: 'r1', status: 'Waiting', players: ['Bo'], open_seats: 3, mine: false }] }))
    entry.joinTable.mockRejectedValue(new ApiError('not found', 'NOT_FOUND', 404))
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Join' }))
    await waitFor(() => expect(document.body.textContent).toContain('That table is gone.'))
    expect(document.body.textContent).not.toContain('Club not found')
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThanOrEqual(2))
  })

  it('my table turns the main button into Back to your table', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page({ tables: [{ room_id: 'r9', status: 'Waiting', players: ['Ann'], open_seats: 3, mine: true }] }))
    renderScreen()
    const btn = await screen.findByTestId('start-table')
    expect(btn.textContent).toBe('Back to your table')
    fireEvent.click(btn)
    expect(entry.openTable).toHaveBeenCalledWith('r9')
  })

  it('rank highlights my row and history marks vs bots', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page({
      rank: [
        { rank: 1, user_id: 'u2', username: 'Bo', games: 2, wins: 2, points: 6, score: 80, avatar: { face: 0, color: 0 } },
        { rank: 2, user_id: 'me', username: 'Ann', games: 2, wins: 0, points: 2, score: 10, avatar: { face: 0, color: 0 } },
      ],
      history: [{ id: 'g1', finished_at: new Date().toISOString(), ranked: false, seats: [
        { name: 'Ann', score: 41, place: 1 }, { name: 'Bot 2', score: 3, place: 2 }, { name: 'Bot 3', score: 2, place: 3 }, { name: 'SamehTheBot', score: -8, place: 4 }] }],
    }))
    renderScreen()
    await screen.findByTestId('start-table')
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Rank' }), { button: 0 })
    fireEvent.click(screen.getByRole('tab', { name: 'Rank' }))
    const rows = await screen.findAllByTestId('rank-row')
    expect(rows[1].getAttribute('data-me')).toBe('true')
    expect(rows[0].getAttribute('data-me')).toBe('false')
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'History' }), { button: 0 })
    fireEvent.click(screen.getByRole('tab', { name: 'History' }))
    const h = await screen.findByTestId('history-row')
    expect(h.textContent).toContain('vs bots')
    expect(h.textContent).toContain('Ann 41')
    expect(h.textContent).toContain('SamehTheBot -8')
    expect(h.textContent).toMatch(/^Today/)
  })

  it('formatWhen says Today for today', () => {
    const now = new Date('2026-12-11T20:30:00')
    expect(formatWhen('2026-12-11T20:14:00', now)).toMatch(/^Today /)
    expect(formatWhen('2026-12-09T20:14:00', now)).toMatch(/^9 Dec /)
  })

  it('owner sees requests in the members sheet and can say yes / no', async () => {
    const p = page({ requests: [{ user_id: 'u9', username: 'Zed', is_owner: false, avatar: { face: 0, color: 0 } }] })
    vi.spyOn(clubsApi, 'page').mockResolvedValue(p)
    const member = vi.spyOn(clubsApi, 'member').mockResolvedValue(page())
    renderScreen()
    fireEvent.click(await screen.findByTestId('members-button'))
    const req = await screen.findByTestId('requests')
    expect(req.textContent).toContain('Zed')
    fireEvent.click(within(req).getByRole('button', { name: 'Say yes' }))
    await waitFor(() => expect(member).toHaveBeenCalledWith('c1', 'u9', 'approve'))
    expect(screen.getByTestId('invite-code').textContent).toBe('K7X92MQ4')
  })

  it('a member sees no requests, no per-person menu, and a short club menu', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page({ requests: [{ user_id: 'u9', username: 'Zed', is_owner: false, avatar: { face: 0, color: 0 } }] }, 'Member'))
    renderScreen()
    fireEvent.click(await screen.findByTestId('members-button'))
    await screen.findByTestId('member-list')
    expect(screen.queryByTestId('requests')).toBeNull()
    expect(screen.queryByLabelText(/More for/)).toBeNull()
  })

  it('members show their avatar picture', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page())
    renderScreen()
    fireEvent.click(await screen.findByTestId('members-button'))
    await screen.findByTestId('member-list')
    const imgs = screen.getAllByTestId('member-avatar')
    expect(imgs.length).toBeGreaterThanOrEqual(2)
    expect(imgs[0]?.getAttribute('src')).toBe(avatarUrl({ face: 0, color: 0 }))
  })

  it('owner sees a per-person menu', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page())
    renderScreen()
    fireEvent.click(await screen.findByTestId('members-button'))
    expect(await screen.findByLabelText('More for Bo')).toBeTruthy()
    expect(screen.queryByLabelText('More for Ann')).toBeNull()
  })

  it('owner leaving with others shows the hand-over sentence and no dialog', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page())
    const leave = vi.spyOn(clubsApi, 'leave')
    renderScreen()
    const menu = await screen.findByTestId('club-menu')
    fireEvent.pointerDown(menu, { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Leave club' }))
    expect((await screen.findByTestId('club-notice')).textContent).toBe('Make someone else owner first.')
    expect(leave).not.toHaveBeenCalled()
  })

  it('a member leaving confirms first, then goes back to the list', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page({}, 'Member'))
    const leave = vi.spyOn(clubsApi, 'leave').mockResolvedValue({ deleted: false })
    renderScreen()
    fireEvent.pointerDown(await screen.findByTestId('club-menu'), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Leave club' }))
    expect((await screen.findByTestId('confirm-text')).textContent).toBe('Leave Golden Falcons 7? You can join again from the list.')
    expect(leave).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(leave).toHaveBeenCalledWith('c1'))
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/clubs'))
  })

  it('owner menu has settings, new code and delete; a member menu does not', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page())
    renderScreen()
    fireEvent.pointerDown(await screen.findByTestId('club-menu'), { button: 0, ctrlKey: false })
    for (const n of ['Club settings', 'New code', 'Leave club', 'Delete club']) expect(await screen.findByRole('menuitem', { name: n })).toBeTruthy()
  })

  it('member menu shows only Leave club', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page({}, 'Member'))
    renderScreen()
    fireEvent.pointerDown(await screen.findByTestId('club-menu'), { button: 0, ctrlKey: false })
    await screen.findByRole('menuitem', { name: 'Leave club' })
    expect(screen.queryByRole('menuitem', { name: 'Delete club' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Club settings' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'New code' })).toBeNull()
  })

  it('the selected tab is marked and the others are not', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page())
    renderScreen()
    await screen.findByTestId('start-table')
    expect(screen.getByRole('tab', { name: 'Tables' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Rank' }), { button: 0 })
    fireEvent.click(screen.getByRole('tab', { name: 'Rank' }))
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Rank' }).getAttribute('aria-selected')).toBe('true'))
    expect(screen.getByRole('tab', { name: 'Tables' }).getAttribute('aria-selected')).toBe('false')
  })

  it('menu rows are 44px, light, and Delete club is red', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page())
    renderScreen()
    fireEvent.pointerDown(await screen.findByTestId('club-menu'), { button: 0, ctrlKey: false })
    const del = await screen.findByRole('menuitem', { name: 'Delete club' })
    expect(del.style.color).toBe('rgb(248, 113, 113)')
    expect(del.style.minHeight).toBe('44px')
    expect(screen.getByRole('menuitem', { name: 'Leave club' }).style.color).toBe('rgb(244, 244, 245)')
  })

  it('a failed poll keeps the cached page; a removal replaces it', async () => {
    const get = vi.spyOn(clubsApi, 'page').mockResolvedValueOnce(page()).mockRejectedValue(new ApiError('x', 'NETWORK', 0))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/clubs/c1']}><Routes><Route path="/clubs/:id" element={<ClubScreen />} /></Routes></MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByTestId('start-table')
    await client.invalidateQueries({ queryKey: ['club', 'me', 'c1'] })
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThanOrEqual(3), { timeout: 3000 })
    expect(screen.getByTestId('start-table')).toBeTruthy()
    expect(screen.queryByText('Could not load this club.')).toBeNull()
    get.mockRejectedValue(new ApiError('x', 'NOT_IN_CLUB', 403))
    await client.invalidateQueries({ queryKey: ['club', 'me', 'c1'] })
    expect((await screen.findByTestId('not-in-club')).textContent).toContain('You are not in this club.')
  })

  it('a member action error shows inside the members sheet; 404 refetches with a "no longer there" line', async () => {
    const get = vi.spyOn(clubsApi, 'page').mockResolvedValue(page({ requests: [{ user_id: 'u9', username: 'Zed', is_owner: false, avatar: { face: 0, color: 0 } }] }))
    vi.spyOn(clubsApi, 'member').mockRejectedValueOnce(new ApiError('x', 'TOO_MANY_CLUBS', 409)).mockRejectedValueOnce(new ApiError('not found', 'NOT_FOUND', 404))
    renderScreen()
    fireEvent.click(await screen.findByTestId('members-button'))
    const sheet = await screen.findByTestId('members-sheet')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Say yes' }))
    await waitFor(() => expect(within(sheet).getByTestId('members-error').textContent).toBe('That person cannot join more clubs right now.'))
    const before = get.mock.calls.length
    fireEvent.click(within(sheet).getByRole('button', { name: 'Say yes' }))
    await waitFor(() => expect(within(sheet).getByTestId('members-error').textContent).toMatch(/no longer there/))
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(before))
  })

  it('cancelling the share sheet copies nothing and the code button stays Copy', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    Object.defineProperty(navigator, 'share', { value: vi.fn().mockRejectedValue(new DOMException('x', 'AbortError')), configurable: true })
    try {
      vi.spyOn(clubsApi, 'page').mockResolvedValue(page())
      renderScreen()
      fireEvent.click(await screen.findByTestId('members-button'))
      fireEvent.click(await screen.findByTestId('invite-button'))
      await waitFor(() => expect((navigator.share as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1))
      expect(write).not.toHaveBeenCalled()
      expect(screen.getByTestId('copy-code').textContent).toBe('Copy')
      expect(screen.queryByTestId('invite-menu')).toBeNull()
    } finally {
      Reflect.deleteProperty(navigator, 'share')
    }
  })

  it('without navigator.share the Invite button opens WhatsApp, Email and Copy link', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page())
    renderScreen()
    fireEvent.click(await screen.findByTestId('members-button'))
    fireEvent.click(await screen.findByTestId('invite-button'))
    expect(screen.getByTestId('invite-whatsapp').getAttribute('href')).toContain('https://wa.me/?text=')
    expect(screen.getByTestId('invite-email').getAttribute('href')).toMatch(/^mailto:/)
    expect(screen.getByTestId('invite-copy')).toBeTruthy()
  })

  it('the leave line fits the club: a public club needs no code', () => {
    expect(CLUB_TEXT.confirmLeave('X', 'Public')).toBe('Leave X? You can join again from the list.')
    expect(CLUB_TEXT.confirmLeave('X', 'Request')).toContain('ask to join again')
    expect(CLUB_TEXT.confirmLeave('X', 'Private')).toContain('with the code')
  })

  it('Rank columns run games, points, wins; a shared rank reads T-1; the note covers 4th and ties', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page({ rank: [
      { rank: 1, user_id: 'u2', username: 'Bo', games: 2, wins: 1, points: 5, score: 80, avatar: { face: 0, color: 0 } },
      { rank: 1, user_id: 'me', username: 'Ann', games: 2, wins: 0, points: 5, score: 80, avatar: { face: 0, color: 0 } },
      { rank: 3, user_id: 'u3', username: 'Cy', games: 2, wins: 0, points: 1, score: 10, avatar: { face: 0, color: 0 } },
    ] }))
    renderScreen()
    await screen.findByTestId('start-table')
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Rank' }), { button: 0 })
    const heads = (await screen.findAllByRole('columnheader')).map((h) => h.textContent)
    expect(heads).toEqual(['#', 'Name', 'Games', 'Points', 'Wins'])
    const rows = screen.getAllByTestId('rank-row')
    expect(Array.from(rows[0].querySelectorAll('td')).map((c) => c.textContent)).toEqual(['T-1', 'Bo', '2', '5', '1'])
    expect(rows[1].querySelector('td')?.textContent).toBe('T-1')
    expect(rows[2].querySelector('td')?.textContent).toBe('3')
    expect(document.body.textContent).toContain('0 for 4th')
    expect(document.body.textContent).toContain('2.5 each')
  })

  it('Join on a table is disabled while the first request runs', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page({ tables: [{ room_id: 'r1', status: 'Waiting', players: ['Bo'], open_seats: 3, mine: false }] }))
    entry.joinTable.mockReturnValue(new Promise(() => undefined))
    renderScreen()
    const btn = await screen.findByRole('button', { name: 'Join' })
    fireEvent.click(btn)
    await waitFor(() => expect((screen.getByRole('button', { name: 'Join' }) as HTMLButtonElement).disabled).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    expect(entry.joinTable).toHaveBeenCalledTimes(1)
  })

  it('a history row opens the final scores of that game', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page({ history: [{ id: 'g1', finished_at: new Date().toISOString(), ranked: true, seats: [
      { name: 'Ann', score: 10, place: 3 }, { name: 'Bo', score: 90, place: 1 }, { name: 'Cy', score: 50, place: 2 }, { name: 'Di', score: 5, place: 4 },
    ] }] }))
    renderScreen()
    await screen.findByTestId('start-table')
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'History' }), { button: 0 })
    fireEvent.click(await screen.findByTestId('history-row'))
    const rows = await screen.findAllByTestId('game-score-row')
    expect(rows.map((r) => r.textContent)).toEqual(['1. Bo90', '2. Cy50', '3. Ann10', '4. Di5'])
  })

  it('start-table error shows a plain sentence', async () => {
    vi.spyOn(clubsApi, 'page').mockResolvedValue(page())
    entry.startTable.mockRejectedValue(new ApiError('x', 'RATE_LIMITED', 429))
    renderScreen()
    fireEvent.click(await screen.findByTestId('start-table'))
    expect((await screen.findByTestId('club-notice')).textContent).toBe('Too many tries. Wait a little.')
  })
})
