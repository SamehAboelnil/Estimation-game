import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { TableShell } from '../components/TableShell'
import { EmoteBar } from '../components/game/EmoteBar'
import { GameEndScoreboard } from '../components/game/GameEndScoreboard'
import { useTableStore } from '../store/tableStore'
import { CONNECTION_BANNER_MS } from '../hooks/useSeatConnection'
import { makeRoom, makeView, seedTable, tiedFinal } from './fixtures/views'
import type { RoomStateMsg } from '../types/generated/RoomStateMsg'

const flag = vi.hoisted(() => ({ on: false }))
vi.mock('../config/features', () => ({ get UNWIRED_UI() { return flag.on } }))
vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => null }))

const playing = { type: 'Playing', payload: { turn: 0 } } as const

function roomWith(connected: boolean): RoomStateMsg {
  const room = makeRoom('InProgress')
  room.seats[2] = { Human: { user_id: 'u2', username: 'Bea', connected, avatar: { face: 1, color: 1 } } }
  return room
}

beforeEach(() => {
  flag.on = false
  useTableStore.getState().disconnect()
})
afterEach(() => { vi.useRealTimers() })

describe('unwired UI is absent when the flag is off', () => {
  it('renders no emote bar, no connection banner, no rematch and no rewards', async () => {
    await seedTable(makeView(playing), roomWith(true))
    render(<TableShell testId="t" />)
    await act(async () => { useTableStore.setState({ room: roomWith(false) }) })
    expect(screen.queryByTestId('emote-bar')).toBeNull()
    expect(screen.queryByTestId('emote-slot')).toBeNull()
    expect(screen.queryByTestId('seat-connection-banner')).toBeNull()
    render(<GameEndScoreboard result={tiedFinal} names={['A', 'B', 'C', 'D']} mySeat={0} onHome={() => undefined} onRematch={() => undefined} rewards={{ coins: 50, xp: 20 }} />)
    expect(screen.queryByTestId('game-end-rematch')).toBeNull()
    expect(screen.queryByTestId('rewards-tally')).toBeNull()
  })

  it('the emote bar renders nothing on its own', () => {
    const { container } = render(<EmoteBar />)
    expect(container.firstChild).toBeNull()
  })
})

describe('unwired UI with the flag on', () => {
  beforeEach(() => { flag.on = true })

  it('shows the emote bar at the table and a tap shows the emote and reports it', async () => {
    const onEmote = vi.fn()
    render(<EmoteBar onEmote={onEmote} />)
    fireEvent.click(screen.getByTestId('emote-fire'))
    expect(onEmote).toHaveBeenCalledWith('fire')
    expect(screen.getByTestId('emote-shown').textContent).toBe('\u{1F525}')
    await seedTable(makeView(playing), roomWith(true))
    render(<TableShell testId="t" />)
    expect(screen.getAllByTestId('emote-bar').length).toBeGreaterThan(0)
  })

  it('says when another person loses and regains connection, then goes away on its own', async () => {
    await seedTable(makeView(playing), roomWith(true))
    render(<TableShell testId="t" />)
    expect(screen.queryByTestId('seat-connection-banner')).toBeNull()
    vi.useFakeTimers()
    await act(async () => { useTableStore.setState({ room: roomWith(false) }) })
    expect(screen.getByTestId('seat-connection-banner').textContent).toBe('Bea lost connection')
    await act(async () => { useTableStore.setState({ room: roomWith(true) }) })
    expect(screen.getByTestId('seat-connection-banner').textContent).toBe('Bea is back')
    await act(async () => { vi.advanceTimersByTime(CONNECTION_BANNER_MS + 10) })
    expect(screen.queryByTestId('seat-connection-banner')).toBeNull()
  })

  it('never announces the viewer\'s own connection or a bot', async () => {
    await seedTable(makeView(playing), roomWith(true))
    render(<TableShell testId="t" />)
    const mine = roomWith(true)
    mine.seats[0] = { Human: { user_id: 'u0', username: 'Ann', connected: false, avatar: { face: 0, color: 0 } } }
    await act(async () => { useTableStore.setState({ room: mine }) })
    expect(screen.queryByTestId('seat-connection-banner')).toBeNull()
  })

  it('offers Rematch and the rewards tally at the game end only when the owner supplies them', () => {
    const onRematch = vi.fn()
    const base = { result: tiedFinal, names: ['A', 'B', 'C', 'D'], mySeat: 0, onHome: () => undefined }
    const bare = render(<GameEndScoreboard {...base} />)
    expect(screen.queryByTestId('game-end-rematch')).toBeNull()
    expect(screen.queryByTestId('rewards-tally')).toBeNull()
    bare.unmount()
    render(<GameEndScoreboard {...base} onRematch={onRematch} rewards={{ coins: 50, xp: 20 }} />)
    fireEvent.click(screen.getByTestId('game-end-rematch'))
    expect(onRematch).toHaveBeenCalledOnce()
    expect(screen.getByTestId('rewards-coins').textContent).toBe('+50 coins')
    expect(screen.getByTestId('rewards-xp').textContent).toBe('+20 XP')
  })
})