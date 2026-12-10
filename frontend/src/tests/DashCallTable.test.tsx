import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { DashCallTable } from '../components/DashCallTable'
import { makeRoom, makeView, seedTable } from './fixtures/views'
import type { Action } from '../types/generated/Action'

const yes: Action = { type: 'DashDecision', payload: { dash: true } }
const no: Action = { type: 'DashDecision', payload: { dash: false } }
const phase = { type: 'Dash', payload: { turn: 0 } } as const

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('DashCallTable', () => {
  it('Yes and No send exactly the legal DashDecision actions', async () => {
    const t = await seedTable(makeView(phase, [yes, no]), makeRoom('InProgress'))
    render(<DashCallTable />)
    fireEvent.click(screen.getByTestId('dash-yes'))
    fireEvent.click(screen.getByTestId('dash-no'))
    expect(t.sent).toEqual([
      { type: 'Act', payload: { action: yes } },
      { type: 'Act', payload: { action: no } },
    ])
  })

  it('says in one line what a Dash is', async () => {
    await seedTable(makeView(phase, [yes, no]), makeRoom('InProgress'))
    render(<DashCallTable />)
    expect(screen.getByTestId('dash-explain').textContent).toBe('Win no tricks this round.')
  })

  it('Yes is disabled when only continue is legal', async () => {
    await seedTable(makeView(phase, [no]), makeRoom('InProgress'))
    render(<DashCallTable />)
    expect((screen.getByTestId('dash-yes') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByTestId('dash-no') as HTMLButtonElement).disabled).toBe(false)
  })

  it('shows no controls when it is not my turn', async () => {
    await seedTable(makeView({ type: 'Dash', payload: { turn: 1 } }, []), makeRoom('InProgress'))
    render(<DashCallTable />)
    expect(screen.queryByTestId('dash-yes')).toBeNull()
    expect(screen.getByTestId('dash-waiting')).toBeTruthy()
  })

  it('timer shows only when the server sent a deadline', async () => {
    await seedTable(makeView(phase, [yes, no]), makeRoom('InProgress'))
    const { unmount } = render(<DashCallTable />)
    expect(screen.queryByTestId('dash-timer')).toBeNull()
    unmount()
    await seedTable(makeView(phase, [yes, no]), makeRoom('InProgress'), { deadlineAt: performance.now() + 8000 })
    render(<DashCallTable />)
    expect(screen.getByTestId('dash-timer').textContent).toBe('8s')
  })

  it('renders the viewer hand face-up from view.hand', async () => {
    await seedTable(makeView(phase, [yes, no]), makeRoom('InProgress'))
    render(<DashCallTable />)
    expect(screen.getByTestId('my-hand').children).toHaveLength(2)
  })
})
