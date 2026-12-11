import { useEffect, useRef } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FRIENDS_TEXT } from '../../config/friendsText'
import { friendsApi } from '../../lib/friendsApi'
import { ApiError } from '../../lib/api'
import { ClubHeader, ClubPageShell } from '../clubs/clubUi'
import { friendKeys, useFriendsUserId } from './friendKeys'
import { friendError } from './friendUi'

/** `/friend/:code`: sends one friend request for the link, then says "Request sent" or "Link not found". */
export default function FriendLinkScreen() {
  const { code = '' } = useParams<{ code: string }>()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const uid = useFriendsUserId()
  const started = useRef(false)

  const send = useMutation({
    mutationFn: () => friendsApi.request({ code }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: friendKeys.page(uid) }) },
  })

  // Once per visit (StrictMode runs effects twice in dev).
  const { mutate } = send
  useEffect(() => {
    if (started.current || code.trim() === '') return
    started.current = true
    mutate()
  }, [code, mutate])

  let body
  if (code.trim() === '' || (send.error instanceof ApiError && send.error.code === 'LINK_NOT_FOUND')) {
    body = <p role="alert" data-testid="friend-link-result" style={{ color: '#f87171' }}>{FRIENDS_TEXT.linkNotFound}</p>
  } else if (send.isError) {
    body = <p role="alert" data-testid="friend-link-result" style={{ color: '#f87171' }}>{send.error instanceof ApiError && send.error.code === 'SELF' ? FRIENDS_TEXT.linkOwn : friendError(send.error)}</p>
  } else if (send.isSuccess) {
    body = <p data-testid="friend-link-result" style={{ fontSize: 18, color: '#22c55e' }}>{FRIENDS_TEXT.sent}</p>
  } else {
    body = <p data-testid="friend-link-result" style={{ color: '#a1a1aa' }}>{FRIENDS_TEXT.linkSending}</p>
  }

  return (
    <ClubPageShell testId="friend-link-screen">
      <ClubHeader title={FRIENDS_TEXT.linkTitle} onBack={() => navigate('/')} />
      <div className="flex flex-col items-center gap-6 p-8 text-center">
        {body}
        <div className="flex gap-3">
          <button onClick={() => navigate('/')} className="px-5 rounded-lg" style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}>{FRIENDS_TEXT.linkHome}</button>
          <button data-testid="link-to-friends" onClick={() => navigate('/friends')} className="px-5 rounded-lg" style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}>{FRIENDS_TEXT.linkFriends}</button>
        </div>
      </div>
    </ClubPageShell>
  )
}
