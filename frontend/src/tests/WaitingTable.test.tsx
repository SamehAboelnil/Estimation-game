import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { WaitingTable } from '../components/WaitingTable'
import { useAuthStore } from '../store/authStore'
import { useRoomStore } from '../store/roomStore'
import { useTableStore } from '../store/tableStore'
import type { RoomStateMsg } from '../types/generated/RoomStateMsg'
import { makeRoom } from './fixtures/views'

vi.mock('../components/friends/RoomInviteButton', async () => { const { InviteButton } = await import('../components/InviteButton'); return { RoomInviteButton: (p: { message: string; url: string }) => <InviteButton message={p.message} url={p.url} /> } })
vi.mock('../components/friends/AddFriendButton', () => ({ AddFriendButton: () => null }))
vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => null }))

const human = (id: string) => ({ Human: { user_id: id, username: id, connected: true, avatar: { face: 0, color: 0 } } })

function setRoom(over: Partial<RoomStateMsg> = {}) {
  useTableStore.setState({ room: { ...makeRoom('Waiting'), seats: [human('u0'), 'Empty', 'Empty', 'Empty'], host: 0, ...over } })
}
const show = () => render(<MemoryRouter><WaitingTable /></MemoryRouter>)

describe('WaitingTable', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: { id: 'u0', username: 'u0' } as never })
    useRoomStore.setState({ inviteCode: null })
  })
  afterEach(() => { vi.useRealTimers() })

  it('seats me first with my name; the other seats are open', () => {
    setRoom()
    show()
    expect(screen.getByTestId('seat-0').textContent).toContain('u0')
    expect(screen.getAllByText('WAITING')).toHaveLength(3)
  })

  it('a club or private table far from the bot fill says "Waiting for friends (n of 4)"', () => {
    setRoom({ private: true, bots_in_ms: 540_000, seats: [human('u0'), human('u1'), 'Empty', 'Empty'] })
    show()
    expect(screen.getByTestId('waiting-line').textContent).toBe('Waiting for friends (2 of 4)')
  })

  it('within the last minute it shows "Bots join in 0:42" and counts down', () => {
    vi.useFakeTimers()
    setRoom({ bots_in_ms: 42_000 })
    show()
    expect(screen.getByTestId('waiting-line').textContent).toBe('Bots join in 0:42')
    act(() => { vi.advanceTimersByTime(2100) })
    expect(screen.getByTestId('waiting-line').textContent).toBe('Bots join in 0:39')
  })

  it('the host sees Start; others see the host line; the Invite button is there for a public table', () => {
    setRoom()
    const { unmount } = show()
    expect(screen.getByTestId('start-now')).toBeTruthy()
    expect(screen.getByTestId('invite-button')).toBeTruthy()
    unmount()
    setRoom({ host: 1, seats: [human('u0'), human('u1'), 'Empty', 'Empty'] })
    show()
    expect(screen.queryByTestId('start-now')).toBeNull()
  })

  it('the headline counts the open seats', () => {
    setRoom()
    const { unmount } = show()
    expect(screen.getByTestId('waiting-headline').textContent).toBe('Waiting for 3 more players')
    unmount()
    setRoom({ seats: [human('u0'), human('u1'), 'Bot', 'Empty'] })
    show()
    expect(screen.getByTestId('waiting-headline').textContent).toBe('Waiting for 1 more player')
  })

  it('a seat that fills pops with a green ring and a "sat down" toast; the first snapshot does not', () => {
    vi.useFakeTimers()
    setRoom({ seats: [human('u0'), human('u1'), 'Empty', 'Empty'] })
    show()
    expect(screen.queryByTestId('seat-arrived-1')).toBeNull()
    expect(screen.queryByTestId('seat-toast')).toBeNull()
    act(() => { setRoom({ seats: [human('u0'), human('u1'), human('u2'), 'Empty'] }) })
    expect(screen.getByTestId('seat-arrived-2')).toBeTruthy()
    expect(screen.queryByTestId('seat-arrived-1')).toBeNull()
    expect(screen.getByTestId('seat-toast').textContent).toBe('u2 sat down')
    act(() => { vi.advanceTimersByTime(1300) })
    expect(screen.queryByTestId('seat-arrived-2')).toBeNull()
    act(() => { vi.advanceTimersByTime(1300) })
    expect(screen.queryByTestId('seat-toast')).toBeNull()
  })

  it('a bot taking a seat pops it but says nothing', () => {
    setRoom()
    show()
    act(() => { setRoom({ seats: [human('u0'), 'Bot', 'Empty', 'Empty'] }) })
    expect(screen.getByTestId('seat-arrived-1')).toBeTruthy()
    expect(screen.queryByTestId('seat-toast')).toBeNull()
  })
  it('a private table with a code shows the code row and Invite; a club table (no code) shows no Invite', () => {
    setRoom({ private: true, invite_code: 'K7X-92M' })
    const { unmount } = show()
    expect(screen.getByTestId('invite-code').textContent).toBe('K7X-92M')
    expect(screen.getByTestId('invite-button')).toBeTruthy()
    unmount()
    setRoom({ private: true, invite_code: null })
    show()
    expect(screen.queryByTestId('invite-button')).toBeNull()
    expect(screen.queryByTestId('invite-code-row')).toBeNull()
  })

  it('a failed code copy says Select the code', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockRejectedValue(new Error('no')) }, configurable: true })
    Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true })
    setRoom({ private: true, invite_code: 'K7X-92M' })
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(await screen.findByRole('button', { name: 'Select the code' })).toBeTruthy()
  })

  it('before the first snapshot it says Connecting and offers neither Start nor Invite', () => {
    useTableStore.setState({ room: null })
    render(<MemoryRouter><WaitingTable provisional={{ ...makeRoom('Waiting'), seats: [human('u0'), 'Empty', 'Empty', 'Empty'] }} /></MemoryRouter>)
    expect(screen.getByTestId('connecting-note').textContent).toBe('Connecting…')
    expect(screen.queryByTestId('start-now')).toBeNull()
    expect(screen.queryByTestId('invite-button')).toBeNull()
  })
})
