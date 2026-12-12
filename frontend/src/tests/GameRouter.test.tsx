import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { GameRouter } from '../components/GameRouter'
import { useAuthStore } from '../store/authStore'
import { useRoomStore } from '../store/roomStore'
import { useTableStore } from '../store/tableStore'
import { makeRoom, makeView, seedTable } from './fixtures/views'
import type { Action } from '../types/generated/Action'
import type { Phase } from '../types/generated/Phase'
import type { PlayerView } from '../types/generated/PlayerView'

vi.mock('../components/friends/RoomInviteButton', async () => { const { InviteButton } = await import('../components/InviteButton'); return { RoomInviteButton: (p: { message: string; url: string }) => <InviteButton message={p.message} url={p.url} /> } })
vi.mock('../components/friends/AddFriendButton', () => ({ AddFriendButton: () => null }))
vi.mock('../components/PlayingTable', () => ({ PlayingTable: () => <div data-testid="playing-table" /> }))
vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => null }))

const run = (room = makeRoom('InProgress')) => room
const ph = (type: 'Dash' | 'Auction' | 'Estimation' | 'Playing'): Phase => ({ type, payload: { turn: 0 } })
const est = (num: number, super_trump: 'Hearts' | null = null): Action => ({ type: 'Estimate', payload: { num, super_trump } })
const btn = (id: string) => screen.getByTestId(id) as HTMLButtonElement

beforeEach(() => {
  useRoomStore.setState({ phase: 'joined', inviteCode: null })
  useTableStore.getState().disconnect()
})

describe('GameRouter ended game (D50)', () => {
  it('NOT_IN_ROOM before any snapshot shows the ended notice; Home forgets the room', async () => {
    await seedTable(null, null)
    useTableStore.setState({ error: { code: 'NOT_IN_ROOM', message: 'no such room' } })
    useRoomStore.setState({ roomId: 'r9' })
    render(<MemoryRouter><GameRouter /></MemoryRouter>)
    expect(screen.getByTestId('game-ended').textContent).toContain('This game has ended')
    expect(screen.queryByTestId('connecting')).toBeNull()
    fireEvent.click(screen.getByTestId('ended-home'))
    expect(useRoomStore.getState().roomId).toBeNull()
  })

  const gone = { code: 'NOT_IN_ROOM', message: 'no such room' }

  it('NOT_IN_ROOM in a started game without final scores shows the ended notice', async () => {
    await seedTable(makeView({ type: 'Playing', payload: { turn: 0 } }), makeRoom('InProgress'))
    useTableStore.setState({ error: gone })
    render(<MemoryRouter><GameRouter /></MemoryRouter>)
    expect(screen.getByTestId('game-ended')).toBeTruthy()
  })

  it('NOT_IN_ROOM after Finished without a final result shows the ended notice', async () => {
    await seedTable(makeView({ type: 'GameOver' }), makeRoom('Finished'))
    useTableStore.setState({ error: gone })
    render(<MemoryRouter><GameRouter /></MemoryRouter>)
    expect(screen.getByTestId('game-ended')).toBeTruthy()
  })

  it('NOT_IN_ROOM with final scores keeps the scoreboard, no notice and no error toast', async () => {
    await seedTable(makeView({ type: 'GameOver' }, [], { final_result: { scores: [1, 9, 2, 3], winners: [1] } }), makeRoom('Finished'))
    useTableStore.setState({ error: gone })
    render(<MemoryRouter><GameRouter /></MemoryRouter>)
    expect(screen.getByTestId('game-end-scoreboard')).toBeTruthy()
    expect(screen.queryByTestId('game-ended')).toBeNull()
    expect(screen.queryByTestId('server-error')).toBeNull()
  })

  it('NOT_IN_ROOM in a lobby is left to App (reset and Home), not shown as ended', async () => {
    await seedTable(null, makeRoom('Waiting'))
    useTableStore.setState({ error: gone })
    render(<MemoryRouter><GameRouter /></MemoryRouter>)
    expect(screen.queryByTestId('game-ended')).toBeNull()
  })
})

describe('GameRouter replaced socket (another tab)', () => {
  it('shows the notice and Use this tab reopens the transport', async () => {
    await seedTable(makeView({ type: 'Playing', payload: { turn: 0 } }), run())
    const open = vi.fn()
    useTableStore.setState({ status: 'replaced', transport: { kind: 'ws', open, send: vi.fn(), onMessage: () => () => {}, onStatus: () => () => {}, close: vi.fn() } })
    render(<MemoryRouter><GameRouter /></MemoryRouter>)
    expect(screen.getByTestId('replaced').textContent).toContain('open in another tab')
    fireEvent.click(screen.getByTestId('use-this-tab'))
    expect(open).toHaveBeenCalledTimes(1)
  })
})

describe('GameRouter (switch on uiPhaseOf)', () => {
  it('connecting before any RoomState without a room shows the plain connecting screen; Home forgets the room', async () => {
    useRoomStore.setState({ phase: 'idle' })
    await seedTable(null, null)
    render(<MemoryRouter><GameRouter /></MemoryRouter>)
    expect(screen.getByTestId('connecting')).toBeTruthy()
    useRoomStore.setState({ roomId: 'r9' })
    fireEvent.click(screen.getByTestId('connecting-home'))
    expect(useRoomStore.getState().roomId).toBeNull()
  })

  it('joined but no snapshot yet: I am seated at once (my name), the other seats are open', async () => {
    useAuthStore.setState({ user: { id: 'me', username: 'Ann' } as never })
    useRoomStore.setState({ phase: 'joined', roomId: 'r9', mySlot: 2 })
    await seedTable(null, null)
    render(<MemoryRouter><GameRouter /></MemoryRouter>)
    expect(screen.getByTestId('waiting-table')).toBeTruthy()
    expect(screen.getByTestId('connecting-note').textContent).toBe('Connecting…')
    expect(within(screen.getByTestId('seat-2')).getByText('Ann')).toBeTruthy()
    for (const s of [0, 1, 3]) expect(within(screen.getByTestId(`seat-${s}`)).getByText('WAITING')).toBeTruthy()
  })

  it('a resumed room without a snapshot is the plain connecting screen, not a fake waiting room', async () => {
    useRoomStore.setState({ phase: 'joined', roomId: 'r9', mySlot: null })
    await seedTable(null, null)
    render(<MemoryRouter><GameRouter /></MemoryRouter>)
    expect(screen.getByTestId('connecting')).toBeTruthy()
    expect(screen.queryByTestId('waiting-table')).toBeNull()
  })

  it('Waiting -> the one WaitingTable (no separate invite table)', async () => {
    await seedTable(null, makeRoom('Waiting'))
    render(<GameRouter />)
    expect(screen.getByTestId('waiting-table')).toBeTruthy()
    expect(screen.queryByTestId('invite-table')).toBeNull()
  })

  it('Starting -> WaitingTable with the countdown overlay', async () => {
    await seedTable(null, { ...makeRoom('Starting'), starts_in_ms: 3000 })
    render(<GameRouter />)
    expect(screen.getByTestId('waiting-table')).toBeTruthy()
    expect(screen.getByText('3')).toBeTruthy()
  })

  it('preview window shows the dealing screen and no controls; after it, the Dash panel', async () => {
    const view = makeView(ph('Dash'), [{ type: 'DashDecision', payload: { dash: false } }])
    await seedTable(view, run(), { previewUntil: performance.now() + 60_000 })
    const { unmount } = render(<GameRouter />)
    expect(screen.getByTestId('dealing-screen')).toBeTruthy()
    expect(screen.queryByTestId('dash-yes')).toBeNull()
    expect(screen.getByTestId('my-hand').children).toHaveLength(2)
    unmount()
    await seedTable(view, run(), { previewUntil: performance.now() - 1 })
    render(<GameRouter />)
    expect(screen.getByTestId('dash-call-table')).toBeTruthy()
  })

  it('auction -> BiddingTable', async () => {
    await seedTable(makeView(ph('Auction'), [{ type: 'Pass' }]), run())
    render(<GameRouter />)
    expect(screen.getByTestId('bidding-table')).toBeTruthy()
    expect(screen.getByTestId('bid-pass')).toBeTruthy()
  })

  it('confirm -> WinnerConfirmModal; Confirm and Raise send exactly the legal actions', async () => {
    const confirm: Action = { type: 'Confirm' }
    const raise6: Action = { type: 'Raise', payload: { num: 6 } }
    const view = makeView({ type: 'Confirm', payload: { leader: 0 } }, [confirm, raise6, { type: 'Raise', payload: { num: 7 } }], {
      high_call: { num: 5, trump: 'Spades' }, high_seat: 0,
    })
    const t = await seedTable(view, run())
    render(<GameRouter />)
    expect(screen.getByTestId('winner-confirm-modal')).toBeTruthy()
    expect(screen.getByText('You won! Confirm or raise?')).toBeTruthy()
    expect(btn('raise-bid').disabled).toBe(true) // still on the current number
    expect(btn('confirm-num-4').disabled).toBe(true) // lower numbers are not legal
    expect(btn('confirm-num-8').disabled).toBe(true)
    fireEvent.click(btn('confirm-num-6'))
    expect(btn('raise-bid').disabled).toBe(false)
    fireEvent.click(btn('raise-bid'))
    fireEvent.click(btn('confirm-bid'))
    expect(t.sent).toEqual([
      { type: 'Act', payload: { action: raise6 } },
      { type: 'Act', payload: { action: confirm } },
    ])
  })

  it('confirm modal is absent when another seat is the leader', async () => {
    const view = makeView({ type: 'Confirm', payload: { leader: 2 } }, [], { high_call: { num: 5, trump: 'Spades' }, high_seat: 2 })
    await seedTable(view, run())
    render(<GameRouter />)
    expect(screen.queryByTestId('winner-confirm-modal')).toBeNull()
    expect(screen.getByTestId('bidding-table')).toBeTruthy()
  })

  it('the hand stays on screen, outside the phase panel, during dash, auction, confirm and estimation', async () => {
    const confirmView = makeView({ type: 'Confirm', payload: { leader: 0 } }, [{ type: 'Confirm' }], { high_call: { num: 5, trump: 'Spades' }, high_seat: 0 })
    const cases: Array<[string, PlayerView, string]> = [
      ['dash', makeView(ph('Dash'), [{ type: 'DashDecision', payload: { dash: false } }]), 'dash-no'],
      ['auction', makeView(ph('Auction'), [{ type: 'Pass' }]), 'bid-pass'],
      ['confirm', confirmView, 'confirm-bid'],
      ['estimation', makeView(ph('Estimation'), [est(3)], { caller: 1, trump: 'Spades', high_call: { num: 5, trump: 'Spades' } }), 'est-num-3'],
    ]
    for (const [name, view, control] of cases) {
      await seedTable(view, run())
      const { unmount } = render(<GameRouter />)
      const panel = screen.getByTestId('table-panel')
      expect(within(panel).getByTestId(control), name).toBeTruthy()
      const hand = screen.getByTestId('my-hand')
      expect(hand.children.length, name).toBeGreaterThan(0)
      expect(panel.contains(hand), name).toBe(false)
      expect(hand.contains(panel), name).toBe(false)
      unmount()
    }
  })
  it('estimation modal: options from legal_actions only; Super Call only when legal; With label on the caller number', async () => {
    const view = makeView(ph('Estimation'), [est(3), est(5), est(4, 'Hearts')], {
      caller: 1, trump: 'Spades', high_call: { num: 5, trump: 'Spades' },
    })
    const t = await seedTable(view, run())
    render(<GameRouter />)
    expect(btn('est-num-4').disabled).toBe(true) // not legal (e.g. total 13)
    expect(btn('est-num-3').disabled).toBe(false)
    expect(screen.getAllByTestId('with-label')).toHaveLength(1)
    expect(btn('est-confirm').disabled).toBe(true)
    fireEvent.click(btn('est-num-3'))
    fireEvent.click(btn('est-confirm'))
    fireEvent.click(screen.getByTestId('super-4-Hearts'))
    fireEvent.click(btn('est-confirm'))
    expect(t.sent).toEqual([
      { type: 'Act', payload: { action: est(3) } },
      { type: 'Act', payload: { action: est(4, 'Hearts') } },
    ])
  })

  it('estimation without Super Call options shows no super buttons', async () => {
    await seedTable(makeView(ph('Estimation'), [est(3)]), run())
    render(<GameRouter />)
    expect(screen.queryByTestId('super-4-Hearts')).toBeNull()
  })

  it('playing -> PlayingTable (rewired in T5)', async () => {
    const view: PlayerView = makeView(ph('Playing'), [])
    await seedTable(view, run())
    render(<GameRouter />)
    expect(screen.getByTestId('playing-table')).toBeTruthy()
  })

  it('server Error message is shown as a toast', async () => {
    await seedTable(makeView(ph('Auction'), []), run())
    render(<GameRouter />)
    const { act } = await import('@testing-library/react')
    act(() => { useTableStore.getState().ingest({ type: 'Error', payload: { code: 'NotYourTurn', message: 'nope' } }) })
    expect(screen.getByTestId('server-error').textContent).toContain("It's not your turn yet.")
  })
})
