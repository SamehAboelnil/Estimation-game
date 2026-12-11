import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { WEEKLY_TEXT, endsInAmount, formatPoints, rankLabel } from '../../config/weeklyText'
import { ApiError } from '../../lib/api'
import { avatarUrl } from '../../lib/avatars'
import { weeklyApi } from '../../lib/weeklyApi'
import { useAuthStore } from '../../store/authStore'
import { useRoomStore, waitForPendingLeave } from '../../store/roomStore'
import type { BoardRow } from '../../types/generated/BoardRow'
import { ClubHeader, ClubPageShell, ErrorBlock, GreyRows, PrimaryButton } from '../clubs/clubUi'

/** Refetch period while the screen is open. */
export const WEEKLY_REFETCH_MS = 60_000

/** Query key of the weekly page; carries the user id so accounts never share a cache. */
export const weeklyKey = (userId: string) => ['weekly', userId] as const

const TOP_SHOWN = 20

function Row({ row, mine, tied }: { row: BoardRow; mine: boolean; tied: boolean }) {
  return (
    <tr data-testid="weekly-row" data-me={mine} style={{ background: mine ? 'rgba(34,197,94,0.15)' : undefined }}>
      <td className="py-3 pl-2" style={{ width: 40 }}>{rankLabel(row.rank, tied)}</td>
      <td className="truncate" style={{ maxWidth: 160, fontWeight: mine ? 700 : 400 }}>
        <img data-testid="weekly-avatar" src={avatarUrl(row.avatar)} alt="" width={28} height={28} className="inline-block rounded-md align-middle mr-2" style={{ width: 28, height: 28 }} />
        {mine ? WEEKLY_TEXT.you : row.username}
      </td>
      <td className="text-right pr-2">{formatPoints(row.points)}</td>
    </tr>
  )
}

/** `/weekly`: when it ends, my points, Play, the top 20 and last week's champion. */
export default function WeeklyScreen() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const meId = useAuthStore((s) => s.user?.id)
  const key = weeklyKey(meId ?? '')

  const query = useQuery({
    queryKey: key,
    queryFn: weeklyApi.get,
    refetchInterval: WEEKLY_REFETCH_MS,
    retry: 1,
    retryDelay: 250,
  })

  const play = useMutation({
    // A game just left must be left on the server before Play can return it again.
    mutationFn: async () => { await waitForPendingLeave(); return weeklyApi.play() },
    onSuccess: ({ room_id }) => {
      void qc.invalidateQueries({ queryKey: key })
      useRoomStore.getState().enterRoom(room_id, { weekly: true })
      navigate('/game')
    },
  })

  const page = query.data
  const ends = page ? endsInAmount(page.ends_at) : null
  const me = page?.me ?? null
  const meInTop = me !== null && (page?.top.some((r) => r.user_id === me.user_id) ?? false)
  const top = page?.top.slice(0, TOP_SHOWN) ?? []
  // Rows that share a rank (the server gives equal rank to equal players) are shown as T-n; `me` may sit below the list.
  const isTied = (r: BoardRow) => (page?.top ?? []).concat(me && !meInTop ? [me] : []).filter((o) => o.rank === r.rank).length > 1
  const playError = play.error instanceof ApiError
    ? (WEEKLY_TEXT.errors[play.error.code] ?? WEEKLY_TEXT.playError)
    : play.error ? WEEKLY_TEXT.playError : null

  return (
    <ClubPageShell testId="weekly-screen">
      <ClubHeader title={WEEKLY_TEXT.title} onBack={() => navigate('/')} />
      <div className="flex-1 overflow-y-auto w-full max-w-xl mx-auto">
        {query.isPending && <GreyRows />}
        {!page && query.isError && <ErrorBlock text={WEEKLY_TEXT.loadError} onRetry={() => void query.refetch()} />}
        {page && (
          <div className="flex flex-col gap-3 p-4">
            <p data-testid="weekly-ends" style={{ fontSize: 15, color: '#eab308' }}>
              {ends ? WEEKLY_TEXT.endsIn(ends) : WEEKLY_TEXT.ended}
            </p>
            <p data-testid="weekly-you" style={{ fontSize: 15 }}>
              {me ? WEEKLY_TEXT.youLine(me.rank, formatPoints(me.points), me.games) : WEEKLY_TEXT.notPlayed}
            </p>

            <PrimaryButton testId="weekly-play" onClick={() => play.mutate()} disabled={play.isPending}>
              {play.isPending ? WEEKLY_TEXT.starting : page.running ? WEEKLY_TEXT.continue : WEEKLY_TEXT.play}
            </PrimaryButton>
            {playError && <p role="alert" data-testid="weekly-play-error" style={{ color: '#f87171', fontSize: 13 }}>{playError}</p>}
            <div className="flex flex-col gap-1" style={{ fontSize: 12, color: '#a1a1aa' }}>
              <p>{WEEKLY_TEXT.playAlone}</p>
              <p>{WEEKLY_TEXT.rules}</p>
              <p data-testid="weekly-notes">{WEEKLY_TEXT.leaveNote} {WEEKLY_TEXT.awayNote}</p>
            </div>

            <h2 className="mt-2" style={{ fontSize: 12, color: '#888', letterSpacing: 2 }}>{WEEKLY_TEXT.top}</h2>
            {top.length === 0 ? (
              <p data-testid="weekly-empty" style={{ color: '#a1a1aa', fontSize: 14 }}>{WEEKLY_TEXT.empty}</p>
            ) : (
              <table className="w-full" style={{ fontSize: 14 }}>
                <tbody>
                  {top.map((r) => <Row key={r.user_id} row={r} mine={r.user_id === meId} tied={isTied(r)} />)}
                  {me && !meInTop && (
                    <>
                      <tr data-testid="weekly-gap"><td colSpan={3} className="py-1 pl-2" style={{ color: '#71717a' }}>{WEEKLY_TEXT.gap}</td></tr>
                      <Row row={me} mine tied={isTied(me)} />
                    </>
                  )}
                </tbody>
              </table>
            )}

            {page.champions.length > 0 && (
              <p data-testid="weekly-champion" className="mt-2" style={{ fontSize: 14, color: '#eab308' }}>
                {WEEKLY_TEXT.champion(page.champions)}
              </p>
            )}
          </div>
        )}
      </div>
    </ClubPageShell>
  )
}
