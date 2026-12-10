import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { BiddingTable } from '../components/BiddingTable'
import { makeRoom, makeView, seedTable } from './fixtures/views'
import type { Action } from '../types/generated/Action'

const call = (num: number, trump: 'Spades' | 'Hearts' | 'Clubs' | 'NoTrump'): Action => ({ type: 'Call', payload: { call: { num, trump } } })
const pass: Action = { type: 'Pass' }
const auction = { type: 'Auction', payload: { turn: 0 } } as const
const legal = [call(4, 'Spades'), call(4, 'Hearts'), call(5, 'NoTrump'), call(5, 'Spades'), pass]

const btn = (id: string) => screen.getByTestId(id) as HTMLButtonElement

describe('BiddingTable', () => {
  it('number and suit buttons are enabled only from callGrid', async () => {
    await seedTable(makeView(auction, legal), makeRoom('InProgress'))
    render(<BiddingTable />)
    expect(btn('bid-num-3').disabled).toBe(true)
    expect(btn('bid-num-4').disabled).toBe(false)
    expect(btn('bid-num-6').disabled).toBe(true)
    fireEvent.click(btn('bid-num-4'))
    expect(btn('bid-suit-Spades').disabled).toBe(false)
    expect(btn('bid-suit-Clubs').disabled).toBe(true)
    expect(btn('bid-suit-NoTrump').disabled).toBe(true)
  })

  it('the panel says what it is: heading, trump help, Pass and Bid buttons', async () => {
    await seedTable(makeView(auction, legal), makeRoom('InProgress'))
    render(<BiddingTable />)
    expect(screen.getByTestId('bid-heading').textContent).toBe('How many tricks will you win?')
    expect(screen.getByTestId('bid-suit-help').textContent).toBe('Pick trump, or the sun for none')
    expect(btn('bid-pass').textContent).toBe('Pass')
    expect(btn('bid-call').textContent).toBe('Bid')
    // The seat shows the seconds; the panel does not repeat them.
    expect(screen.queryByTestId('bid-timer')).toBeNull()
  })

  it('CALL sends exactly the Call action from legal_actions; disabled until a legal pair is chosen', async () => {
    const t = await seedTable(makeView(auction, legal), makeRoom('InProgress'))
    render(<BiddingTable />)
    expect(btn('bid-call').disabled).toBe(true)
    fireEvent.click(btn('bid-num-5'))
    expect(btn('bid-call').disabled).toBe(true)
    fireEvent.click(btn('bid-suit-NoTrump'))
    expect(btn('bid-call').disabled).toBe(false)
    fireEvent.click(btn('bid-call'))
    expect(t.sent).toEqual([{ type: 'Act', payload: { action: call(5, 'NoTrump') } }])
  })

  it('PASS sends the legal Pass action and there is no WITH button (D33)', async () => {
    const t = await seedTable(makeView(auction, legal), makeRoom('InProgress'))
    render(<BiddingTable />)
    expect(screen.queryByText(/with/i)).toBeNull()
    fireEvent.click(btn('bid-pass'))
    expect(t.sent).toEqual([{ type: 'Act', payload: { action: pass } }])
  })

  it('shows WAITING and no controls when it is another seat\'s turn', async () => {
    await seedTable(makeView({ type: 'Auction', payload: { turn: 1 } }, []), makeRoom('InProgress'))
    render(<BiddingTable />)
    expect(screen.getByText('WAITING...')).toBeTruthy()
    expect(screen.queryByTestId('bid-call')).toBeNull()
  })

  it('seat badges come from the view: passed seat shows PASS, called seat shows its bid', async () => {
    const view = makeView(auction, legal)
    view.seats[1] = { ...view.seats[1], passed: true }
    view.seats[2] = { ...view.seats[2], last_call: { num: 5, trump: 'Hearts' } }
    await seedTable(view, makeRoom('InProgress'))
    render(<BiddingTable />)
    expect(within(screen.getByTestId('seat-1')).getByText('PASS')).toBeTruthy()
    expect(within(screen.getByTestId('seat-2')).getByText('5')).toBeTruthy()
  })

  it('an enabled PASS looks different from a disabled PASS and from the disabled CALL (#7)', async () => {
    await seedTable(makeView(auction, legal), makeRoom('InProgress'))
    const { unmount } = render(<BiddingTable />)
    const enabled = btn('bid-pass')
    const enabledStyle = { color: enabled.style.color, background: enabled.style.background }
    const disabledCall = { color: btn('bid-call').style.color, background: btn('bid-call').style.background }
    expect(enabled.disabled).toBe(false)
    expect(enabledStyle).not.toEqual(disabledCall)
    unmount()
    await seedTable(makeView(auction, legal.filter((a) => a.type !== 'Pass')), makeRoom('InProgress'))
    render(<BiddingTable />)
    const off = btn('bid-pass')
    expect(off.disabled).toBe(true)
    expect({ color: off.style.color, background: off.style.background }).not.toEqual(enabledStyle)
  })
})
