import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { useAppResume } from '../hooks/useAppResume'
import { useTableStore } from '../store/tableStore'
import type { GameTransport } from '../transport/GameTransport'
import * as sounds from '../lib/sounds'

function Probe(): null {
  useAppResume()
  return null
}

function fakeTransport(resume: (ms: number) => void): GameTransport {
  return { kind: 'ws', open: () => undefined, send: () => undefined, onMessage: () => () => undefined, onStatus: () => () => undefined, close: () => undefined, resume }
}

function setVisibility(v: 'hidden' | 'visible'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v })
  document.dispatchEvent(new Event('visibilitychange'))
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  useTableStore.setState({ transport: null })
})

describe('useAppResume', () => {
  it('on return passes how long the page was hidden and unblocks sound', () => {
    vi.useFakeTimers()
    const resume = vi.fn()
    const audio = vi.spyOn(sounds, 'resumeAudio').mockImplementation(() => undefined)
    useTableStore.setState({ transport: fakeTransport(resume) })
    render(<Probe />)
    setVisibility('hidden')
    vi.advanceTimersByTime(25_000)
    setVisibility('visible')
    expect(resume).toHaveBeenCalledWith(25_000)
    expect(audio).toHaveBeenCalled()
  })

  it('online resumes at once; a bfcache pageshow counts as long hidden', () => {
    const resume = vi.fn()
    useTableStore.setState({ transport: fakeTransport(resume) })
    render(<Probe />)
    window.dispatchEvent(new Event('online'))
    expect(resume).toHaveBeenLastCalledWith(0)
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(resume).toHaveBeenLastCalledWith(20_000)
  })

  it('a first touch or key unblocks sound; unmount removes the listeners', () => {
    const audio = vi.spyOn(sounds, 'resumeAudio').mockImplementation(() => undefined)
    const { unmount } = render(<Probe />)
    window.dispatchEvent(new Event('pointerdown'))
    window.dispatchEvent(new Event('pointerup'))
    window.dispatchEvent(new Event('click'))
    window.dispatchEvent(new Event('keydown'))
    expect(audio).toHaveBeenCalledTimes(4)
    unmount()
    window.dispatchEvent(new Event('pointerup'))
    window.dispatchEvent(new Event('click'))
    expect(audio).toHaveBeenCalledTimes(4)
  })
})
