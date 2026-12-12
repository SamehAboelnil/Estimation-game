import type { ReactNode } from 'react'
import { CLUB_ERRORS, CLUB_ERROR_FALLBACK, CLUB_TEXT, EMBLEMS, clubName } from '../../config/clubText'
import { ApiError } from '../../lib/api'
import type { ClubCard } from '../../types/generated/ClubCard'

/** Plain sentence for any error a club screen can get. */
export function errorSentence(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'NETWORK') return 'Cannot reach the server, try again.'
    return CLUB_ERRORS[err.code] ?? (err.status === 404 ? CLUB_ERRORS.NOT_FOUND : CLUB_ERROR_FALLBACK)
  }
  if (err instanceof Error && err.message === 'not found') return CLUB_ERRORS.NOT_FOUND
  if (err instanceof Error && err.message in CLUB_ERRORS) return CLUB_ERRORS[err.message]
  return CLUB_ERROR_FALLBACK
}

/** Sentence for a failed owner action on another person (neutral: the person is not the one who hit a limit). */
export function memberErrorSentence(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 404 && err.code !== 'NETWORK') return CLUB_TEXT.personGone
    if (err.code === 'TOO_MANY_CLUBS' || err.code === 'TOO_MANY_OWNED') return CLUB_TEXT.personTooMany
  }
  return errorSentence(err)
}

/** Round emblem tile. */
export function Emblem({ id, size = 44 }: { id: number; size?: number }) {
  const Icon = EMBLEMS[id]?.Icon
  return (
    <div
      role="img" aria-label={EMBLEMS[id]?.name ?? ''}
      className="rounded-full flex items-center justify-center shrink-0"
      style={{ width: size, height: size, background: '#222', border: '1px solid #333' }}
    >
      {Icon ? <Icon size={size * 0.5} color="#eab308" /> : null}
    </div>
  )
}

/** The dark full-height page shell every club screen uses. */
export function ClubPageShell({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <div
      data-testid={testId}
      className="w-full h-full flex flex-col overflow-hidden"
      style={{ background: 'linear-gradient(180deg, #1a1a1a 0%, #0d0d0d 100%)', color: '#e4e4e7' }}
    >
      {children}
    </div>
  )
}

/** Top bar: back arrow, title, optional right-hand slot. 44px taps. */
export function ClubHeader({ title, onBack, right }: { title: string; onBack: () => void; right?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-2 py-2 shrink-0" style={{ borderBottom: '1px solid #2a2a2a' }}>
      <button
        aria-label={CLUB_TEXT.back}
        onClick={onBack}
        className="w-11 h-11 flex items-center justify-center rounded-lg text-xl"
        style={{ color: '#a1a1aa' }}
      >
        ←
      </button>
      <h1 className="flex-1 truncate" style={{ fontSize: 18, fontFamily: 'var(--font-display)' }}>{title}</h1>
      {right}
    </div>
  )
}

/** The one main green button of a screen. */
export function PrimaryButton({
  children, onClick, disabled, testId,
}: { children: ReactNode; onClick: () => void; disabled?: boolean; testId?: string }) {
  return (
    <button
      data-testid={testId}
      onClick={onClick}
      disabled={disabled}
      className="w-full rounded-xl flex items-center justify-center"
      style={{
        minHeight: 52, background: 'linear-gradient(135deg, #22c55e, #16a34a)', color: '#fff',
        fontFamily: 'var(--font-display)', fontWeight: 700, letterSpacing: 1, opacity: disabled ? 0.5 : 1,
      }}
    >
      {children}
    </button>
  )
}

/** Solid, readable dropdown panel (the shared menu is portalled outside the dark page, so it must set its own colours). */
export const MENU_STYLE = { background: '#1c1c1f', color: '#f4f4f5', border: '1px solid #3f3f46', zIndex: 80, minWidth: 190 } as const
/** A 44px menu row; `danger` makes it red. */
export const menuItemStyle = (danger = false) => ({ minHeight: 44, fontSize: 15, color: danger ? '#f87171' : '#f4f4f5' }) as const
/** Hover/focus look for menu rows. */
export const MENU_ITEM_CLASS = 'focus:bg-zinc-700 focus:text-white'

/** Loading rows, error with Retry, or nothing: shared by the three screens. */
export function GreyRows({ count = 3 }: { count?: number }) {
  return (
    <div data-testid="loading-rows" className="flex flex-col gap-2 p-4" aria-busy="true">
      <p style={{ fontSize: 13, color: '#a1a1aa' }}>{CLUB_TEXT.loading}</p>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-xl animate-pulse" style={{ height: 64, background: '#222' }} />
      ))}
    </div>
  )
}

/** Error message with a Retry button. */
export function ErrorBlock({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 p-6 text-center">
      <p style={{ color: '#f87171', fontSize: 14 }}>{text}</p>
      {onRetry && (
        <button onClick={onRetry} className="px-5 rounded-lg" style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}>
          {CLUB_TEXT.retry}
        </button>
      )}
    </div>
  )
}

/** Emblem, name and one detail line; the head of a row, the join page and the club page. */
export function ClubIdentity({ card, detail }: { card: ClubCard; detail?: string }) {
  return (
    <div className="flex items-center gap-3 min-w-0">
      <Emblem id={card.emblem} />
      <div className="min-w-0">
        <p className="truncate" style={{ fontSize: 16, fontFamily: 'var(--font-display)' }}>{clubName(card)}</p>
        {detail && <p className="truncate" style={{ fontSize: 12, color: '#a1a1aa' }}>{detail}</p>}
      </div>
    </div>
  )
}
