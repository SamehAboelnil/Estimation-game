import { useEffect, useState } from 'react'
import { useTableStore } from '../store/tableStore'
import { PHRASE_BUBBLE_MS, phraseText } from '../config/phrases'

/** Speech bubble for the latest phrase said by `seat`; disappears after 3 s (D35). */
export function PhraseBubble({ seat }: { seat: number }) {
  const latest = useTableStore((s) => {
    for (let i = s.phrases.length - 1; i >= 0; i--) {
      const p = s.phrases[i]
      if (p !== undefined && p.seat === seat) return p
    }
    return null
  })
  const [hiddenAt, setHiddenAt] = useState<number | null>(null)

  useEffect(() => {
    if (latest === null) return
    setHiddenAt(null)
    const t = setTimeout(() => setHiddenAt(latest.at), PHRASE_BUBBLE_MS)
    return () => clearTimeout(t)
  }, [latest])

  if (latest === null || hiddenAt === latest.at) return null
  return (
    <div
      data-testid={`phrase-bubble-${seat}`}
      className="absolute left-1/2 -translate-x-1/2 -top-7 z-30 px-3 py-1 rounded-lg text-xs whitespace-nowrap pointer-events-none"
      style={{ background: '#fff', color: '#111', boxShadow: '0 2px 10px rgba(0,0,0,0.5)' }}
    >
      {phraseText(latest.phrase)}
    </div>
  )
}
