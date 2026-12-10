import { useRoomStore, useRoomPhase } from '../../store/roomStore'
import { useTableStore } from '../../store/tableStore'
import type { SeatOccupant } from '../../types/generated/SeatOccupant'
import { ChatPanel } from '../ChatPanel'
import { useStartCountdown } from '../../hooks/useStartCountdown'
import { useCopy } from '../../lib/clipboard'
import { SAMEH_LABEL } from '../../lib/seatLabels'

/** 2×2 grid slot card showing a single player position. */
function SlotCard({ slot, isMe, isHost }: { slot: SeatOccupant; isMe: boolean; isHost: boolean }) {
  const isEmpty = slot === 'Empty'
  const isBot   = slot === 'Bot' || slot === 'SamehTheBot'

  const bg = isEmpty
    ? 'rgba(255,255,255,0.05)'
    : isBot
      ? 'rgba(201,168,76,0.1)'
      : isMe
        ? 'rgba(39,174,96,0.15)'
        : 'rgba(255,255,255,0.1)'

  const border = isEmpty
    ? '2px dashed rgba(255,255,255,0.15)'
    : isMe
      ? '2px solid rgba(39,174,96,0.6)'
      : '2px solid rgba(255,255,255,0.2)'

  return (
    <div style={{
      width: '100%', aspectRatio: '3/4',
      background: bg, border, borderRadius: 14,
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      gap: 8, transition: 'all 0.3s ease',
    }}>
      {isEmpty ? (
        <>
          <div style={{ fontSize: 28, opacity: 0.3 }}>?</div>
          <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', letterSpacing: 1 }}>WAITING</div>
        </>
      ) : isBot ? (
        <>
          <div style={{ fontSize: 28 }}>🤖</div>
          <div style={{ fontSize: 10, color: '#c9a84c', letterSpacing: 1 }}>{slot === 'SamehTheBot' ? SAMEH_LABEL : 'BOT'}</div>
        </>
      ) : (
        <>
          <div style={{
            width: 52, height: 60, borderRadius: 10,
            background: isMe ? 'rgba(39,174,96,0.3)' : 'rgba(74,144,226,0.3)',
            border: `2px solid ${isMe ? 'rgba(39,174,96,0.6)' : 'rgba(74,144,226,0.5)'}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 22,
          }}>
            👤
          </div>
          <div style={{
            fontSize: 12, fontWeight: 700, color: '#fff',
            maxWidth: 100, textAlign: 'center', overflow: 'hidden',
            textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {typeof slot === 'object' ? slot.Human.username : ''}
            {isMe && (
            <span style={{ fontSize: 9, color: '#4f4', display: 'block', letterSpacing: 1 }}>
              {isHost ? 'YOU · HOST' : 'YOU'}
            </span>
          )}
          </div>
        </>
      )}
    </div>
  )
}

/**
 * Waiting room screen — shown after quick-join succeeds while waiting for
 * the countdown or more players to join.
 */
export default function WaitingRoomScreen() {
  const mySlot = useRoomStore((s) => s.mySlot)
  const inviteCodeStore = useRoomStore((s) => s.inviteCode)
  const isHost = useRoomStore((s) => s.isHost)
  const errorMessage = useRoomStore((s) => s.errorMessage)
  const setShowExitConfirm = useRoomStore((s) => s.setShowExitConfirm)
  const reset = useRoomStore((s) => s.reset)
  const phase = useRoomPhase()
  const room = useTableStore((s) => s.room)
  const { status: copyStatus, copy } = useCopy(1500)
  const copied = copyStatus === 'copied'
  const slots: SeatOccupant[] = room?.seats ?? ['Empty', 'Empty', 'Empty', 'Empty']
  const inviteCode = room?.invite_code ?? inviteCodeStore
  const startCountdown = useStartCountdown(room?.starts_in_ms ?? null)

  function handleCopyCode() {
    if (!inviteCode) return
    void copy(inviteCode)
  }

  const humanCount = slots.filter((s) => typeof s === 'object').length

  const isStarting = phase === 'starting'

  const playerCount = humanCount

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1000,
      background: 'linear-gradient(135deg,#0d1b6e 0%,#1a2fa0 50%,#0d1b6e 100%)',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      gap: 24, fontFamily: "'Cinzel', serif", padding: 20,
    }}>
      <ChatPanel
        playerCount={playerCount}
        viewerCount={0}
        elapsedTime="00:00"
      />
      {phase === 'error' && (
        <div data-testid="room-error" style={{ color: '#fca5a5', fontSize: 13, textAlign: 'center' }}>
          <div>{errorMessage ?? 'Could not join the room'}</div>
          <button onClick={reset} style={{ marginTop: 10, padding: '8px 22px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.3)', background: 'transparent', color: '#fff', fontFamily: "'Cinzel', serif", cursor: 'pointer' }}>
            BACK
          </button>
        </div>
      )}
      {/* Title */}
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 20, fontWeight: 700, color: '#fff', letterSpacing: 2 }}>
          {isStarting ? 'GAME STARTING' : 'WAITING ROOM'}
        </div>
        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', marginTop: 4, letterSpacing: 1 }}>
          {isStarting
            ? `Starting in ${startCountdown}…`
            : `${humanCount} / 4 players joined`}
        </div>
      </div>

      {/* 2×2 player grid */}
      <div style={{
        display: 'grid', gridTemplateColumns: '1fr 1fr',
        gap: 12, width: '100%', maxWidth: 280,
      }}>
        {slots.map((slot, i) => (
          <SlotCard key={i} slot={slot} isMe={i === mySlot} isHost={i === mySlot && isHost} />
        ))}
      </div>

      {/* Invite code — shown for private rooms */}
      {inviteCode && (
        <div style={{
          background: 'rgba(201,168,76,0.1)',
          border: `1px solid ${isHost ? 'rgba(201,168,76,0.5)' : 'rgba(201,168,76,0.3)'}`,
          borderRadius: 10, padding: isHost ? '12px 20px' : '8px 16px',
          width: '100%', maxWidth: 280,
        }}>
          <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', letterSpacing: 2, marginBottom: 6, textAlign: 'center' }}>
            {isHost ? '🔑 SHARE THIS CODE WITH FRIENDS' : 'INVITE CODE'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{
              flex: 1, textAlign: 'center',
              fontSize: isHost ? 26 : 20, fontWeight: 700, color: '#c9a84c',
              letterSpacing: 6, fontFamily: 'monospace',
            }}>
              {inviteCode}
            </div>
            <button
              onClick={handleCopyCode}
              style={{
                padding: '6px 10px', borderRadius: 7, flexShrink: 0,
                background: copied ? 'rgba(39,174,96,0.25)' : 'rgba(201,168,76,0.15)',
                border: `1px solid ${copied ? 'rgba(39,174,96,0.5)' : 'rgba(201,168,76,0.35)'}`,
                color: copied ? '#2ecc71' : '#c9a84c',
                fontFamily: "'Cinzel', serif", fontSize: 10, fontWeight: 700,
                cursor: 'pointer', letterSpacing: 1, transition: 'all 0.2s',
              }}
            >
              {copied ? '✓' : copyStatus === 'manual' ? 'Select the code' : '📋'}
            </button>
          </div>
          {isHost && (
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', marginTop: 6, letterSpacing: 1, textAlign: 'center' }}>
              Private room · only joinable via code
            </div>
          )}
        </div>
      )}

      {/* Starting progress */}
      {isStarting && (
        <div style={{ width: '100%', maxWidth: 280 }}>
          <div style={{ height: 6, background: 'rgba(255,255,255,0.1)', borderRadius: 3, overflow: 'hidden' }}>
            <div style={{
              height: '100%',
              width: `${100 - (Math.min(startCountdown, 3) / 3) * 100}%`,
              background: 'linear-gradient(90deg,#27ae60,#2ecc71)',
              borderRadius: 3, transition: 'width 0.9s linear',
            }} />
          </div>
        </div>
      )}

      {/* Leave button (only show if not starting) */}
      {!isStarting && (
        <button
          onClick={() => setShowExitConfirm(true)}
          style={{
            padding: '10px 28px',
            background: 'rgba(231,76,60,0.15)',
            border: '1px solid rgba(231,76,60,0.4)',
            borderRadius: 10, color: '#e74c3c',
            fontFamily: "'Cinzel', serif", fontSize: 13, fontWeight: 700,
            cursor: 'pointer', letterSpacing: 1,
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(231,76,60,0.25)')}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(231,76,60,0.15)')}
        >
          LEAVE ROOM
        </button>
      )}
    </div>
  )
}
