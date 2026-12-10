import { useCallback, useEffect, useRef, useState } from 'react'

/** Outcome of a copy attempt: `copied` or `manual` (the user must select the text). */
export type CopyResult = 'copied' | 'manual'

/** Fallback for non-secure contexts (plain http on a LAN IP): hidden textarea + execCommand. */
function legacyCopy(text: string): boolean {
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false
  const el = document.createElement('textarea')
  el.value = text
  el.setAttribute('readonly', '')
  el.style.position = 'fixed'
  el.style.top = '0'
  el.style.opacity = '0'
  document.body.appendChild(el)
  try {
    el.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    document.body.removeChild(el)
  }
}

/**
 * Copies `text`. Uses `navigator.clipboard` when it exists (secure contexts), otherwise the
 * textarea fallback. Never throws; `manual` means nothing could be copied.
 */
export async function copyText(text: string): Promise<CopyResult> {
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text)
      return 'copied'
    } catch {
      // fall through to the legacy path
    }
  }
  return legacyCopy(text) ? 'copied' : 'manual'
}

/** Hook around [`copyText`]: `status` is `copied`/`manual` for `resetMs`, then `idle`. */
export function useCopy(resetMs = 2000): { status: 'idle' | CopyResult; copy: (text: string) => Promise<void> } {
  const [status, setStatus] = useState<'idle' | CopyResult>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const copy = useCallback(async (text: string) => {
    const r = await copyText(text)
    setStatus(r)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setStatus('idle'), resetMs)
  }, [resetMs])
  return { status, copy }
}
