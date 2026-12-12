import { useEffect, useRef, useState } from 'react'
import { Shuffle } from 'lucide-react'
import {
  CLUB_TEXT, EMBLEMS, MAX_CLUB_NUMBER, NAME_A_WORDS, NAME_B_WORDS, clubName,
} from '../../config/clubText'
import type { ClubSettings } from '../../types/generated/ClubSettings'
import type { JoinMode } from '../../types/generated/JoinMode'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../ui/sheet'
import { Emblem, errorSentence, PrimaryButton } from './clubUi'

const MODES: JoinMode[] = ['Public', 'Request', 'Private']

const pick = (n: number): number => Math.floor(Math.random() * n)

/** A random name and emblem to start from; the player can shuffle or change them. */
export function suggestion(joinMode: JoinMode = 'Public'): ClubSettings {
  return {
    name_a: pick(NAME_A_WORDS.length), name_b: pick(NAME_B_WORDS.length), number: 0,
    emblem: pick(EMBLEMS.length), join_mode: joinMode,
  }
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Current values for "Club settings"; omitted when creating (a suggestion is shown). */
  initial?: ClubSettings
  /** Saves; a rejection is shown inside the sheet. */
  onSubmit: (settings: ClubSettings) => Promise<void>
}

const selectStyle = {
  minHeight: 44, background: '#1a1a1a', border: '1px solid #333', color: '#e4e4e7', borderRadius: 8, padding: '0 8px', width: '100%',
} as const

/** Bottom sheet used to create a club and, with the current values, to change its settings. */
export function ClubSettingsSheet({ open, onOpenChange, initial, onSubmit }: Props) {
  const editing = initial !== undefined
  const [s, setS] = useState<ClubSettings>(() => initial ?? suggestion())
  const [change, setChange] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Start fresh only when the sheet opens: callers pass a new `initial` object on every render, which
  // must not wipe what the player has typed.
  const initialRef = useRef(initial)
  initialRef.current = initial
  useEffect(() => {
    if (open) { setS(initialRef.current ?? suggestion()); setChange(false); setError(null) }
  }, [open])

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSubmit(s)
      onOpenChange(false)
    } catch (e) {
      setError(errorSentence(e))
    } finally {
      setBusy(false)
    }
  }

  const small = { fontSize: 12, color: '#a1a1aa' } as const

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        data-testid="club-settings-sheet"
        className="max-h-[96%] overflow-y-auto gap-0 p-4 max-w-xl mx-auto sm:rounded-t-2xl"
        style={{ background: '#141414', color: '#e4e4e7', borderTop: '1px solid #333' }}
      >
        <SheetTitle style={{ fontFamily: 'var(--font-display)', fontSize: 18 }}>
          {editing ? CLUB_TEXT.settingsTitle : CLUB_TEXT.createTitle}
        </SheetTitle>
        <SheetDescription className="sr-only">{CLUB_TEXT.nameLabel}</SheetDescription>

        <div className="mt-3 flex flex-col items-center gap-2">
          <Emblem id={s.emblem} size={56} />
          <p data-testid="club-preview" style={{ fontFamily: 'var(--font-display)', fontSize: 20 }}>{clubName(s)}</p>
          <div className="flex items-center gap-2">
            <button
              type="button" data-testid="shuffle" onClick={() => setS({ ...s, ...suggestion(s.join_mode), number: s.number })}
              className="px-4 rounded-lg flex items-center gap-2" style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}
            >
              <Shuffle size={16} /> {CLUB_TEXT.shuffle}
            </button>
            <button
              type="button" data-testid="change-name" aria-expanded={change} onClick={() => setChange(!change)}
              className="px-3 underline" style={{ minHeight: 44, fontSize: 13, color: '#a1a1aa' }}
            >
              {CLUB_TEXT.changeName}
            </button>
          </div>
        </div>

        {change && (
          <div data-testid="name-editor" className="mt-2 flex flex-col gap-2">
            <label style={small}>{CLUB_TEXT.firstWord}
              <select aria-label={CLUB_TEXT.firstWord} value={s.name_a} onChange={(e) => setS({ ...s, name_a: Number(e.target.value) })} style={selectStyle}>
                {NAME_A_WORDS.map((w, i) => <option key={w} value={i}>{w}</option>)}
              </select>
            </label>
            <label style={small}>{CLUB_TEXT.secondWord}
              <select aria-label={CLUB_TEXT.secondWord} value={s.name_b} onChange={(e) => setS({ ...s, name_b: Number(e.target.value) })} style={selectStyle}>
                {NAME_B_WORDS.map((w, i) => <option key={w} value={i}>{w}</option>)}
              </select>
            </label>
            <div className="flex items-center justify-between">
              <span style={{ fontSize: 14 }}>{CLUB_TEXT.numberLabel}</span>
              <div className="flex items-center gap-3">
                <button
                  type="button" aria-label="Number down" disabled={s.number <= 0}
                  onClick={() => setS({ ...s, number: Math.max(0, s.number - 1) })}
                  className="w-11 h-11 rounded-lg" style={{ background: '#222', border: '1px solid #333' }}
                >−</button>
                <span data-testid="club-number" style={{ minWidth: 40, textAlign: 'center' }}>
                  {s.number === 0 ? CLUB_TEXT.numberNone : s.number}
                </span>
                <button
                  type="button" aria-label="Number up" disabled={s.number >= MAX_CLUB_NUMBER}
                  onClick={() => setS({ ...s, number: Math.min(MAX_CLUB_NUMBER, s.number + 1) })}
                  className="w-11 h-11 rounded-lg" style={{ background: '#222', border: '1px solid #333' }}
                >+</button>
              </div>
            </div>
            <p style={small}>{CLUB_TEXT.emblemLabel}</p>
            <div role="group" aria-label={CLUB_TEXT.emblemLabel} className="flex flex-wrap gap-2">
              {EMBLEMS.map(({ Icon, name }, i) => (
                <button
                  key={name} type="button" aria-label={`Emblem ${name}`} aria-pressed={s.emblem === i}
                  onClick={() => setS({ ...s, emblem: i })}
                  className="w-11 h-11 rounded-full flex items-center justify-center"
                  style={{ background: '#1a1a1a', border: `2px solid ${s.emblem === i ? '#22c55e' : '#333'}` }}
                ><Icon size={20} color="#eab308" /></button>
              ))}
            </div>
          </div>
        )}

        <p className="mt-3 mb-2" style={small}>{CLUB_TEXT.whoCanJoin}</p>
        <div role="radiogroup" aria-label={CLUB_TEXT.whoCanJoin} className="flex flex-col gap-2 mb-3">
          {MODES.map((m) => (
            <button
              key={m} type="button" role="radio" aria-checked={s.join_mode === m}
              onClick={() => setS({ ...s, join_mode: m })}
              className="flex items-center gap-3 rounded-lg px-3 text-left"
              style={{ minHeight: 52, background: '#1a1a1a', border: `1px solid ${s.join_mode === m ? '#22c55e' : '#333'}` }}
            >
              <span aria-hidden="true">{s.join_mode === m ? '◉' : '○'}</span>
              <span>
                <span className="block" style={{ fontSize: 15 }}>{CLUB_TEXT.modes[m].title}</span>
                <span className="block" style={small}>{CLUB_TEXT.modes[m].hint}</span>
              </span>
            </button>
          ))}
        </div>

        {error && <p role="alert" className="mb-2 text-center" style={{ color: '#f87171', fontSize: 13 }}>{error}</p>}
        <PrimaryButton testId="club-settings-submit" onClick={() => void submit()} disabled={busy}>
          {editing ? CLUB_TEXT.saveButton : CLUB_TEXT.createButton}
        </PrimaryButton>
      </SheetContent>
    </Sheet>
  )
}
