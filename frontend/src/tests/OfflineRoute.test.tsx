import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const created: { username: string }[] = []
const opened = vi.fn()
const closed = vi.fn()

vi.mock('../transport/LocalTransport', () => ({
  LocalTransport: class {
    readonly kind = 'local' as const
    constructor(o: { username: string }) { created.push(o) }
    open() { opened() }
    send() {}
    onMessage() { return () => {} }
    onStatus() { return () => {} }
    close() { closed() }
  },
}))
vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => null }))

import App from '../App'
import { useTableStore } from '../store/tableStore'

describe('/offline route', () => {
  beforeEach(() => {
    created.length = 0
    opened.mockClear()
    closed.mockClear()
    window.history.pushState({}, '', '/offline')
  })

  it('is not protected: starts a LocalTransport without an account', () => {
    render(<App />)
    expect(created).toHaveLength(1)
    expect(opened).toHaveBeenCalledTimes(1)
    expect(useTableStore.getState().transport?.kind).toBe('local')
    expect(screen.getByTestId('offline-leave')).toBeTruthy()
  })

  it('Leave closes the transport', () => {
    render(<App />)
    fireEvent.click(screen.getByTestId('offline-leave'))
    expect(closed).toHaveBeenCalled()
    expect(useTableStore.getState().transport).toBeNull()
  })
})
