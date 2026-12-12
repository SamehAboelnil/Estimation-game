import { useState } from 'react'
import { COACH_TEXT } from '../../config/sheetText'
import { useSettingsStore } from '../../store/settingsStore'

/**
 * First-game tips: three short, generic lines about the screen (never about the player's own cards). Dismissing,
 * skipping or reaching the last tip marks them seen on this device, so they never come back.
 */
export function CoachTips() {
  const seen = useSettingsStore((s) => s.coachSeen)
  const set = useSettingsStore((s) => s.set)
  const [i, setI] = useState(0)
  if (seen) return null
  const last = i >= COACH_TEXT.tips.length - 1
  const finish = (): void => set('coachSeen', true)
  return (
    <div data-testid="coach-tip" role="status" className="flex w-full items-center gap-2 rounded-2xl px-3 py-2 animate-rise" style={{ background: 'rgba(21,28,23,0.95)', border: '1px solid rgba(232,201,106,0.4)' }}>
      <p className="min-w-0 flex-1 text-sm text-chalk"><span className="mr-1.5 text-xs font-semibold uppercase tracking-wide text-gold">{COACH_TEXT.label}</span>{COACH_TEXT.tips[i]}</p>
      <button type="button" data-testid="coach-skip" onClick={finish} className="min-h-11 shrink-0 px-2 text-xs text-mist">{COACH_TEXT.skip}</button>
      <button type="button" data-testid="coach-next" onClick={() => (last ? finish() : setI(i + 1))} className="min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold" style={{ background: '#E8C96A', color: '#0A120D' }}>{last ? COACH_TEXT.done : COACH_TEXT.next}</button>
    </div>
  )
}