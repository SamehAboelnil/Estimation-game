import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useCountdown } from '../hooks/useCountdown'

describe('useCountdown', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('counts down from 10 to 0 over 10 seconds', () => {
    const onExpire = vi.fn()
    const { result } = renderHook(() =>
      useCountdown({ durationSeconds: 10, active: true, onExpire })
    )
    expect(result.current.secondsLeft).toBe(10)
    act(() => { vi.advanceTimersByTime(5000) })
    expect(result.current.secondsLeft).toBe(5)
    act(() => { vi.advanceTimersByTime(5000) })
    expect(result.current.secondsLeft).toBe(0)
  })

  it('calls onExpire exactly once at 0', () => {
    const onExpire = vi.fn()
    const { result } = renderHook(() =>
      useCountdown({ durationSeconds: 3, active: true, onExpire })
    )
    act(() => { vi.advanceTimersByTime(3000) })
    expect(result.current.secondsLeft).toBe(0)
    // Flush the setTimeout(0) used to fire onExpire
    act(() => { vi.runAllTimers() })
    expect(onExpire).toHaveBeenCalledTimes(1)
  })

  it('does not call onExpire when active is false', () => {
    const onExpire = vi.fn()
    const { result } = renderHook(() =>
      useCountdown({ durationSeconds: 3, active: false, onExpire })
    )
    act(() => { vi.advanceTimersByTime(5000) })
    expect(onExpire).not.toHaveBeenCalled()
    expect(result.current.secondsLeft).toBeNull()
  })

  it('resets to full duration when active flips false → true', () => {
    const onExpire = vi.fn()
    let active = true
    const { result, rerender } = renderHook(
      ({ active }) => useCountdown({ durationSeconds: 10, active, onExpire }),
      { initialProps: { active } }
    )
    act(() => { vi.advanceTimersByTime(4000) })
    expect(result.current.secondsLeft).toBe(6)

    // Flip to false then back to true
    active = false
    rerender({ active })
    active = true
    rerender({ active })

    expect(result.current.secondsLeft).toBe(10)
  })

  it('returns null secondsLeft when durationSeconds is null', () => {
    const onExpire = vi.fn()
    const { result } = renderHook(() =>
      useCountdown({ durationSeconds: null, active: true, onExpire })
    )
    expect(result.current.secondsLeft).toBeNull()
    expect(result.current.progress).toBe(1)
    expect(result.current.isWarning).toBe(false)
  })

  it('isWarning is true at 3, 2, 1 — false at 4 and above', () => {
    const onExpire = vi.fn()
    const { result } = renderHook(() =>
      useCountdown({ durationSeconds: 10, active: true, onExpire })
    )
    act(() => { vi.advanceTimersByTime(6000) })
    expect(result.current.secondsLeft).toBe(4)
    expect(result.current.isWarning).toBe(false)

    act(() => { vi.advanceTimersByTime(1000) })
    expect(result.current.secondsLeft).toBe(3)
    expect(result.current.isWarning).toBe(true)

    act(() => { vi.advanceTimersByTime(1000) })
    expect(result.current.secondsLeft).toBe(2)
    expect(result.current.isWarning).toBe(true)

    act(() => { vi.advanceTimersByTime(1000) })
    expect(result.current.secondsLeft).toBe(1)
    expect(result.current.isWarning).toBe(true)
  })
})
