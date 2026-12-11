import { avatarUrl } from '../../lib/avatars'
import { useState } from 'react'
import { rankLabel } from '../../config/weeklyText'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'
import { publicUrl } from '../../config/server'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CLUB_ERRORS, CLUB_TEXT, clubName } from '../../config/clubText'
import { ApiError } from '../../lib/api'
import { clubsApi } from '../../lib/clubsApi'
import { useAuthStore } from '../../store/authStore'
import type { ClubGame } from '../../types/generated/ClubGame'
import type { ClubPage } from '../../types/generated/ClubPage'
import type { ClubPerson } from '../../types/generated/ClubPerson'
import type { ClubSettings } from '../../types/generated/ClubSettings'
import type { ClubTable } from '../../types/generated/ClubTable'
import type { MemberAction } from '../../types/generated/MemberAction'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'
import { ClubHeader, ClubIdentity, ClubPageShell, ErrorBlock, GreyRows, MENU_ITEM_CLASS, MENU_STYLE, PrimaryButton, errorSentence, memberErrorSentence, menuItemStyle } from './clubUi'
import { ClubSettingsSheet } from './ClubSettingsSheet'
import { ConfirmDialog, type Confirm } from './ConfirmDialog'
import { MembersSheet } from './MembersSheet'
import { useClubRoomEntry } from './roomEntry'
import { clubKeys, useKeyUserId } from './clubKeys'

/** Refetch period of the club page while it is on screen. */
export const CLUB_REFETCH_MS = 10_000

const muted = { fontSize: 13, color: '#a1a1aa' } as const

function TablesTab({ tables, joining, onJoin, onOpen }: { tables: ClubTable[]; joining: boolean; onJoin: (t: ClubTable) => void; onOpen: (t: ClubTable) => void }) {
  if (tables.length === 0) return <p data-testid="tables-empty" className="p-4" style={muted}>{CLUB_TEXT.noTables}</p>
  return (
    <div className="flex flex-col gap-2 p-1">
      {tables.map((t) => (
        <div key={t.room_id} data-testid="table-row" className="flex items-center justify-between gap-3 rounded-xl px-3" style={{ minHeight: 64, background: '#1a1a1a', border: '1px solid #2a2a2a' }}>
          <div className="min-w-0">
            <p className="truncate" style={{ fontSize: 15 }}>{t.mine ? CLUB_TEXT.yourTable : t.players.join(', ')}</p>
            <p style={muted}>{t.status === 'Waiting' ? CLUB_TEXT.seatsFree(t.open_seats) : CLUB_TEXT.playing}</p>
          </div>
          {t.mine ? (
            <button onClick={() => onOpen(t)} className="px-4 rounded-lg" style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}>{CLUB_TEXT.openTable}</button>
          ) : t.status === 'Waiting' && t.open_seats > 0 ? (
            <button onClick={() => onJoin(t)} disabled={joining} className="px-4 rounded-lg" style={{ minHeight: 44, background: '#22c55e', color: '#fff', fontWeight: 600, opacity: joining ? 0.5 : 1 }}>{CLUB_TEXT.join}</button>
          ) : null}
        </div>
      ))}
    </div>
  )
}

function RankTab({ page, meId }: { page: ClubPage; meId: string | undefined }) {
  const H = CLUB_TEXT.rankHeader
  return (
    <div className="p-1">
      {page.rank.length > 0 && (
        <table className="w-full" style={{ fontSize: 14 }}>
          <thead>
            <tr style={{ color: '#888', fontSize: 12, textAlign: 'left' }}>
              <th className="py-2">{H.rank}</th><th>{H.name}</th><th>{H.games}</th><th>{H.points}</th><th>{H.wins}</th>
            </tr>
          </thead>
          <tbody>
            {page.rank.map((r) => (
              <tr key={r.user_id} data-testid="rank-row" data-me={r.user_id === meId} style={{ minHeight: 44, background: r.user_id === meId ? 'rgba(34,197,94,0.15)' : undefined }}>
                <td className="py-3 pl-1">{rankLabel(r.rank, r.games > 0 && page.rank.filter((o) => o.games > 0 && o.rank === r.rank).length > 1)}</td><td className="truncate max-w-[120px]"><img data-testid="member-avatar" src={avatarUrl(r.avatar)} alt="" width={28} height={28} className="inline-block rounded-md align-middle mr-2" style={{ width: 28, height: 28 }} />{r.username}</td>
                <td>{r.games}</td><td>{r.points}</td><td>{r.wins}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {page.rank.length <= 1 && <p data-testid="rank-alone" className="p-2" style={muted}>{CLUB_TEXT.rankAlone}</p>}
      <p className="p-2" style={{ fontSize: 12, color: '#71717a' }}>{CLUB_TEXT.rankRule}</p>
    </div>
  )
}

/** "Today 20:14" for today, "12 Dec 20:14" otherwise. */
export function formatWhen(iso: string, now = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
  if (d.toDateString() === now.toDateString()) return `${CLUB_TEXT.today} ${hm}`
  return `${d.getDate()} ${d.toLocaleDateString('en', { month: 'short' })} ${hm}`
}

function HistoryTab({ games }: { games: ClubGame[] }) {
  const [open, setOpen] = useState<ClubGame | null>(null)
  if (games.length === 0) return <p data-testid="history-empty" className="p-4" style={muted}>{CLUB_TEXT.historyEmpty}</p>
  return (
    <div className="flex flex-col gap-2 p-1">
      {games.map((g) => (
        <button key={g.id} data-testid="history-row" onClick={() => setOpen(g)} className="rounded-xl px-3 py-2 text-left" style={{ background: '#1a1a1a', border: '1px solid #2a2a2a', minHeight: 56 }}>
          <span className="flex justify-between" style={muted}>
            <span>{formatWhen(g.finished_at)}</span>
            {!g.ranked && <span>{CLUB_TEXT.vsBots}</span>}
          </span>
          <span className="block" style={{ fontSize: 14 }}>
            {[...g.seats].sort((a, b) => a.place - b.place).map((s, i) => (
              <span key={i} style={{ fontWeight: s.place === 1 ? 700 : 400 }}>
                {i > 0 ? ', ' : ''}{s.name} {s.score}
              </span>
            ))}
          </span>
        </button>
      ))}
      <Dialog open={open !== null} onOpenChange={(o) => { if (!o) setOpen(null) }}>
        <DialogContent data-testid="game-scores" style={{ background: '#141414', color: '#e4e4e7', border: '1px solid #333' }}>
          <DialogTitle>{CLUB_TEXT.gameTitle}</DialogTitle>
          <DialogDescription>{open ? formatWhen(open.finished_at) : ''}</DialogDescription>
          <ol className="flex flex-col gap-1">
            {open && [...open.seats].sort((a, b) => a.place - b.place).map((s, i) => (
              <li key={i} data-testid="game-score-row" className="flex justify-between" style={{ minHeight: 36, fontWeight: s.place === 1 ? 700 : 400 }}>
                <span>{s.place}. {s.name}</span><span>{s.score}</span>
              </li>
            ))}
          </ol>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** `/clubs/:id`: members only. Tabs Tables / Rank / History, members sheet, "..." menu. */
export default function ClubScreen() {
  const { id = '' } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const meId = useAuthStore((s) => s.user?.id)
  const uid = useKeyUserId()
  const pageKey = clubKeys.page(uid, id)
  const room = useClubRoomEntry()
  const [membersOpen, setMembersOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [memberNotice, setMemberNotice] = useState<string | null>(null)

  const query = useQuery({
    queryKey: pageKey,
    queryFn: () => clubsApi.page(id),
    refetchInterval: CLUB_REFETCH_MS,
    retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 1,
    retryDelay: 250,
  })
  const page = query.data

  const setPage = (p: ClubPage) => qc.setQueryData(pageKey, p)
  const fail = (e: unknown) => setNotice(errorSentence(e))
  const leftClub = () => {
    void qc.invalidateQueries({ queryKey: clubKeys.list(uid) })
    qc.removeQueries({ queryKey: pageKey })
    navigate('/clubs')
  }

  const memberAction = useMutation({
    mutationFn: (v: { p: ClubPerson; action: MemberAction }) => clubsApi.member(id, v.p.user_id, v.action),
    onSuccess: (p) => { setMemberNotice(null); setPage(p); void qc.invalidateQueries({ queryKey: clubKeys.list(uid) }) },
    onError: (e) => {
      setMemberNotice(memberErrorSentence(e))
      // 404: that person is no longer in that state (they left or someone else answered): show the current list.
      if (e instanceof ApiError && e.status === 404) void qc.invalidateQueries({ queryKey: pageKey })
    },
  })
  const leave = useMutation({ mutationFn: () => clubsApi.leave(id), onSuccess: leftClub, onError: fail })
  const del = useMutation({ mutationFn: () => clubsApi.remove(id), onSuccess: leftClub, onError: fail })
  const newCode = useMutation({
    mutationFn: () => clubsApi.patch(id, { reset_code: true }),
    onSuccess: (p) => { setNotice(null); setPage(p) },
    onError: fail,
  })
  const save = async (s: ClubSettings) => {
    setPage(await clubsApi.patch(id, { ...s }))
    void qc.invalidateQueries({ queryKey: clubKeys.list(uid) })
  }
  const start = useMutation({ mutationFn: () => room.startTable(id), onError: fail })
  const joinTable = useMutation({
    mutationFn: (t: ClubTable) => room.joinTable(t.room_id),
    onError: (e) => {
      // The table closed between the list and the tap: say so and refresh the list.
      if (e instanceof ApiError && e.status === 404 && e.code !== 'NETWORK') {
        setNotice(CLUB_ERRORS.ROOM_NOT_FOUND)
        void qc.invalidateQueries({ queryKey: pageKey })
      } else fail(e)
    },
  })

  const askPerson = (p: ClubPerson, action: MemberAction) => {
    if (action === 'remove') {
      setConfirm({ text: CLUB_TEXT.confirmRemove(p.username), safe: CLUB_TEXT.cancel, danger: CLUB_TEXT.remove, run: () => memberAction.mutate({ p, action }) })
    } else if (action === 'make_owner') {
      setConfirm({ text: CLUB_TEXT.confirmMakeOwner(p.username), safe: CLUB_TEXT.cancel, danger: CLUB_TEXT.makeOwner, run: () => memberAction.mutate({ p, action }) })
    } else {
      memberAction.mutate({ p, action })
    }
  }

  if (query.isPending) {
    return (
      <ClubPageShell testId="club-screen">
        <ClubHeader title="" onBack={() => navigate('/clubs')} />
        <GreyRows />
      </ClubPageShell>
    )
  }
  const gone = query.error instanceof ApiError && (query.error.code === 'NOT_IN_CLUB' || query.error.status === 404)
  // One failed poll keeps the cached page (and any open sheet); only a missing page or a removal replaces it.
  if (!page || gone) {
    const notIn = gone
    return (
      <ClubPageShell testId="club-screen">
        <ClubHeader title="" onBack={() => navigate('/clubs')} />
        {notIn ? (
          <div data-testid="not-in-club" className="flex flex-col items-center gap-4 p-6 text-center">
            <p>{CLUB_TEXT.notInClub}</p>
            <button onClick={() => navigate('/clubs')} className="px-5 rounded-lg" style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}>{CLUB_TEXT.backToClubs}</button>
          </div>
        ) : (
          <ErrorBlock text={CLUB_TEXT.clubLoadError} onRetry={() => void query.refetch()} />
        )}
      </ClubPageShell>
    )
  }

  const isOwner = page.card.mine === 'Owner'
  const name = clubName(page.card)
  const onLeave = () => {
    if (isOwner && page.members.length > 1) { setNotice(errorSentence(new Error('OWNER_MUST_HAND_OVER'))); return }
    if (isOwner) {
      setConfirm({ text: CLUB_TEXT.confirmLeaveAlone, safe: CLUB_TEXT.stay, danger: CLUB_TEXT.deleteClub, run: () => leave.mutate() })
    } else {
      setConfirm({ text: CLUB_TEXT.confirmLeave(name, page.card.join_mode), safe: CLUB_TEXT.stay, danger: CLUB_TEXT.leave, run: () => leave.mutate() })
    }
  }
  const mine = page.tables.find((t) => t.mine)

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={CLUB_TEXT.menu} data-testid="club-menu" className="w-11 h-11 rounded-lg text-xl" style={{ color: '#a1a1aa' }}>⋯</DropdownMenuTrigger>
      <DropdownMenuContent align="end" style={MENU_STYLE}>
        {isOwner && <DropdownMenuItem className={MENU_ITEM_CLASS} style={menuItemStyle()} onSelect={() => setSettingsOpen(true)}>{CLUB_TEXT.clubSettings}</DropdownMenuItem>}
        {isOwner && (
          <DropdownMenuItem className={MENU_ITEM_CLASS} style={menuItemStyle()} onSelect={() => setConfirm({ text: CLUB_TEXT.confirmNewCode, safe: CLUB_TEXT.cancel, danger: CLUB_TEXT.newCode, run: () => newCode.mutate() })}>
            {CLUB_TEXT.newCode}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className={MENU_ITEM_CLASS} style={menuItemStyle()} onSelect={onLeave}>{CLUB_TEXT.leaveClub}</DropdownMenuItem>
        {isOwner && (
          <DropdownMenuItem className={MENU_ITEM_CLASS} style={menuItemStyle(true)} onSelect={() => setConfirm({ text: CLUB_TEXT.confirmDelete(name), safe: CLUB_TEXT.cancel, danger: CLUB_TEXT.deleteShort, run: () => del.mutate() })}>
            {CLUB_TEXT.deleteClub}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <ClubPageShell testId="club-screen">
      <ClubHeader title={name} onBack={() => navigate('/clubs')} right={menu} />
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3 w-full max-w-xl mx-auto">
        <div className="flex items-center justify-between gap-2">
          <ClubIdentity card={page.card} detail={CLUB_TEXT.members(page.card.members)} />
          <button data-testid="members-button" onClick={() => setMembersOpen(true)} className="px-3 rounded-lg shrink-0" style={{ minHeight: 44, background: '#222', border: '1px solid #333', fontSize: 14 }}>
            {CLUB_TEXT.membersButton(page.members.length)}
          </button>
        </div>
        <PrimaryButton testId="start-table" onClick={() => (mine ? room.openTable(mine.room_id) : start.mutate())} disabled={start.isPending}>
          {start.isPending ? CLUB_TEXT.startingTable : mine ? CLUB_TEXT.backToYourTable : CLUB_TEXT.startTable}
        </PrimaryButton>
        {notice && <p role="alert" data-testid="club-notice" style={{ color: '#f87171', fontSize: 13 }}>{notice}</p>}
        <Tabs defaultValue="tables">
          <TabsList className="w-full" style={{ background: '#1a1a1a' }}>
            {(['tables', 'rank', 'history'] as const).map((t) => (
              <TabsTrigger
                key={t} value={t} style={{ minHeight: 44 }}
                className="text-zinc-400 data-[state=active]:bg-green-700 data-[state=active]:text-white data-[state=active]:font-bold data-[state=active]:border-green-500"
              >
                {CLUB_TEXT.tabs[t]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="tables"><TablesTab tables={page.tables} joining={joinTable.isPending} onJoin={(t) => joinTable.mutate(t)} onOpen={(t) => room.openTable(t.room_id)} /></TabsContent>
          <TabsContent value="rank"><RankTab page={page} meId={meId} /></TabsContent>
          <TabsContent value="history"><HistoryTab games={page.history} /></TabsContent>
        </Tabs>
      </div>
      <MembersSheet
        open={membersOpen} onOpenChange={(o) => { setMembersOpen(o); if (!o) setMemberNotice(null) }} page={page} meId={meId}
        onAction={askPerson} error={memberNotice} inviteLink={publicUrl(`/club/join/${page.code}`)}
      />
      {isOwner && (
        <ClubSettingsSheet
          open={settingsOpen} onOpenChange={setSettingsOpen} onSubmit={save}
          initial={{ name_a: page.card.name_a, name_b: page.card.name_b, number: page.card.number, emblem: page.card.emblem, join_mode: page.card.join_mode }}
        />
      )}
      <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />
    </ClubPageShell>
  )
}
