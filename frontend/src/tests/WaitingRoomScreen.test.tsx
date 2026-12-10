import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { useRoomStore } from '../store/roomStore'
import { useTableStore } from '../store/tableStore'
import WaitingRoomScreen from '../components/rooms/WaitingRoomScreen'
import { makeRoom, seedTable } from './fixtures/views'
import type { RoomStateMsg } from '../types/generated/RoomStateMsg'

vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => null }))

function room(over: Partial<RoomStateMsg> = {}): RoomStateMsg {
  return {
    ...makeRoom('Waiting'),
    seats: [{ Human: { user_id: 'u0', username: 'Host', connected: true } }, 'Empty', 'Empty', 'Empty'],
    ...over,
  }
}

async function seed(over: Partial<RoomStateMsg> = {}, store: Record<string, unknown> = {}) {
  await seedTable(null, room(over))
  useRoomStore.setState({ phase: 'joined', roomId: 'r1', mySlot: 0, isHost: true, inviteCode: null, ...store })
}

describe('WaitingRoomScreen', () => {
  beforeEach(() => {
    useRoomStore.setState({ phase: 'idle', showExitConfirm: false, errorMessage: null })
    useTableStore.getState().disconnect()
  })

  it('shows WAITING ROOM and 1 / 4 players from the RoomState seats', async () => {
    await seed()
    render(<WaitingRoomScreen />)
    expect(screen.getByText('WAITING ROOM')).toBeTruthy()
    expect(screen.getByText('1 / 4 players joined')).toBeTruthy()
    expect(screen.getByText('YOU · HOST')).toBeTruthy()
    expect(screen.getAllByText('WAITING')).toHaveLength(3)
  })

  it('updates when a new RoomState arrives (bot filled)', async () => {
    await seed()
    render(<WaitingRoomScreen />)
    expect(screen.getAllByText('WAITING')).toHaveLength(3)
    const { act } = await import('@testing-library/react')
    act(() => {
      useTableStore.getState().ingest({ type: 'RoomState', payload: room({ seats: [{ Human: { user_id: 'u0', username: 'Host', connected: true } }, 'Bot', 'Bot', 'Empty'] }) })
    })
    expect(screen.getAllByText('BOT')).toHaveLength(2)
    expect(screen.getAllByText('WAITING')).toHaveLength(1)
  })

  it('labels the SamehTheBot slot with his name', async () => {
    await seed()
    render(<WaitingRoomScreen />)
    const { act } = await import('@testing-library/react')
    act(() => {
      useTableStore.getState().ingest({ type: 'RoomState', payload: room({ seats: [{ Human: { user_id: 'u0', username: 'Host', connected: true } }, 'SamehTheBot', 'Bot', 'Bot'] }) })
    })
    expect(screen.getByText('SamehTheBot')).toBeTruthy()
    expect(screen.getAllByText('BOT')).toHaveLength(2)
  })

  it('shows GAME STARTING when the room status is Starting', async () => {
    await seed({ status: 'Starting', starts_in_ms: 3000 })
    render(<WaitingRoomScreen />)
    expect(screen.getByText('GAME STARTING')).toBeTruthy()
    expect(screen.queryByText('LEAVE ROOM')).toBeNull()
  })

  it('shows the invite code only when RoomState carries one (private room)', async () => {
    await seed({ invite_code: 'K7X-92M', private: true })
    render(<WaitingRoomScreen />)
    expect(screen.getByText('K7X-92M')).toBeTruthy()
  })

  it('hides the invite code for a public room', async () => {
    await seed()
    render(<WaitingRoomScreen />)
    expect(screen.queryByText(/INVITE CODE|SHARE THIS CODE/)).toBeNull()
  })

  it('LEAVE ROOM opens the exit confirmation', async () => {
    await seed()
    render(<WaitingRoomScreen />)
    fireEvent.click(screen.getByText('LEAVE ROOM'))
    expect(useRoomStore.getState().showExitConfirm).toBe(true)
  })

  it('error phase shows the error message and BACK resets', async () => {
    await seed()
    useRoomStore.setState({ phase: 'error', errorMessage: 'Join failed' })
    render(<WaitingRoomScreen />)
    expect(screen.getByTestId('room-error').textContent).toContain('Join failed')
    fireEvent.click(screen.getByText('BACK'))
    expect(useRoomStore.getState().phase).toBe('idle')
  })
})
