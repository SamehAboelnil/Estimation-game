import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FRIENDS_TEXT } from '../../config/friendsText'
import { friendsApi } from '../../lib/friendsApi'
import { friendKeys, useFriendsUserId } from './friendKeys'

/**
 * "Add friend" beside a human at the final standings (FRIENDS1 F3). Hidden for people who are already friends;
 * after a tap it says "Request sent". The server decides what a request does; nothing more is learned here.
 */
export function AddFriendButton({ userId }: { userId: string }) {
  const uid = useFriendsUserId()
  const page = useQuery({ queryKey: friendKeys.page(uid), queryFn: friendsApi.page, enabled: uid !== '', retry: false, staleTime: 30_000 })
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle')
  if (uid === '' || userId === uid || page.data?.friends.some((f) => f.person.user_id === userId)) return null
  if (state === 'sent') return <span data-testid="add-friend-sent" style={{ fontSize: 11, color: '#22c55e' }}>{FRIENDS_TEXT.requestSent}</span>
  return (
    <button
      data-testid="add-friend" disabled={state === 'busy'}
      onClick={() => { setState('busy'); friendsApi.request({ user_id: userId }).then(() => setState('sent')).catch(() => setState('idle')) }}
      className="px-2 rounded-lg shrink-0" style={{ minHeight: 44, background: '#222', border: '1px solid #444', color: '#e4e4e7', fontSize: 12 }}
    >
      {FRIENDS_TEXT.addFriend}
    </button>
  )
}
