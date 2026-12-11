import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FRIENDS_TEXT } from '../../config/friendsText'
import { avatarUrl } from '../../lib/avatars'
import { friendsApi } from '../../lib/friendsApi'
import { InviteButton } from '../InviteButton'
import { friendKeys, useFriendsUserId } from './friendKeys'
import { friendError } from './friendUi'

const REFRESH_MS = 15_000

/**
 * The waiting room's one Invite button (FRIENDS1 F3): friends who are online and free are listed first, each with
 * an Invite button (then "Invited"); the share options stay below. With nobody to list it behaves as before.
 */
export function RoomInviteButton({ roomId, message, url }: { roomId: string; message: string; url: string }) {
  const uid = useFriendsUserId()
  const page = useQuery({ queryKey: friendKeys.page(uid), queryFn: friendsApi.page, enabled: uid !== '', retry: false, refetchInterval: REFRESH_MS })
  const [invited, setInvited] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const free = page.data?.friends.filter((f) => f.can_invite || invited.has(f.person.user_id)) ?? []

  const send = async (userId: string) => {
    setError(null)
    try {
      await friendsApi.invite(roomId, userId)
      setInvited((s) => new Set(s).add(userId))
    } catch (e) {
      setError(friendError(e))
    }
  }

  const list = free.length === 0 ? null : (
    <div data-testid="invite-friends" className="flex flex-col gap-1 w-full">
      <p style={{ fontSize: 11, color: '#a1a1aa', letterSpacing: 1, textTransform: 'uppercase' }}>{FRIENDS_TEXT.inviteFriends}</p>
      {free.map((f) => {
        const done = invited.has(f.person.user_id)
        return (
          <div key={f.person.user_id} data-testid="invite-friend-row" className="flex items-center gap-2 rounded-lg px-2" style={{ minHeight: 48, background: '#222', border: '1px solid #333' }}>
            <img src={avatarUrl(f.person.avatar)} alt="" width={32} height={32} className="rounded-full shrink-0" style={{ width: 32, height: 32 }} />
            <span className="flex-1 min-w-0 truncate text-left" style={{ fontSize: 14, color: '#e4e4e7' }}>{f.person.username}</span>
            <button
              data-testid="invite-friend" disabled={done} onClick={() => void send(f.person.user_id)}
              className="px-3 rounded-lg" style={{ minHeight: 44, background: done ? '#27272a' : '#22c55e', color: done ? '#a1a1aa' : '#fff', fontWeight: 600 }}
            >
              {done ? FRIENDS_TEXT.invited : FRIENDS_TEXT.inviteSend}
            </button>
          </div>
        )
      })}
      {error && <p role="alert" data-testid="invite-friend-error" style={{ fontSize: 12, color: '#f87171' }}>{error}</p>}
    </div>
  )
  return <InviteButton message={message} url={url} top={list} preferMenu={list !== null} />
}
