import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { StartNowButton, WaitingForHost } from '../components/StartNowButton'
import { useRoomStore } from '../store/roomStore'
import { useTableStore } from '../store/tableStore'
import { ApiError } from '../lib/api'
import { makeRoom } from './fixtures/views'

function setRoom(status: 'Waiting' | 'Starting' | 'InProgress') {
  useTableStore.setState({ room: makeRoom(status) })
}

describe('StartNowButton', () => {
  beforeEach(() => {
    useRoomStore.setState({ canStart: true })
    setRoom('Waiting')
  })

  it('shows only to the starter while the room is waiting', () => {
    const { rerender } = render(<StartNowButton />)
    expect(screen.getByTestId('start-now').textContent).toBe('Start now with bots')
    useRoomStore.setState({ canStart: false })
    rerender(<StartNowButton />)
    expect(screen.queryByTestId('start-now')).toBeNull()
  })

  it('disappears once the room is starting', () => {
    setRoom('Starting')
    render(<StartNowButton />)
    expect(screen.queryByTestId('start-now')).toBeNull()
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

  it('NOT_HOST shows its sentence and re-enables the button', async () => {
    useRoomStore.setState({ startNow: vi.fn().mockRejectedValue(new ApiError('x', 'NOT_HOST', 403)) })
    render(<StartNowButton />)
    fireEvent.click(screen.getByTestId('start-now'))
    expect((await screen.findByRole('alert')).textContent).toBe('Only the host can start.')
    expect((screen.getByTestId('start-now') as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('WaitingForHost', () => {
  beforeEach(() => { vi.useFakeTimers(); setRoom('Waiting'); useTableStore.setState({ room: { ...makeRoom('Waiting'), private: true } }) })
  afterEach(() => { vi.useRealTimers() })

  it('appears after 5 s for people who cannot start, never for the starter', () => {
    useRoomStore.setState({ canStart: false })
    const { unmount } = render(<WaitingForHost />)
    expect(screen.queryByTestId('waiting-for-host')).toBeNull()
    act(() => { vi.advanceTimersByTime(5100) })
    expect(screen.getByTestId('waiting-for-host').textContent).toBe('Waiting for the host.')
    unmount()
    useRoomStore.setState({ canStart: true })
    render(<WaitingForHost />)
    act(() => { vi.advanceTimersByTime(6000) })
    expect(screen.queryByTestId('waiting-for-host')).toBeNull()
  })

  it('never shows in a Quick Join room (no host)', () => {
    useRoomStore.setState({ canStart: false })
    useTableStore.setState({ room: { ...makeRoom('Waiting'), private: false } })
    render(<WaitingForHost />)
    act(() => { vi.advanceTimersByTime(6000) })
    expect(screen.queryByTestId('waiting-for-host')).toBeNull()
  })

  it('is hidden once the table is starting', () => {
    useRoomStore.setState({ canStart: false })
    setRoom('Starting')
    render(<WaitingForHost />)
    act(() => { vi.advanceTimersByTime(6000) })
    expect(screen.queryByTestId('waiting-for-host')).toBeNull()
  })
})
