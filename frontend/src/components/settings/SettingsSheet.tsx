import { useEffect } from 'react'
import { X } from 'lucide-react'
import { SETTINGS_TEXT } from '../../config/settingsText'
import { useSettingsStore, type AvatarMode, type CardSize } from '../../store/settingsStore'

const GOLD = '#E8C96A'
const SIZES: readonly CardSize[] = ['normal', 'large', 'xl']
const MODES: readonly AvatarMode[] = ['3d', '2d']

function Switch({ label, note, on, onChange, testId }: { label: string; note?: string; on: boolean; onChange: (v: boolean) => void; testId: string }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[15px] text-chalk">{label}</p>
        {note !== undefined && <p className="text-xs text-mist">{note}</p>}
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} data-testid={testId} onClick={() => onChange(!on)}
        className="relative h-8 w-14 shrink-0 rounded-full transition-colors" style={{ background: on ? '#16a34a' : '#3f3f46' }}>
        <span className="absolute top-1 h-6 w-6 rounded-full bg-white transition-all" style={{ left: on ? 28 : 4 }} />
      </button>
    </div>
  )
}

function Choice<T extends string>({ label, note, value, options, names, onChange, testId }: { label: string; note?: string; value: T; options: readonly T[]; names: Record<T, string>; onChange: (v: T) => void; testId: string }) {
  return (
    <div className="flex flex-col gap-1.5 py-1">
      <p className="text-[15px] text-chalk">{label}</p>
      {note !== undefined && <p className="text-xs text-mist">{note}</p>}
      <div role="radiogroup" aria-label={label} className="flex gap-2">
        {options.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={value === o} data-testid={`${testId}-${o}`} onClick={() => onChange(o)}
            className="min-h-11 flex-1 rounded-xl px-3 text-sm"
            style={{ background: value === o ? 'rgba(232,201,106,0.15)' : '#1B241E', border: `1px solid ${value === o ? GOLD : '#243329'}`, color: value === o ? GOLD : '#B5C2B9' }}>
            {names[o]}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Device-local settings, one tap each (D74). Opened from Home; there is no settings button at the table (D42). */
export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const s = useSettingsStore()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label={SETTINGS_TEXT.title} data-testid="settings-sheet"
        className="w-full max-w-md overflow-y-auto rounded-t-2xl px-4 pb-5 pt-4" style={{ background: '#151C17', border: '1px solid #243329', maxHeight: '92vh', color: '#F5F3EC' }}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-display text-xl text-gold">{SETTINGS_TEXT.title}</h2>
          <button type="button" data-testid="settings-close" aria-label={SETTINGS_TEXT.close} onClick={onClose} className="grid h-11 w-11 place-items-center text-sage"><X className="h-5 w-5" /></button>
        </div>
        <div className="flex flex-col gap-2">
          <Switch testId="setting-sound" label={SETTINGS_TEXT.sound} on={s.sound} onChange={(v) => s.set('sound', v)} />
          <Switch testId="setting-vibration" label={SETTINGS_TEXT.vibration} note={canVibrate ? undefined : SETTINGS_TEXT.vibrationOff} on={s.vibration} onChange={(v) => s.set('vibration', v)} />
          <Choice testId="setting-card-size" label={SETTINGS_TEXT.cardSize} value={s.cardSize} options={SIZES} names={SETTINGS_TEXT.cardSizes} onChange={(v) => s.set('cardSize', v)} />
          <Switch testId="setting-left-handed" label={SETTINGS_TEXT.leftHanded} note={SETTINGS_TEXT.leftHandedNote} on={s.leftHanded} onChange={(v) => s.set('leftHanded', v)} />
          <Switch testId="setting-reduce-motion" label={SETTINGS_TEXT.reduceMotion} on={s.reduceMotion} onChange={(v) => s.set('reduceMotion', v)} />
          <Choice testId="setting-avatars" label={SETTINGS_TEXT.avatars} note={SETTINGS_TEXT.avatarsNote} value={s.avatars} options={MODES} names={SETTINGS_TEXT.avatarModes} onChange={(v) => s.set('avatars', v)} />
        </div>
        <p className="mt-3 text-xs text-mist">{SETTINGS_TEXT.note}</p>
        <button type="button" data-testid="settings-reset" onClick={() => s.reset()} className="mt-2 min-h-11 rounded-xl px-4 text-sm text-sage" style={{ border: '1px solid #243329' }}>{SETTINGS_TEXT.reset}</button>
      </div>
    </div>
  )
}