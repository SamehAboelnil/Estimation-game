import { useEffect, useState, type RefObject } from 'react'

/** Width and height of an element in px. */
export interface ElementSize {
  width: number
  height: number
}

/**
 * Current size of the referenced element, kept up to date with a ResizeObserver.
 * Falls back to the window size where ResizeObserver is missing (jsdom) or the element has no size yet.
 */
export function useElementSize(ref: RefObject<HTMLElement>): ElementSize {
  const read = (el: HTMLElement | null): ElementSize => ({
    width: el?.clientWidth || window.innerWidth,
    height: el?.clientHeight || window.innerHeight,
  })
  const [size, setSize] = useState<ElementSize>(() => read(ref.current))

  useEffect(() => {
    const el = ref.current
    const next = (): void => {
      const s = read(el)
      setSize((p) => (p.width === s.width && p.height === s.height ? p : s))
    }
    next()
    if (el === null || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(next)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])

  return size
}
