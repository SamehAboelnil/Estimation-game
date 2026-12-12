import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronLeft } from 'lucide-react'
import { api, type StoreItem } from '../../lib/api'
import { COLORS, FACE_COUNT, PICKER_COLORS, type AvatarChoice } from '../../lib/avatarArt'
import { avatarUrl, defaultAvatarFor } from '../../lib/avatars'
import { saveMyAvatar } from '../../lib/avatarSave'
import { lookFor, type Accessory } from '../../lib/avatarLook'
import { useAuthStore } from '../../store/authStore'
import { ACCESSORIES } from '../../config/accessories'
import { AVATAR_TEXT } from '../../config/avatarText'
import { LOCKER_TEXT } from '../../config/lockerText'
import { AvatarStage, useAvatars3d } from '../Avatar3dLazy'
import { MajlisBackdrop } from '../MajlisBackdrop'
import { webglAvailable } from '../../lib/webgl'
import type { Action } from '../avatar3d/Character'

const GOLD = '#E8C96A'
const ACTION_LENGTH_MS: Partial<Record<Action, number>> = { shisha: 5200, cigar: 4400, wave: 2400, celebrate: 2400, think: 3000, tea: 3400 }
const ACTIONS: { v: Exclude<Action, 'idle'>; needs?: Accessory }[] = [
  { v: 'shisha', needs: 'shisha' }, { v: 'cigar', needs: 'cigar' }, { v: 'tea', needs: 'tea' },
  { v: 'wave' }, { v: 'celebrate' }, { v: 'think' },
]

/** The shop row that sells an accessory: an `avatar_item` whose metadata names it. Null when the catalogue has none. */
export function shopItemFor(items: readonly StoreItem[], id: Accessory): StoreItem | null {
  return items.find((i) => i.type === 'avatar_item' && i.metadata.accessory === id) ?? null
}

interface LockerScreenProps {
  /** Accessories this account owns. Ownership is not known to the client yet, so the route passes none and nothing can be equipped. */
  owned?: ReadonlySet<Accessory>
}

/** Avatar locker (`/locker`, only when the unwired-UI flag is on): face and colour save as usual, accessories are a preview. */
export default function LockerScreen({ owned }: LockerScreenProps) {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const current: AvatarChoice = user?.avatar ?? defaultAvatarFor(user?.id ?? '')
  const [choice, setChoice] = useState<AvatarChoice>(current)
  const [equipped, setEquipped] = useState<Accessory[]>([])
  const [play, setPlay] = useState<{ action: Action; runId: number }>({ action: 'wave', runId: 0 })
  const [playing, setPlaying] = useState<Action | null>(null)
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const avatars3d = useAvatars3d()
  const shop = useQuery({ queryKey: ['store-items'], queryFn: () => api.store.items(), staleTime: 60_000 })
  const items: readonly StoreItem[] = shop.data ?? []
  const changed = choice.face !== current.face || choice.color !== current.color
  const look = { ...lookFor(choice), accessories: equipped }

  const toggle = (id: Accessory) => {
    const hand = ACCESSORIES.find((a) => a.id === id)?.hand
    setEquipped((list) => {
      if (list.includes(id)) return list.filter((x) => x !== id)
      // One item per hand: picking a cigar puts the shisha away, and so on.
      const keep = list.filter((x) => hand === undefined || ACCESSORIES.find((a) => a.id === x)?.hand !== hand)
      return [...keep, id]
    })
  }

  const run = (action: Action, needs?: Accessory) => {
    if (needs !== undefined && !equipped.includes(needs)) return
    setPlay((p) => ({ action, runId: p.runId + 1 }))
    setPlaying(action)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setPlaying(null), ACTION_LENGTH_MS[action] ?? 2400)
  }

  const save = async () => {
    setSaving(true)
    setNote(null)
    try {
      await saveMyAvatar(choice)
      setNote({ ok: true, text: AVATAR_TEXT.saved })
    } catch {
      setNote({ ok: false, text: typeof navigator !== 'undefined' && navigator.onLine === false ? AVATAR_TEXT.offline : AVATAR_TEXT.saveFailed })
    } finally {
      setSaving(false)
    }
  }

  const fallback2d = <img data-testid="locker-portrait" alt="" src={avatarUrl(choice)} className="h-40 w-40 rounded-2xl object-cover" style={{ border: '3px solid rgba(255,255,255,0.3)' }} />

  return (
    <div data-testid="locker-page" className="flex min-h-app flex-col overflow-y-auto bg-ink text-chalk" style={{ height: '100%' }}>
      <div className="flex items-center justify-between px-3 py-2" style={{ borderBottom: '1px solid #243329' }}>
        <button type="button" data-testid="locker-back" onClick={() => navigate('/')} aria-label={LOCKER_TEXT.back} className="flex min-h-11 min-w-11 items-center gap-1 text-sage">
          <ChevronLeft className="h-5 w-5" />{LOCKER_TEXT.back}
        </button>
        <h1 className="font-display text-xl text-gold">{LOCKER_TEXT.title}</h1>
        <span data-testid="locker-coins" className="rounded-full px-3 py-1 font-num text-sm text-gold" style={{ background: '#151C17', border: '1px solid #243329' }}>🪙 {(user?.coins ?? 0).toLocaleString()}</span>
      </div>

      <div className="mx-auto grid w-full max-w-5xl flex-1 grid-cols-1 gap-4 p-3 lg:grid-cols-[1fr_380px]">
        <div data-testid="locker-stage" className="relative h-[46svh] min-h-[300px] overflow-hidden rounded-2xl" style={{ border: '1px solid rgba(232,201,106,0.2)' }}>
          <MajlisBackdrop />
          {avatars3d ? (
            <>
              <AvatarStage look={look} action={play.action} runId={play.runId} orbit className="absolute inset-0" fallback={<div className="absolute inset-0 grid place-items-center">{fallback2d}</div>} />
              <p className="pointer-events-none absolute left-3 top-3 rounded-full px-3 py-1 text-xs text-sage" style={{ background: 'rgba(0,0,0,0.4)' }}>{LOCKER_TEXT.stageHint}</p>
            </>
          ) : (
            <div className="absolute inset-0 grid place-items-center">{fallback2d}</div>
          )}
          {!webglAvailable() && <p data-testid="locker-no-webgl" className="absolute left-3 top-3 right-3 rounded-full px-3 py-1 text-xs text-sage" style={{ background: 'rgba(0,0,0,0.4)' }}>{LOCKER_TEXT.noWebgl}</p>}
          <div className="absolute inset-x-0 bottom-0 flex gap-2 overflow-x-auto px-3 pb-3 pt-8" style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.7), transparent)' }}>
            {ACTIONS.map((a) => {
              const blocked = a.needs !== undefined && !equipped.includes(a.needs)
              return (
                <button key={a.v} type="button" data-testid={`locker-action-${a.v}`} disabled={blocked} onClick={() => run(a.v, a.needs)}
                  className="min-h-11 shrink-0 rounded-xl px-3.5 text-sm backdrop-blur-md"
                  style={{ background: playing === a.v ? GOLD : 'rgba(21,28,23,0.8)', color: playing === a.v ? '#0A120D' : '#F5F3EC', border: '1px solid #243329', opacity: blocked ? 0.45 : 1 }}>
                  {LOCKER_TEXT.actionLabel[a.v]}
                </button>
              )
            })}
          </div>
        </div>

        <aside className="flex flex-col gap-5">
          <section>
            <h2 className="mb-1 text-xs uppercase tracking-widest text-mist">{LOCKER_TEXT.face}</h2>
            <div className="grid grid-cols-6 gap-1.5">
              {Array.from({ length: FACE_COUNT }, (_, face) => {
                const on = face === choice.face
                return (
                  <button key={face} type="button" data-testid={`locker-face-${face}`} aria-pressed={on} aria-label={AVATAR_TEXT.faceName(face + 1)}
                    onClick={() => setChoice({ ...choice, face })} className="aspect-square min-h-11 overflow-hidden p-0"
                    style={{ borderRadius: 12, border: on ? `3px solid ${GOLD}` : '3px solid transparent' }}>
                    <img alt="" src={avatarUrl({ face, color: choice.color })} className="h-full w-full" />
                  </button>
                )
              })}
            </div>
          </section>
          <section>
            <h2 className="mb-1 text-xs uppercase tracking-widest text-mist">{LOCKER_TEXT.colour}</h2>
            <div className="grid grid-cols-8 justify-items-center gap-1.5">
              {COLORS.slice(0, PICKER_COLORS).map((c, color) => {
                const on = color === choice.color
                return (
                  <button key={c.name} type="button" data-testid={`locker-color-${color}`} aria-pressed={on} aria-label={AVATAR_TEXT.colourName(c.name)}
                    onClick={() => setChoice({ ...choice, color })} className="h-11 w-11 rounded-full"
                    style={{ background: c.bg, border: on ? `3px solid ${GOLD}` : '3px solid transparent' }} />
                )
              })}
            </div>
          </section>
          {note !== null && (
            <p role={note.ok ? 'status' : 'alert'} data-testid="locker-note" className="text-center text-sm" style={{ color: note.ok ? '#4EBA6F' : '#FF6B6B' }}>{note.text}</p>
          )}
          <button type="button" data-testid="locker-save" disabled={!changed || saving} onClick={() => void save()}
            className="min-h-12 w-full rounded-xl font-display text-base"
            style={{ background: changed && !saving ? 'linear-gradient(135deg, #22c55e, #16a34a)' : '#1B241E', color: changed && !saving ? '#fff' : '#A2AEA6' }}>
            {saving ? LOCKER_TEXT.saving : LOCKER_TEXT.save}
          </button>

          <section>
            <h2 className="mb-1 text-xs uppercase tracking-widest text-mist">{LOCKER_TEXT.accessories}</h2>
            <div className="grid grid-cols-3 gap-2">
              {ACCESSORIES.map((a) => {
                const item = shopItemFor(items, a.id)
                const has = item !== null && owned?.has(a.id) === true
                const on = equipped.includes(a.id)
                // Price and ownership come from the existing shop only (D79); a priced card is a link to it, never a buy button.
                const priced = !has && item !== null && item.price_coins !== null
                const status = on ? LOCKER_TEXT.equipped : has ? LOCKER_TEXT.owned : priced ? LOCKER_TEXT.coins(item.price_coins ?? 0) : item !== null ? LOCKER_TEXT.inShop : LOCKER_TEXT.comingSoon
                const linkable = !has && item !== null
                return (
                  <button key={a.id} type="button" data-testid={`locker-acc-${a.id}`} aria-pressed={on} disabled={!has && !linkable}
                    aria-label={`${a.label}, ${status}`}
                    onClick={() => (has ? toggle(a.id) : navigate('/store'))} className="relative overflow-hidden rounded-xl text-left"
                    style={{ border: `2px solid ${on ? GOLD : 'rgba(232,201,106,0.2)'}`, background: '#123a26', opacity: has || linkable ? 1 : 0.6 }}>
                    <img src={a.art} alt="" loading="lazy" className="aspect-square w-full object-cover" />
                    {on && <span className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-gold text-ink"><Check className="h-4 w-4" strokeWidth={3} /></span>}
                    <div className="px-2 py-1.5" style={{ background: 'rgba(0,0,0,0.45)' }}>
                      <div className="truncate text-xs font-semibold uppercase tracking-wide">{a.label}</div>
                      <div data-testid={`locker-acc-${a.id}-status`} className="text-xs text-gold">{status}</div>
                    </div>
                  </button>
                )
              })}
            </div>
            <p className="mt-2 text-xs text-mist">{LOCKER_TEXT.oneItemPerHand}</p>
            <p className="mt-1 text-xs text-mist">{LOCKER_TEXT.accessoriesNote}</p>
            {items.some((i) => i.type === 'avatar_item') && (
              <button type="button" data-testid="locker-shop" onClick={() => navigate('/store')} className="mt-2 min-h-11 rounded-xl px-4 text-sm" style={{ background: '#151C17', border: '1px solid #243329', color: GOLD }}>
                {LOCKER_TEXT.shopLink}
              </button>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}