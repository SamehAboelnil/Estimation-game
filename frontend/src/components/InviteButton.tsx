import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Share2 } from 'lucide-react'
import { INVITE_TEXT } from '../config/inviteText'
import { useCopy } from '../lib/clipboard'

interface InviteButtonProps {
  /** What the invite says, without the link (the link is added after it). */
  message: string
  /** The link to share; build it with `publicUrl()`. */
  url: string
  /** Friends to tap, shown first in the menu (the waiting room's list). */
  top?: ReactNode
  /** Open the menu even where the device has a share sheet (there are friends to show). */
  preferMenu?: boolean
}

const ITEM = 'flex items-center justify-center px-3 rounded-lg text-sm'
const ITEM_STYLE = { minHeight: 44, background: '#222', border: '1px solid #333', color: '#e4e4e7' } as const

/**
 * The one Invite button of the app (D60). Where the device has a share sheet it opens that; otherwise a small menu:
 * WhatsApp, Email, Copy link. Closing the share sheet shows nothing.
 */
export function InviteButton({ message, url, top, preferMenu = false }: InviteButtonProps) {
  const [open, setOpen] = useState(false)
  const { status, copy } = useCopy()
  const root = useRef<HTMLDivElement>(null)
  const text = `${message} ${url}`

  // A tap outside folds the menu.
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  const press = async () => {
    if (!preferMenu && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: INVITE_TEXT.emailSubject, text: message, url })
        return
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return
        // Sharing failed for another reason: fall back to the menu.
      }
    }
    setOpen((o) => !o)
  }

  const copied = status === 'copied'
  return (
    <div ref={root} data-testid="invite" className="relative flex flex-col items-center gap-2">
      <button
        data-testid="invite-button" aria-expanded={open} onClick={() => void press()}
        className="flex items-center justify-center gap-2 px-5 rounded-lg"
        style={{ minHeight: 44, background: 'rgba(255,255,255,0.1)', border: '1px solid #666', color: '#fff', fontFamily: 'var(--font-display)', fontWeight: 600, letterSpacing: 1, fontSize: 14 }}
      >
        <Share2 className="w-4 h-4" /> {INVITE_TEXT.button}
      </button>
      {open && (
        <div data-testid="invite-menu" role="menu" className="absolute flex flex-col items-center gap-2 rounded-xl p-2" style={{ bottom: 52, left: "50%", transform: "translateX(-50%)", width: "min(320px, 92vw)", background: "#141414", border: "1px solid #3f3f46", zIndex: 40 }}>
          {top}
          <div className="flex flex-wrap justify-center gap-2">
          <a role="menuitem" data-testid="invite-whatsapp" className={ITEM} style={ITEM_STYLE} target="_blank" rel="noopener noreferrer"
            href={`https://wa.me/?text=${encodeURIComponent(text)}`} onClick={() => setOpen(false)}>{INVITE_TEXT.whatsapp}</a>
          <a role="menuitem" data-testid="invite-email" className={ITEM} style={ITEM_STYLE}
            href={`mailto:?subject=${encodeURIComponent(INVITE_TEXT.emailSubject)}&body=${encodeURIComponent(text)}`} onClick={() => setOpen(false)}>{INVITE_TEXT.email}</a>
          <button role="menuitem" data-testid="invite-copy" className={ITEM} style={ITEM_STYLE} onClick={() => void copy(url)}>
            {copied ? INVITE_TEXT.copied : INVITE_TEXT.copyLink}
          </button>
          </div>
        </div>
      )}
      {open && status === 'manual' && (
        <p role="alert" data-testid="invite-manual" className="text-xs text-center break-all" style={{ color: '#fbbf24', maxWidth: 300 }}>
          {INVITE_TEXT.copyFailed} <span style={{ userSelect: 'all' }}>{url}</span>
        </p>
      )}
    </div>
  )
}
