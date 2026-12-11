import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { GameTable } from '../components/game/GameTable'
import { useTableStore } from '../store/tableStore'
import { makeRoom, makeView, seedTable } from './fixtures/views'
import type { RoomStateMsg } from '../types/generated/RoomStateMsg'

// GameTable is a provided component kept as-is (AD41); it now reads tableStore.

function renderTable() {
  return render(
    <MemoryRouter>
      <GameTable />
    </MemoryRouter>
  )
}

beforeEach(() => {
  useTableStore.getState().disconnect()
})

describe('GameTable', () => {
  it('renders the table with the round label and LAST TRICK', async () => {
    await seedTable(null, makeRoom('Waiting'))
    renderTable()
    expect(screen.getByText(/Round/)).toBeTruthy()
    expect(screen.getByText('LAST TRICK')).toBeTruthy()
  })

  it('shows WAITING... outside the bid and dash phases', async () => {
    await seedTable(null, makeRoom('Waiting'))
    renderTable()
    expect(screen.getByText(/WAITING\.\.\./i)).toBeTruthy()
    expect(screen.getByText(/For Other Players/i)).toBeTruthy()
  })

  it('auction phase shows PASS and CALL; PASS sends the legal Pass action', async () => {
    const t = await seedTable(makeView({ type: 'Auction', payload: { turn: 0 } }, [{ type: 'Pass' }]), makeRoom('InProgress'))
    renderTable()
    const pass = screen.getAllByRole('button').find((b) => b.textContent?.trim() === 'PASS')
    expect(screen.getAllByRole('button').find((b) => b.textContent?.trim() === 'CALL')).toBeDefined()
    fireEvent.click(pass as HTMLElement)
    expect(t.sent).toEqual([{ type: 'Act', payload: { action: { type: 'Pass' } } }])
  })

  it('dash phase shows the Dash Call? prompt', async () => {
    await seedTable(makeView({ type: 'Dash', payload: { turn: 0 } }, []), makeRoom('InProgress'))
    renderTable()
    expect(screen.getByText(/Dash Call\?/i)).toBeTruthy()
  })

  it('players come from the room snapshot', async () => {
    const room: RoomStateMsg = {
      ...makeRoom('Waiting'),
      seats: [{ Human: { user_id: 'u1', username: 'TestPlayer1', connected: true, avatar: { face: 0, color: 0 } } }, { Human: { user_id: 'u2', username: 'TestPlayer2', connected: true, avatar: { face: 0, color: 0 } } }, 'Bot', 'Empty'],
    }
    await seedTable(null, room)
    renderTable()
    expect(screen.getByText('TestPlayer1')).toBeTruthy()
    expect(screen.getByText('TestPlayer2')).toBeTruthy()
    expect(screen.getByText('Bot 3')).toBeTruthy()
    expect(screen.getByText('...')).toBeTruthy()
  })
})
