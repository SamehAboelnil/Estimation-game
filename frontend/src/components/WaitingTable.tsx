import { Check, Copy } from 'lucide-react'
import { TableShell } from './TableShell'
import { RoomInviteButton } from './friends/RoomInviteButton'
import { StartNowButton, WaitingForHost } from './StartNowButton'
import { INVITE_TEXT } from '../config/inviteText'
import { publicUrl } from '../config/server'
import { START_TEXT } from '../config/startText'
import { useSnapshotCountdown } from '../hooks/useSnapshotCountdown'
import { useSeatArrivals } from '../hooks/useSeatArrivals'
import { useCopy } from '../lib/clipboard'
import { humanCount } from '../lib/tableHelpers'
import { useRoomStore } from '../store/roomStore'
import { useTableStore } from '../store/tableStore'
import type { RoomStateMsg } from '../types/generated/RoomStateMsg'

/** The server fills the seats with bots at 0; the clock shows only in the last minute (D56). */
const CLOCK_FROM_MS = 60_000

interface WaitingTableProps {
  /** Placeholder snapshot with only the viewer seated; the table is not connected yet. */
  provisional?: RoomStateMsg
}

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

/**
 * The one waiting room (Quick Join, New Game, clubs): the viewer first with their avatar, open seats, the
 * countdown or friend count, the code, the host's Start button and the Invite button. Everything comes from the
 * server's RoomState (via TableShell); the host is `room.host`.
 */
export function WaitingTable({ provisional }: WaitingTableProps) {
  const storeRoom = useTableStore((s) => s.room)
  const room = storeRoom ?? provisional ?? null
  const storeCode = useRoomStore((s) => s.inviteCode)
  const { status: codeStatus, copy } = useCopy()
  const left = useSnapshotCountdown(storeRoom?.bots_in_ms ?? null, storeRoom)
  const code = room?.invite_code ?? storeCode
  const connected = storeRoom !== null
  // A club table (private, no code) cannot be joined by a link, so it offers none.
  const shareable = connected && (!storeRoom.private || storeRoom.invite_code !== null)

  const line = !connected
    ? START_TEXT.connecting
    : left !== null && left <= CLOCK_FROM_MS
    ? START_TEXT.botsJoin(clock(left))
    : START_TEXT.waitingForFriends(humanCount(storeRoom))
  const open = connected ? storeRoom.seats.filter((o) => o === 'Empty').length : 0
  const { arrived, toast } = useSeatArrivals(storeRoom)

  return (
    <TableShell testId="waiting-table" showHand={false} roundLabel="Round 1" chat={false} popup="low" roomOverride={provisional ?? null} arrived={arrived}>
      <div className="relative flex flex-col items-center gap-2 px-8 py-5 land:py-2 max-sm:mt-4">
        {/* The oval of the table the four pods sit around. */}
        <div aria-hidden className="absolute inset-0 rounded-[50%]" style={{ border: '1.5px solid rgba(255,255,255,0.1)', background: 'radial-gradient(ellipse at center, rgba(0,0,0,0.28), rgba(0,0,0,0.05))' }} />
        <div className="relative flex flex-col items-center gap-2">
          {connected && (
            <h2 data-testid="waiting-headline" className="text-xl sm:text-2xl land:text-lg text-center" style={{ color: '#f4efe0', fontFamily: 'var(--font-display)' }}>
              {open > 0 ? START_TEXT.waitingFor(open) : START_TEXT.tableFull}
            </h2>
          )}
          <p data-testid={connected ? 'waiting-line' : 'connecting-note'} className="text-sm sm:text-base text-center" style={{ color: 'rgba(255,255,255,0.7)', fontFamily: 'var(--font-body)' }}>{line}</p>
          {connected && code !== null && (
            <div data-testid="invite-code-row" className="flex items-center gap-2">
              <span data-testid="invite-code" style={{ fontFamily: 'var(--font-mono)', fontSize: 28, fontWeight: 700, color: '#E8C96A', letterSpacing: '0.18em', background: 'rgba(0,0,0,0.4)', padding: '2px 12px', borderRadius: 8, border: '1px solid rgba(232,201,106,0.35)' }}>{code}</span>
              <button onClick={() => void copy(code)} className="flex items-center gap-1 px-3 rounded" style={{ minHeight: 44, background: 'rgba(234,179,8,0.15)', border: '1px solid #eab308', color: '#eab308', fontSize: 12 }}>
                {codeStatus === 'copied' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {codeStatus === 'copied' ? INVITE_TEXT.codeCopied : codeStatus === 'manual' ? INVITE_TEXT.selectCode : INVITE_TEXT.copyCode}
              </button>
            </div>
          )}
          <StartNowButton />
          <WaitingForHost />
          {shareable && <RoomInviteButton roomId={storeRoom.room_id} message={INVITE_TEXT.game} url={publicUrl(`/join/${storeRoom.room_id}`)} />}
        </div>
      </div>
      {toast !== null && (
        <div data-testid="seat-toast" role="status" className="absolute top-12 left-1/2 -translate-x-1/2 rounded-full px-4 py-1.5 text-sm animate-rise" style={{ background: 'rgba(0,0,0,0.6)', color: '#BDF0CC', border: '1px solid rgba(74,222,128,0.4)' }}>
          {START_TEXT.satDown(toast)}
        </div>
      )}
    </TableShell>
  )
}