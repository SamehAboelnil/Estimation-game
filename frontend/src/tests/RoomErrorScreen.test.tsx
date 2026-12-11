import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import RoomErrorScreen from '../components/rooms/RoomErrorScreen'
import { useRoomStore } from '../store/roomStore'

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})

function renderScreen() {
  return render(<MemoryRouter><RoomErrorScreen /></MemoryRouter>)
}

describe('RoomErrorScreen', () => {
  beforeEach(() => { mockNavigate.mockReset(); useRoomStore.getState().reset() })

  it('a failed Quick Join (BETA_ONLY) says so plainly: no seats, no waiting room, the ways forward', () => {
    useRoomStore.setState({ phase: 'error', errorCode: 'BETA_ONLY', errorMessage: 'forbidden: BETA_ONLY', errorFromQuickJoin: true })
    renderScreen()
    expect(screen.getByTestId('room-error-text').textContent).toContain('Quick Join is not open to your account yet')
    expect(document.body.textContent).not.toContain('BETA_ONLY')
    expect(document.body.textContent).not.toMatch(/waiting|players joined|EMPTY/i)
    expect(screen.queryByTestId('room-error-retry')).toBeNull()
    expect(screen.getByTestId('room-error-bots')).toBeTruthy()
    expect(screen.getByTestId('room-error-new')).toBeTruthy()
  })

  it('Play with bots goes to the offline game and forgets the failed join; Home resets', () => {
    useRoomStore.setState({ phase: 'error', errorCode: 'BETA_ONLY', errorFromQuickJoin: true })
    renderScreen()
    fireEvent.click(screen.getByTestId('room-error-bots'))
    expect(mockNavigate).toHaveBeenCalledWith('/offline')
    expect(useRoomStore.getState().phase).toBe('idle')
    useRoomStore.setState({ phase: 'error', errorCode: 'ROOM_FULL' })
    fireEvent.click(screen.getByTestId('room-error-home'))
    expect(useRoomStore.getState().phase).toBe('idle')
  })

  it('a network failure of Quick Join offers Try again; New game opens the create screen', () => {
    const quickJoin = vi.fn()
    useRoomStore.setState({ phase: 'error', errorCode: 'NETWORK', errorFromQuickJoin: true, quickJoin })
    renderScreen()
    fireEvent.click(screen.getByTestId('room-error-retry'))
    expect(quickJoin).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByTestId('room-error-new'))
    expect(useRoomStore.getState().phase).toBe('create_game')
  })

  it('an unknown code uses the fallback sentence, never the raw message', () => {
    useRoomStore.setState({ phase: 'error', errorCode: 'WEIRD', errorMessage: 'raw server words' })
    renderScreen()
    expect(document.body.textContent).not.toContain('raw server words')
    expect(screen.getByTestId('room-error-text').textContent).toContain('Something went wrong')
  })
})
