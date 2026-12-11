import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CLUB_TEXT, CODE_NOT_FOUND, clubName } from '../../config/clubText'
import { clubsApi } from '../../lib/clubsApi'
import { clubKeys, useKeyUserId } from './clubKeys'
import { normalizeClubCode } from '../../lib/clubCode'
import type { ClubCard } from '../../types/generated/ClubCard'
import type { ClubSettings } from '../../types/generated/ClubSettings'
import { ClubHeader, ClubIdentity, ClubPageShell, ErrorBlock, GreyRows, PrimaryButton, errorSentence } from './clubUi'
import { ClubSettingsSheet } from './ClubSettingsSheet'

function MyClubRow({ card, onOpen }: { card: ClubCard; onOpen: () => void }) {
  return (
    <button
      data-testid="my-club-row" onClick={onOpen}
      className="w-full flex items-center justify-between gap-3 rounded-xl px-3 text-left"
      style={{ minHeight: 64, background: '#1a1a1a', border: '1px solid #2a2a2a' }}
    >
      <ClubIdentity card={card} detail={CLUB_TEXT.members(card.members)} />
      <span style={{ fontSize: 12, color: card.mine === 'Owner' ? '#eab308' : '#a1a1aa' }}>
        {card.mine === 'Owner' ? CLUB_TEXT.owner : CLUB_TEXT.member}
      </span>
    </button>
  )
}

function FindRow({ card, busy, error, onJoin, onWithdraw }: { card: ClubCard; busy: boolean; error: string | null; onJoin: () => void; onWithdraw: () => void }) {
  const asked = card.mine === 'Asked'
  return (
    <div className="flex flex-col gap-1">
    <div
      data-testid="find-club-row"
      className="flex items-center justify-between gap-3 rounded-xl px-3"
      style={{ minHeight: 64, background: '#1a1a1a', border: '1px solid #2a2a2a' }}
    >
      <ClubIdentity card={card} detail={`${CLUB_TEXT.byOwner(card.owner_name)} · ${CLUB_TEXT.members(card.members)}`} />
      {asked ? (
        <span className="flex items-center gap-2 shrink-0">
          <span style={{ fontSize: 13, color: '#a1a1aa' }}>{CLUB_TEXT.asked}</span>
          <button onClick={onWithdraw} disabled={busy} className="px-2 rounded-lg underline" style={{ minHeight: 44, fontSize: 12, color: '#a1a1aa' }}>
            {CLUB_TEXT.withdraw}
          </button>
        </span>
      ) : (
        <button
          onClick={onJoin} disabled={busy}
          className="px-4 rounded-lg shrink-0"
          style={{ minHeight: 44, background: '#22c55e', color: '#fff', fontWeight: 600, opacity: busy ? 0.5 : 1 }}
        >
          {card.join_mode === 'Request' ? CLUB_TEXT.ask : CLUB_TEXT.join}
        </button>
      )}
    </div>
    {error && <p role="alert" data-testid="find-row-error" className="px-1" style={{ color: '#f87171', fontSize: 13 }}>{error}</p>}
    </div>
  )
}

/** `/clubs`: my clubs, open clubs to join or ask, a code field and the Create sheet. */
export default function ClubsScreen() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const uid = useKeyUserId()
  const listKey = clubKeys.list(uid)
  const [creating, setCreating] = useState(false)
  const [code, setCode] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [askedOnce, setAskedOnce] = useState(false)
  const [rowError, setRowError] = useState<{ id: string; text: string } | null>(null)
  const [search, setSearch] = useState('')

  const list = useQuery({ queryKey: listKey, queryFn: clubsApi.list, retry: 1, retryDelay: 250 })

  const join = useMutation({
    mutationFn: (card: ClubCard) => clubsApi.join(card.id),
    onSuccess: (reply, card) => {
      void qc.invalidateQueries({ queryKey: listKey })
      if (reply.status === 'Joined') navigate(`/clubs/${card.id}`)
      else setAskedOnce(true)
    },
    onError: (e, card) => setRowError({ id: card.id, text: errorSentence(e) }),
  })

  const withdraw = useMutation({
    mutationFn: (card: ClubCard) => clubsApi.withdraw(card.id),
    onSuccess: () => { setAskedOnce(false); void qc.invalidateQueries({ queryKey: listKey }) },
    onError: (e, card) => setRowError({ id: card.id, text: errorSentence(e) }),
  })

  const create = async (settings: ClubSettings) => {
    const { id } = await clubsApi.create(settings)
    void qc.invalidateQueries({ queryKey: listKey })
    navigate(`/clubs/${id}`)
  }

  const openCode = () => {
    const c = normalizeClubCode(code)
    if (!c) { setNotice(CODE_NOT_FOUND); return }
    navigate(`/club/join/${c}`)
  }

  const data = list.data
  const words = search.toLowerCase().split(/\s+/).filter((w) => w !== '')
  const shown = (data?.public ?? []).filter((c) => words.every((w) => clubName(c).toLowerCase().includes(w)))
  const empty = data !== undefined && data.mine.length === 0 && data.public.length === 0

  return (
    <ClubPageShell testId="clubs-screen">
      <ClubHeader title={CLUB_TEXT.clubsTitle} onBack={() => navigate('/')} />
      <div className="flex-1 overflow-y-auto w-full max-w-xl mx-auto">
        {list.isPending && <GreyRows />}
        {list.isError && <ErrorBlock text={CLUB_TEXT.clubsLoadError} onRetry={() => void list.refetch()} />}
        {data && (
          <div className="flex flex-col gap-3 p-4">
            {empty && <p data-testid="clubs-empty" style={{ color: '#a1a1aa', fontSize: 14 }}>{CLUB_TEXT.clubsEmpty}</p>}
            {data.mine.length > 0 && (
              <>
                <h2 style={{ fontSize: 12, color: '#888', letterSpacing: 2 }}>{CLUB_TEXT.myClubs}</h2>
                {data.mine.map((c) => <MyClubRow key={c.id} card={c} onOpen={() => navigate(`/clubs/${c.id}`)} />)}
              </>
            )}
            {!empty && (
              <h2 className="mt-2" style={{ fontSize: 12, color: '#888', letterSpacing: 2 }}>{CLUB_TEXT.findClub}</h2>
            )}
            {data.public.length > 0 && (
              <input
                data-testid="club-search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label={CLUB_TEXT.searchPlaceholder}
                placeholder={CLUB_TEXT.searchPlaceholder} autoComplete="off" className="rounded-lg px-3"
                style={{ minHeight: 44, background: '#1a1a1a', border: '1px solid #333', color: '#e4e4e7' }}
              />
            )}
            {data.public.length > 0 && shown.length === 0 && (
              <p data-testid="search-none" style={{ color: '#a1a1aa', fontSize: 14 }}>{CLUB_TEXT.searchNone}</p>
            )}
            {!empty && data.public.length === 0 && (
              <p data-testid="find-empty" style={{ color: '#a1a1aa', fontSize: 14 }}>{CLUB_TEXT.findEmpty}</p>
            )}
            {shown.map((c) => (
              <FindRow
                key={c.id} card={c} busy={join.isPending || withdraw.isPending} error={rowError?.id === c.id ? rowError.text : null}
                onJoin={() => { setNotice(null); setRowError(null); join.mutate(c) }}
                onWithdraw={() => { setNotice(null); setRowError(null); withdraw.mutate(c) }}
              />
            ))}
            {askedOnce && <p style={{ fontSize: 12, color: '#a1a1aa' }}>{CLUB_TEXT.askHint}</p>}

            <div className="mt-2 flex flex-col gap-2">
              <label htmlFor="club-code" style={{ fontSize: 12, color: '#a1a1aa' }}>{CLUB_TEXT.haveCode}</label>
              <div className="flex gap-2">
                <input
                  id="club-code" data-testid="club-code-input" value={code}
                  onChange={(e) => { setCode(e.target.value); setNotice(null) }}
                  onKeyDown={(e) => { if (e.key === 'Enter') openCode() }}
                  placeholder={CLUB_TEXT.codePlaceholder} maxLength={12} autoCapitalize="characters" autoComplete="off"
                  className="flex-1 min-w-0 rounded-lg px-3"
                  style={{ minHeight: 44, background: '#1a1a1a', border: '1px solid #333', color: '#e4e4e7', letterSpacing: 2, textTransform: 'uppercase' }}
                />
                <button
                  data-testid="club-code-open" onClick={openCode} disabled={code.trim() === ''}
                  className="px-5 rounded-lg"
                  style={{ minHeight: 44, background: '#222', border: '1px solid #333', opacity: code.trim() === '' ? 0.5 : 1 }}
                >
                  {CLUB_TEXT.open}
                </button>
              </div>
            </div>
            {notice && <p role="alert" data-testid="clubs-notice" style={{ color: '#f87171', fontSize: 13 }}>{notice}</p>}
          </div>
        )}
      </div>
      <div className="p-3 shrink-0 w-full max-w-xl mx-auto" style={{ borderTop: '1px solid #222' }}>
        <PrimaryButton testId="create-club" onClick={() => setCreating(true)}>{CLUB_TEXT.createClub}</PrimaryButton>
      </div>
      <ClubSettingsSheet open={creating} onOpenChange={setCreating} onSubmit={create} />
    </ClubPageShell>
  )
}

