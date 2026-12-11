import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { FRIENDS_TEXT } from '../../config/friendsText'
import { friendsApi } from '../../lib/friendsApi'
import { useFriendsPulse } from '../../hooks/useFriendsPulse'
import { useAuthStore } from '../../store/authStore'
import { useRoomStore } from '../../store/roomStore'
import { useTableStore } from '../../store/tableStore'
import { friendKeys } from './friendKeys'

/** Pages where the banner stays away: the live table and the offline game. */
const HIDDEN_ON = ['/game', '/offline']

/**
 * App-wide invite banner (FRIENDS1 F2): one invite at a time, "Layla invites you", Join / Not now.
 * Mounted once inside the router; it also runs the pulse. Join that fails (full, started, gone) says
 * "This table is no longer open" and drops the invite.
 */
export function InviteBanner() {
  const pulse = useFriendsPulse()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const joinByRoomId = useRoomStore((s) => s.joinByRoomId)
  const reset = useRoomStore((s) => s.reset)
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [closed, setClosed] = useState(false)

  // Another account signing in starts clean.
  const userId = user?.id ?? ''
  useEffect(() => { setGone(new Set()); setClosed(false); setBusy(false) }, [userId])

  const invite = pulse?.invites.find((i) => !gone.has(i.room_id))
  if (!user || HIDDEN_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null
  if (!invite && !closed) return null

  const hide = (roomId: string) => setGone((g) => new Set(g).add(roomId))
  const drop = () => { void qc.invalidateQueries({ queryKey: friendKeys.pulse(user.id) }) }

  const onJoin = async () => {
    if (!invite || busy) return
    setBusy(true)
    // Only a join that began from nothing may clean up: a table the player already holds (Back out of a running game) stays rememberable.
    const hadRoom = useTableStore.getState().transport !== null || useRoomStore.getState().roomId !== null
    try {
      await joinByRoomId(invite.room_id, user.username)
      hide(invite.room_id)
      navigate('/game')
    } catch {
      if (!hadRoom) reset()
      hide(invite.room_id)
      setClosed(true)
    } finally {
      setBusy(false)
    }
  }
  const onNotNow = () => {
    if (!invite) return
    hide(invite.room_id)
    void friendsApi.notNow(invite.room_id).catch(() => undefined).then(drop)
  }

  return (
    <div
      role="status" data-testid="invite-banner"
      className="fixed left-0 right-0 bottom-0 flex justify-center px-3 pb-2 pointer-events-none"
      style={{ zIndex: 90, paddingBottom: 'calc(8px + env(safe-area-inset-bottom))' }}
    >
      <div
        className="pointer-events-auto w-full flex items-center gap-2 rounded-xl px-3 py-2"
        style={{ maxWidth: 480, background: '#1c1c1f', border: '1px solid #3f3f46', color: '#f4f4f5', boxShadow: '0 6px 24px rgba(0,0,0,0.5)' }}
      >
        {closed && !invite ? (
          <>
            <span data-testid="invite-closed" className="flex-1" style={{ fontSize: 14 }}>{FRIENDS_TEXT.tableClosed}</span>
            <button data-testid="invite-dismiss" onClick={() => setClosed(false)} className="px-3 rounded-lg" style={{ minHeight: 44, background: '#27272a', border: '1px solid #3f3f46' }}>OK</button>
          </>
        ) : invite ? (
          <>
            <span data-testid="invite-text" className="flex-1 min-w-0 truncate" style={{ fontSize: 14 }}>{FRIENDS_TEXT.invitesYou(invite.from.username)}</span>
            <button data-testid="invite-join" onClick={() => void onJoin()} disabled={busy} className="px-4 rounded-lg" style={{ minHeight: 44, background: '#22c55e', color: '#fff', fontWeight: 600, opacity: busy ? 0.6 : 1 }}>
              {busy ? FRIENDS_TEXT.joining : FRIENDS_TEXT.join}
            </button>
            <button data-testid="invite-not-now" onClick={onNotNow} disabled={busy} className="px-3 rounded-lg" style={{ minHeight: 44, background: '#27272a', border: '1px solid #3f3f46' }}>{FRIENDS_TEXT.notNow}</button>
          </>
        ) : null}
      </div>
    </div>
  )
}
