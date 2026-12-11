import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { StartNowButton, WaitingForHost } from '../components/StartNowButton'
import { useAuthStore } from '../store/authStore'
import { useRoomStore } from '../store/roomStore'
import { useTableStore } from '../store/tableStore'
import { ApiError } from '../lib/api'
import type { RoomStateMsg } from '../types/generated/RoomStateMsg'
import { makeRoom } from './fixtures/views'

const human = (id: string) => ({ Human: { user_id: id, username: id, connected: true, avatar: { face: 0, color: 0 } } })

/** Ann (u0, seat 0) and Bo (u1, seat 1) wait; `host` is the server's pick. */
function setRoom(status: RoomStateMsg['status'], over: Partial<RoomStateMsg> = {}) {
  useTableStore.setState({ room: { ...makeRoom(status), seats: [human('u0'), human('u1'), 'Empty', 'Empty'], host: 0, ...over } })
}
const me = (id: string) => useAuthStore.setState({ user: { id, username: id } as never })

describe('StartNowButton (the host is room.host)', () => {
  beforeEach(() => { me('u0'); setRoom('Waiting') })

  it('shows only to the host while the room is waiting', () => {
    const { rerender } = render(<StartNowButton />)
    expect(screen.getByTestId('start-now').textContent).toBe('Start now with bots')
    me('u1')
    rerender(<StartNowButton />)
    expect(screen.queryByTestId('start-now')).toBeNull()
  })

  it('host change: the next player gets the button when room.host moves to them', () => {
    me('u1')
    const { rerender } = render(<StartNowButton />)
    expect(screen.queryByTestId('start-now')).toBeNull()
    act(() => { setRoom('Waiting', { seats: ['Empty', human('u1'), 'Empty', 'Empty'], host: 1 }) })
    rerender(<StartNowButton />)
    expect(screen.getByTestId('start-now')).toBeTruthy()
  })

  it('disappears once the room is starting', () => {
    setRoom('Starting')
    render(<StartNowButton />)
    expect(screen.queryByTestId('start-now')).toBeNull()
  })

  it('is disabled with "in 14s" while start_in_ms runs, then opens', () => {
    vi.useFakeTimers()
    try {
      setRoom('Waiting', { start_in_ms: 14_000 })
      render(<StartNowButton />)
      const b = screen.getByTestId('start-now') as HTMLButtonElement
      expect(b.textContent).toBe('Start now with bots in 14s')
      expect(b.disabled).toBe(true)
      act(() => { vi.advanceTimersByTime(14_500) })
      expect((screen.getByTestId('start-now') as HTMLButtonElement).disabled).toBe(false)
      expect(screen.getByTestId('start-now').textContent).toBe('Start now with bots')
    } finally { vi.useRealTimers() }
  })

  it('press calls startNow and shows Starting… disabled', async () => {
    const startNow = vi.fn().mockReturnValue(new Promise(() => undefined))
    useRoomStore.setState({ startNow })
    render(<StartNowButton />)
    fireEvent.click(screen.getByTestId('start-now'))
    expect(startNow).toHaveBeenCalled()
    await waitFor(() => expect(screen.getByTestId('start-now').textContent).toBe('Starting…'))
    expect((screen.getByTestId('start-now') as HTMLButtonElement).disabled).toBe(true)
  })

  it('a stuck Starting… resets once the room leaves Waiting and is waiting again', async () => {
    useRoomStore.setState({ startNow: vi.fn().mockReturnValue(new Promise(() => undefined)) })
    render(<StartNowButton />)
    fireEvent.click(screen.getByTestId('start-now'))
    await waitFor(() => expect(screen.getByTestId('start-now').textContent).toBe('Starting…'))
    act(() => { setRoom('Starting') })
    act(() => { setRoom('Waiting') })
    expect(screen.getByTestId('start-now').textContent).toBe('Start now with bots')
  })

  it('NOT_HOST and TOO_EARLY show their sentence and re-enable the button', async () => {
    useRoomStore.setState({ startNow: vi.fn().mockRejectedValueOnce(new ApiError('x', 'NOT_HOST', 403)).mockRejectedValueOnce(new ApiError('x', 'TOO_EARLY', 409)) })
    render(<StartNowButton />)
    fireEvent.click(screen.getByTestId('start-now'))
    expect((await screen.findByRole('alert')).textContent).toBe('Only the host can start.')
    expect((screen.getByTestId('start-now') as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(screen.getByTestId('start-now'))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Not yet. Try again in a moment.'))
  })
})

describe('WaitingForHost', () => {
  beforeEach(() => { vi.useFakeTimers(); me('u1'); setRoom('Waiting') })
  afterEach(() => { vi.useRealTimers() })

  it('appears after 5 s for people who are not the host, never for the host', () => {
    const { unmount } = render(<WaitingForHost />)
    expect(screen.queryByTestId('waiting-for-host')).toBeNull()
    act(() => { vi.advanceTimersByTime(5100) })
    expect(screen.getByTestId('waiting-for-host').textContent).toBe('Waiting for the host.')
    unmount()
    me('u0')
    render(<WaitingForHost />)
    act(() => { vi.advanceTimersByTime(6000) })
    expect(screen.queryByTestId('waiting-for-host')).toBeNull()
  })

  it('is hidden once the table is starting', () => {
    setRoom('Starting')
    render(<WaitingForHost />)
    act(() => { vi.advanceTimersByTime(6000) })
    expect(screen.queryByTestId('waiting-for-host')).toBeNull()
  })
})
