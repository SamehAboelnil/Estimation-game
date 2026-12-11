import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { ChatPanel } from '../components/ChatPanel'
import { PhraseBubble } from '../components/PhraseBubble'
import { useTableStore } from '../store/tableStore'
import type { GameTransport } from '../transport/GameTransport'
import type { ClientMsg } from '../types/generated/ClientMsg'

function fakeTransport(sent: ClientMsg[]): GameTransport {
  return {
    kind: 'local',
    open: () => {},
    send: (m) => { sent.push(m) },
    onMessage: () => () => {},
    onStatus: () => () => {},
    close: () => {},
  }
}

describe('ChatPanel phrase picker', () => {
  const sent: ClientMsg[] = []
  beforeEach(() => {
    sent.length = 0
    useTableStore.getState().disconnect()
    useTableStore.getState().connect(fakeTransport(sent))
  })

  it('is collapsed by default and opens on toggle', () => {
    render(<ChatPanel />)
    expect(screen.queryByTestId('phrase-picker')).toBeNull()
    fireEvent.click(screen.getByTitle('Open phrases'))
    expect(screen.getByTestId('phrase-picker')).toBeTruthy()
  })

  it('shows exactly six phrase buttons and no text input', () => {
    render(<ChatPanel />)
    fireEvent.click(screen.getByTitle('Open phrases'))
    expect(screen.getAllByTestId(/^phrase-[A-Z]/)).toHaveLength(6)
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('clicking a phrase sends Phrase{phrase}', () => {
    render(<ChatPanel />)
    fireEvent.click(screen.getByTitle('Open phrases'))
    fireEvent.click(screen.getByText('Good luck'))
    expect(sent).toContainEqual({ type: 'Phrase', payload: { phrase: 'GoodLuck' } })
  })

  it('closes with the close button', () => {
    render(<ChatPanel />)
    fireEvent.click(screen.getByTitle('Open phrases'))
    fireEvent.click(screen.getByLabelText('Close phrases'))
    expect(screen.queryByTestId('phrase-picker')).toBeNull()
  })
})

describe('PhraseBubble', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('shows the phrase text for 3 s, then hides', () => {
    useTableStore.getState().disconnect()
    render(<PhraseBubble seat={2} />)
    expect(screen.queryByTestId('phrase-bubble-2')).toBeNull()
    act(() => { useTableStore.getState().ingest({ type: 'Phrase', payload: { seat: 2, phrase: 'Thanks' } }) })
    expect(screen.getByTestId('phrase-bubble-2').textContent).toBe('Thanks')
    act(() => { vi.advanceTimersByTime(3100) })
    expect(screen.queryByTestId('phrase-bubble-2')).toBeNull()
  })

  it('ignores phrases from other seats', () => {
    useTableStore.getState().disconnect()
    render(<PhraseBubble seat={1} />)
    act(() => { useTableStore.getState().ingest({ type: 'Phrase', payload: { seat: 3, phrase: 'Oops' } }) })
    expect(screen.queryByTestId('phrase-bubble-1')).toBeNull()
  })
})

describe('ChatPanel placement (#10)', () => {
  it('is not anchored to the top-left corner (the score widget lives there), button or picker', () => {
    render(<ChatPanel />)
    const btn = screen.getByTitle('Open phrases')
    expect(btn.className).not.toMatch(/\btop-3\b/)
    expect(btn.className).toContain('left-3')
    fireEvent.click(btn)
    expect(screen.getByTestId('phrase-picker').className).not.toMatch(/\btop-3\b/)
  })

  it('opens centred under the across seat, clear of the Leave button and every seat (#15; geometry is checked in e2e/layout.spec.ts)', () => {
    render(<ChatPanel />)
    fireEvent.click(screen.getByTitle('Open phrases'))
    const cls = screen.getByTestId('phrase-picker').className
    expect(cls).toContain('sm:left-1/2')
    expect(cls).toContain('sm:top-[43%]')
    expect(cls).not.toMatch(/(^|\s)top-3(\s|$)/)
  })
})
