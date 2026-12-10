import { useEffect, useState, type RefObject } from 'react'

/**
 * Current width of the referenced element, kept up to date with a ResizeObserver.
 * Falls back to `clientWidth || window.innerWidth` where ResizeObserver is missing (jsdom) or the width is 0.
 */
export function useElementWidth(ref: RefObject<HTMLElement>): number {
  const read = (el: HTMLElement | null): number => el?.clientWidth || window.innerWidth
  const [width, setWidth] = useState<number>(() => read(ref.current))

  useEffect(() => {
    const el = ref.current
    setWidth(read(el))
    if (el === null || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setWidth(read(el)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])

  return width
}
