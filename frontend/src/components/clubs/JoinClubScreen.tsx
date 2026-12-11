import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../../lib/api'
import { clubsApi } from '../../lib/clubsApi'
import { CLUB_TEXT, CODE_NOT_FOUND } from '../../config/clubText'
import { normalizeClubCode } from '../../lib/clubCode'
import { ClubHeader, ClubIdentity, ClubPageShell, ErrorBlock, PrimaryButton, errorSentence } from './clubUi'
import { clubKeys, useKeyUserId } from './clubKeys'

/** `/club/join/:code`: emblem, name, member count and one Join button. */
export default function JoinClubScreen() {
  const { code: raw = '' } = useParams<{ code: string }>()
  const code = normalizeClubCode(raw)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const uid = useKeyUserId()

  const card = useQuery({
    queryKey: clubKeys.card(uid, code),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: () => clubsApi.cardByCode(code),
    enabled: code !== '',
    retry: (n, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && n < 1,
    retryDelay: 250,
  })

  const join = useMutation({
    mutationFn: () => clubsApi.joinByCode(code),
    onSuccess: ({ id }) => {
      void qc.invalidateQueries({ queryKey: clubKeys.list(uid) })
      navigate(`/clubs/${id}`, { replace: true })
    },
  })

  const withdraw = useMutation({
    mutationFn: () => clubsApi.withdraw(card.data?.id ?? ''),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: clubKeys.card(uid, code) }); void qc.invalidateQueries({ queryKey: clubKeys.list(uid) }) },
  })

  // Already a member: go straight to the club.
  const mine = card.data?.mine
  const memberOf = card.data !== undefined && (mine === 'Owner' || mine === 'Member') ? card.data.id : null
  useEffect(() => {
    if (memberOf) navigate(`/clubs/${memberOf}`, { replace: true })
  }, [memberOf, navigate])

  let body
  if (code === '' || (card.error instanceof ApiError && card.error.status === 404)) {
    body = <p role="alert" data-testid="join-not-found" className="p-6 text-center" style={{ color: '#f87171' }}>{CODE_NOT_FOUND}</p>
  } else if (card.isError) {
    body = <ErrorBlock text={errorSentence(card.error)} onRetry={() => void card.refetch()} />
  } else if (!card.data) {
    body = <p data-testid="join-loading" className="p-6 text-center" style={{ color: '#a1a1aa' }}>{CLUB_TEXT.lookingForClub}</p>
  } else {
    const c = card.data
    body = (
      <div className="flex flex-col items-center gap-6 p-6 w-full max-w-xl mx-auto">
        <ClubIdentity card={c} detail={`${CLUB_TEXT.byOwner(c.owner_name)} · ${CLUB_TEXT.members(c.members)}`} />
        {join.isError && <p role="alert" data-testid="join-error" style={{ color: '#f87171', fontSize: 13 }}>{errorSentence(join.error)}</p>}
        {withdraw.isError && <p role="alert" data-testid="withdraw-error" style={{ color: '#f87171', fontSize: 13 }}>{errorSentence(withdraw.error)}</p>}
        <div className="w-full max-w-sm">
          {mine !== 'Asked' && (
            <PrimaryButton testId="join-club" onClick={() => join.mutate()} disabled={join.isPending}>{CLUB_TEXT.joinClub}</PrimaryButton>
          )}
          {mine === 'Asked' && (
            <div className="flex flex-col items-center gap-1" style={{ color: '#a1a1aa' }}>
              <span data-testid="asked-line">{CLUB_TEXT.asked} - {CLUB_TEXT.askedHint}</span>
              <button data-testid="withdraw" onClick={() => withdraw.mutate()} disabled={withdraw.isPending} className="px-3 underline" style={{ minHeight: 44, fontSize: 13 }}>
                {CLUB_TEXT.withdraw}
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <ClubPageShell testId="join-club-screen">
      <ClubHeader title={CLUB_TEXT.clubsTitle} onBack={() => navigate('/clubs')} />
      {body}
    </ClubPageShell>
  )
}
