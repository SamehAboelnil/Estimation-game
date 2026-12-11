import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FRIENDS_TEXT, STATUS_COLOR, STATUS_TEXT } from '../../config/friendsText'
import { avatarUrl, defaultAvatarFor } from '../../lib/avatars'
import { useCopy } from '../../lib/clipboard'
import { friendsApi } from '../../lib/friendsApi'
import { publicUrl } from '../../config/server'
import type { FriendAction } from '../../types/generated/FriendAction'
import type { FriendPerson } from '../../types/generated/FriendPerson'
import type { FriendSettings } from '../../types/generated/FriendSettings'
import type { FriendsPage } from '../../types/generated/FriendsPage'
import { ErrorBlock, ClubHeader, ClubPageShell, GreyRows } from '../clubs/clubUi'
import { ConfirmDialog, type Confirm } from '../clubs/ConfirmDialog'
import { friendKeys, useFriendsUserId } from './friendKeys'
import { friendError } from './friendUi'

const REFRESH_MS = 15_000
const ROW_STYLE = { minHeight: 56, background: '#1a1a1a', border: '1px solid #2a2a2a' } as const
const SMALL_BTN = 'px-3 rounded-lg shrink-0'

/** The picture of a person: the id-based default until the server sends avatars. */
function Face({ id }: { id: string }) {
  return <img src={avatarUrl(defaultAvatarFor(id))} alt="" width={40} height={40} className="rounded-full shrink-0" style={{ width: 40, height: 40 }} />
}

function SectionTitle({ children }: { children: string }) {
  return <h2 style={{ fontSize: 13, color: '#a1a1aa', letterSpacing: 1, textTransform: 'uppercase' }}>{children}</h2>
}

/** An on/off switch that reads and looks the same everywhere. */
function Toggle({ label, on, onChange, testId }: { label: string; on: boolean; onChange: (v: boolean) => void; testId: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 rounded-xl" style={ROW_STYLE}>
      <span style={{ fontSize: 15 }}>{label}</span>
      <button
        role="switch" aria-checked={on} aria-label={label} data-testid={testId} onClick={() => onChange(!on)}
        className="relative rounded-full shrink-0"
        style={{ width: 52, height: 30, background: on ? '#22c55e' : '#3f3f46', minHeight: 30 }}
      >
        <span className="absolute rounded-full" style={{ top: 3, left: on ? 25 : 3, width: 24, height: 24, background: '#fff', transition: 'left .15s' }} />
      </button>
    </div>
  )
}

/** `/friends`: add by username, requests, friends with status, my link, privacy switches, blocked. */
export default function FriendsScreen() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const uid = useFriendsUserId()
  const key = friendKeys.page(uid)
  const [name, setName] = useState('')
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const { status: copyStatus, copy } = useCopy()

  const page = useQuery({
    queryKey: key, queryFn: friendsApi.page, retry: 1, retryDelay: 250, refetchInterval: REFRESH_MS,
  })

  const store = (p: FriendsPage) => { qc.setQueryData(key, p) }

  const add = useMutation({
    mutationFn: (n: string) => friendsApi.request({ username: n }),
    onSuccess: () => { setName(''); setNotice({ ok: true, text: FRIENDS_TEXT.sent }); void qc.invalidateQueries({ queryKey: key }) },
    onError: (e) => setNotice({ ok: false, text: friendError(e) }),
  })
  const act = useMutation({
    mutationFn: (v: { id: string; action: FriendAction }) => friendsApi.act(v.id, v.action),
    onSuccess: (p) => { setActionError(null); store(p) },
    onError: (e) => setActionError(friendError(e)),
  })
  const settings = useMutation({
    mutationFn: (patch: FriendSettings) => friendsApi.settings(patch),
    onSuccess: (p) => { setActionError(null); store(p) },
    onError: (e) => setActionError(friendError(e)),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (n === '' || add.isPending) return
    setNotice(null)
    add.mutate(n)
  }

  const ask = (p: FriendPerson, action: 'Remove' | 'Block') => {
    setMenuFor(null)
    setConfirm({
      text: action === 'Remove' ? FRIENDS_TEXT.confirmRemove(p.username) : FRIENDS_TEXT.confirmBlock(p.username),
      safe: FRIENDS_TEXT.cancel,
      danger: action === 'Remove' ? FRIENDS_TEXT.remove : FRIENDS_TEXT.block,
      run: () => act.mutate({ id: p.user_id, action }),
    })
  }

  const link = page.data ? publicUrl(`/friend/${page.data.code}`) : ''
  const share = async () => {
    if (typeof navigator.share === 'function') {
      try { await navigator.share({ title: FRIENDS_TEXT.title, text: FRIENDS_TEXT.shareText, url: link }); return } catch { /* cancelled: fall back to copy */ }
    }
    await copy(link)
  }

  let body
  if (page.isError) {
    body = <ErrorBlock text={friendError(page.error)} onRetry={() => void page.refetch()} />
  } else if (!page.data) {
    body = <GreyRows count={3} />
  } else {
    const d = page.data
    body = (
      <div className="flex flex-col gap-5 p-4 w-full max-w-xl mx-auto overflow-y-auto">
        <form onSubmit={submit} className="flex flex-col gap-2">
          <SectionTitle>{FRIENDS_TEXT.addTitle}</SectionTitle>
          <div className="flex gap-2">
            <input
              data-testid="add-name" value={name} onChange={(e) => setName(e.target.value)}
              placeholder={FRIENDS_TEXT.addPlaceholder} aria-label={FRIENDS_TEXT.addPlaceholder}
              maxLength={40} autoCapitalize="none" autoCorrect="off" spellCheck={false}
              className="flex-1 min-w-0 rounded-lg px-3" style={{ minHeight: 48, background: '#1a1a1a', border: '1px solid #333', color: '#e4e4e7', fontSize: 16 }}
            />
            <button
              type="submit" data-testid="add-submit" disabled={add.isPending || name.trim() === ''}
              className="px-5 rounded-lg" style={{ minHeight: 48, background: '#22c55e', color: '#fff', fontWeight: 600, opacity: add.isPending || name.trim() === '' ? 0.5 : 1 }}
            >
              {FRIENDS_TEXT.addButton}
            </button>
          </div>
          {notice && <p role={notice.ok ? 'status' : 'alert'} data-testid="add-notice" style={{ fontSize: 13, color: notice.ok ? '#22c55e' : '#f87171' }}>{notice.text}</p>}
        </form>

        {actionError && <p role="alert" data-testid="action-error" style={{ fontSize: 13, color: '#f87171' }}>{actionError}</p>}

        {d.requests.length > 0 && (
          <section className="flex flex-col gap-2" data-testid="requests">
            <SectionTitle>{FRIENDS_TEXT.requests}</SectionTitle>
            {d.requests.map((p) => (
              <div key={p.user_id} data-testid="request-row" className="flex items-center gap-3 rounded-xl px-3" style={ROW_STYLE}>
                <Face id={p.user_id} />
                <span className="flex-1 min-w-0 truncate" style={{ fontSize: 16 }}>{p.username}</span>
                <button data-testid="accept" disabled={act.isPending} onClick={() => act.mutate({ id: p.user_id, action: 'Accept' })} className={SMALL_BTN} style={{ minHeight: 44, background: '#22c55e', color: '#fff', fontWeight: 600 }}>{FRIENDS_TEXT.accept}</button>
                <button data-testid="decline" disabled={act.isPending} onClick={() => act.mutate({ id: p.user_id, action: 'Decline' })} className={SMALL_BTN} style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}>{FRIENDS_TEXT.decline}</button>
              </div>
            ))}
          </section>
        )}

        <section className="flex flex-col gap-2" data-testid="friends-list">
          <SectionTitle>{FRIENDS_TEXT.friends}</SectionTitle>
          {d.friends.length === 0 && <p data-testid="friends-empty" style={{ color: '#a1a1aa', fontSize: 14 }}>{FRIENDS_TEXT.empty}</p>}
          {d.friends.map((f) => (
            <div key={f.person.user_id} className="flex flex-col gap-1">
              <div data-testid="friend-row" className="flex items-center gap-3 rounded-xl px-3" style={ROW_STYLE}>
                <Face id={f.person.user_id} />
                <div className="flex-1 min-w-0">
                  <p className="truncate" style={{ fontSize: 16 }}>{f.person.username}</p>
                  <p data-testid="friend-status" className="flex items-center gap-1" style={{ fontSize: 12, color: '#a1a1aa' }}>
                    <span aria-hidden className="inline-block rounded-full" style={{ width: 8, height: 8, background: STATUS_COLOR[f.status] }} />
                    {STATUS_TEXT[f.status]}
                  </p>
                </div>
                <button
                  data-testid="friend-menu" aria-label={`${FRIENDS_TEXT.more} ${f.person.username}`} aria-expanded={menuFor === f.person.user_id}
                  onClick={() => setMenuFor(menuFor === f.person.user_id ? null : f.person.user_id)}
                  className="w-11 h-11 rounded-lg text-xl" style={{ color: '#a1a1aa' }}
                >
                  ⋯
                </button>
              </div>
              {menuFor === f.person.user_id && (
                <div className="flex gap-2 justify-end">
                  <button data-testid="friend-remove" onClick={() => ask(f.person, 'Remove')} className={SMALL_BTN} style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}>{FRIENDS_TEXT.remove}</button>
                  <button data-testid="friend-block" onClick={() => ask(f.person, 'Block')} className={SMALL_BTN} style={{ minHeight: 44, background: '#222', border: '1px solid #333', color: '#f87171' }}>{FRIENDS_TEXT.block}</button>
                </div>
              )}
            </div>
          ))}
        </section>

        <section className="flex flex-col gap-2" data-testid="my-link">
          <SectionTitle>{FRIENDS_TEXT.myLink}</SectionTitle>
          <p data-testid="link-text" className="rounded-xl px-3 py-2 break-all select-all" style={{ ...ROW_STYLE, minHeight: 0, fontSize: 13, color: '#a1a1aa' }}>{link}</p>
          <div className="flex gap-2">
            <button data-testid="share-link" onClick={() => void share()} className="flex-1 rounded-lg" style={{ minHeight: 44, background: '#22c55e', color: '#fff', fontWeight: 600 }}>
              {copyStatus === 'copied' ? FRIENDS_TEXT.copied : copyStatus === 'manual' ? FRIENDS_TEXT.copyManual : FRIENDS_TEXT.share}
            </button>
            <button
              data-testid="reset-link" onClick={() => setConfirm({ text: FRIENDS_TEXT.confirmReset, safe: FRIENDS_TEXT.cancel, danger: FRIENDS_TEXT.reset, run: () => settings.mutate({ reset_code: true }) })}
              className="px-4 rounded-lg" style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}
            >
              {FRIENDS_TEXT.reset}
            </button>
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <SectionTitle>{FRIENDS_TEXT.privacy}</SectionTitle>
          <Toggle testId="appear-offline" label={FRIENDS_TEXT.appearOffline} on={d.appear_offline} onChange={(v) => settings.mutate({ appear_offline: v })} />
          <Toggle testId="allow-invites" label={FRIENDS_TEXT.allowInvites} on={d.allow_invites} onChange={(v) => settings.mutate({ allow_invites: v })} />
        </section>

        {d.blocked.length > 0 && (
          <section className="flex flex-col gap-2" data-testid="blocked">
            <SectionTitle>{FRIENDS_TEXT.blocked}</SectionTitle>
            {d.blocked.map((p) => (
              <div key={p.user_id} data-testid="blocked-row" className="flex items-center gap-3 rounded-xl px-3" style={ROW_STYLE}>
                <Face id={p.user_id} />
                <span className="flex-1 min-w-0 truncate" style={{ fontSize: 16 }}>{p.username}</span>
                <button data-testid="unblock" disabled={act.isPending} onClick={() => act.mutate({ id: p.user_id, action: 'Unblock' })} className={SMALL_BTN} style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}>{FRIENDS_TEXT.unblock}</button>
              </div>
            ))}
          </section>
        )}
      </div>
    )
  }

  return (
    <ClubPageShell testId="friends-screen">
      <ClubHeader title={FRIENDS_TEXT.title} onBack={() => navigate('/')} />
      <div className="flex-1 min-h-0 overflow-y-auto">{body}</div>
      <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />
    </ClubPageShell>
  )
}
