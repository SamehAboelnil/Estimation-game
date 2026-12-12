import { useEffect, useState } from 'react'
import { X, Shuffle } from 'lucide-react'
import { AVATAR_TEXT } from '../../config/avatarText'
import { COLORS, PICKER_COLORS, FACE_COUNT, type AvatarChoice } from '../../lib/avatarArt'
import { avatarUrl } from '../../lib/avatars'

interface AvatarSheetProps {
  /** The avatar shown now; the sheet starts from it. */
  current: AvatarChoice
  /** Stores the choice. Rejects when it could not be stored; the sheet then stays open. */
  onSave: (choice: AvatarChoice) => Promise<void>
  /** Called to close the sheet (x, backdrop, Escape, or after a good save). */
  onClose: () => void
}

const GOLD = '#eab308'

/** Bottom sheet to pick a face and a background colour, with a live preview, Shuffle and Save. */
export function AvatarSheet({ current, onSave, onClose }: AvatarSheetProps) {
  const [choice, setChoice] = useState<AvatarChoice>(current)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const changed = choice.face !== current.face || choice.color !== current.color

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function save() {
    setSaving(true)
    setError(null)
    try {
      await onSave(choice)
      onClose()
    } catch {
      setError(typeof navigator !== 'undefined' && navigator.onLine === false ? AVATAR_TEXT.offline : AVATAR_TEXT.saveFailed)
    } finally {
      setSaving(false)
    }
  }

  function shuffle() {
    setChoice({ face: Math.floor(Math.random() * FACE_COUNT), color: Math.floor(Math.random() * PICKER_COLORS) })
  }

  const ring = (on: boolean) => (on ? `3px solid ${GOLD}` : '3px solid transparent')

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: 'rgba(0,0,0,0.7)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label={AVATAR_TEXT.title} data-testid="avatar-sheet"
        className="w-full max-w-md rounded-t-2xl overflow-y-auto"
        style={{ background: '#1a1a1a', border: '1px solid #333', maxHeight: '92vh', padding: '16px 16px 20px', color: '#e4e4e7' }}>
        <div className="flex items-center justify-between mb-3">
          <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 20, color: GOLD }}>{AVATAR_TEXT.title}</h2>
          <button type="button" aria-label={AVATAR_TEXT.close} data-testid="avatar-close" onClick={onClose}
            className="flex items-center justify-center" style={{ width: 44, height: 44, color: '#a1a1aa' }}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-2 mb-4">
          <img data-testid="avatar-preview" alt={AVATAR_TEXT.preview} src={avatarUrl(choice)} width={128} height={128}
            style={{ width: 128, height: 128, borderRadius: 18, border: '3px solid rgba(255,255,255,0.3)' }} />
          <button type="button" data-testid="avatar-shuffle" onClick={shuffle}
            className="flex items-center gap-2 px-4 rounded-lg" style={{ minHeight: 44, background: '#222', border: '1px solid #444', fontSize: 14 }}>
            <Shuffle className="w-4 h-4" /> {AVATAR_TEXT.shuffle}
          </button>
        </div>

        <p className="mb-1" style={{ fontSize: 12, letterSpacing: 1, color: '#a1a1aa', textTransform: 'uppercase' }}>{AVATAR_TEXT.faces}</p>
        <div className="grid grid-cols-6 gap-1.5 mb-4">
          {Array.from({ length: FACE_COUNT }, (_, face) => {
            const on = face === choice.face
            return (
              <button key={face} type="button" data-testid={`avatar-face-${face}`} aria-pressed={on}
                aria-label={AVATAR_TEXT.faceName(face + 1)} onClick={() => setChoice({ ...choice, face })}
                className="aspect-square overflow-hidden" style={{ borderRadius: 12, border: ring(on), padding: 0, minHeight: 44 }}>
                <img alt="" src={avatarUrl({ face, color: choice.color })} className="w-full h-full" />
              </button>
            )
          })}
        </div>

        <p className="mb-1" style={{ fontSize: 12, letterSpacing: 1, color: '#a1a1aa', textTransform: 'uppercase' }}>{AVATAR_TEXT.colours}</p>
        <div className="grid grid-cols-6 gap-2 mb-4 justify-items-center">
          {COLORS.slice(0, PICKER_COLORS).map((c, color) => {
            const on = color === choice.color
            return (
              <button key={c.name} type="button" data-testid={`avatar-color-${color}`} aria-pressed={on}
                aria-label={AVATAR_TEXT.colourName(c.name)} onClick={() => setChoice({ ...choice, color })}
                className="rounded-full" style={{ width: 44, height: 44, background: c.bg, border: ring(on), boxShadow: on ? '0 0 0 2px #1a1a1a inset' : 'none' }} />
            )
          })}
        </div>

        {error !== null && (
          <p role="alert" data-testid="avatar-error" className="mb-2 text-center" style={{ color: '#f87171', fontSize: 13 }}>{error}</p>
        )}
        <button type="button" data-testid="avatar-save" disabled={!changed || saving} onClick={() => void save()}
          className="w-full rounded-xl" style={{
            position: 'sticky', bottom: 0, minHeight: 48, fontFamily: 'var(--font-display)', fontSize: 16,
            background: changed && !saving ? 'linear-gradient(135deg, #22c55e, #16a34a)' : '#2a2a2a',
            color: changed && !saving ? '#fff' : '#71717a', border: 'none',
          }}>
          {saving ? AVATAR_TEXT.saving : AVATAR_TEXT.save}
        </button>
      </div>
    </div>
  )
}
