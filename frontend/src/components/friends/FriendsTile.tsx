import { useQuery } from '@tanstack/react-query'
import { UserPlus } from 'lucide-react'
import { FRIENDS_TEXT } from '../../config/friendsText'
import { friendsApi } from '../../lib/friendsApi'
import { friendKeys, useFriendsUserId } from './friendKeys'

/** Home tile: "Friends" with a count dot when requests wait. Opens the Friends page. */
export function FriendsTile({ onOpen }: { onOpen: () => void }) {
  const uid = useFriendsUserId()
  const page = useQuery({ queryKey: friendKeys.page(uid), queryFn: friendsApi.page, retry: false, staleTime: 30_000 })
  const waiting = page.data?.requests.length ?? 0
  return (
    <button
      data-testid="friends-tile" onClick={onOpen}
      className="relative w-full rounded-xl py-3 px-2 flex items-center justify-center gap-3"
      style={{ background: '#1a1a1a', border: '1px solid #333', cursor: 'pointer' }}
    >
      <UserPlus className="w-7 h-7 shrink-0" style={{ color: '#38bdf8' }} />
      <div className="text-left">
        <p style={{ fontSize: 17, fontFamily: 'var(--font-display)' }}>{FRIENDS_TEXT.title}</p>
        {waiting > 0 && <p data-testid="friends-tile-line" style={{ fontSize: 12, color: '#a1a1aa' }}>{FRIENDS_TEXT.tileSubtitle(waiting)}</p>}
      </div>
      {waiting > 0 && (
        <span
          data-testid="friends-dot" role="img" aria-label={FRIENDS_TEXT.tileDot(waiting)}
          className="absolute rounded-full flex items-center justify-center"
          style={{ top: 6, right: 8, minWidth: 20, height: 20, padding: '0 5px', background: '#ef4444', color: '#fff', fontSize: 12, fontWeight: 700 }}
        >
          {waiting}
        </span>
      )}
    </button>
  )
}
