import { useEffect, useState } from 'react'
import { useRoomStore } from '../../store/roomStore'
import { wsClient } from '../../lib/ws'
import { useUserStore } from '../../store/userStore'
import type { SlotOccupant } from '../../types/room'
import { ChatPanel } from '../ChatPanel'

/** 2×2 grid slot card showing a single player position. */
function SlotCard({ slot, isMe, isHost }: { slot: SlotOccupant; isMe: boolean; isHost: boolean }) {
  const isEmpty = slot.type === 'Empty'
  const isBot   = slot.type === 'Bot'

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
          <div style={{ fontSize: 10, color: '#c9a84c', letterSpacing: 1 }}>BOT</div>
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
            {slot.type === 'Human' ? slot.username : ''}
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
  const { slots, mySlot, roomId, startCountdown, phase, inviteCode, isHost, setShowExitConfirm, applyRoomState, applyPlayerJoinedRoom, applyPlayerLeftRoom, applyRoomStarting } = useRoomStore()
  const token = useUserStore((s) => s.accessToken)
  const [copied, setCopied] = useState(false)

  function handleCopyCode() {
    if (!inviteCode) return
    void navigator.clipboard.writeText(inviteCode)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const humanCount = slots.filter((s) => s.type === 'Human').length

  // Connect WebSocket to the room when we have a roomId + token.
  useEffect(() => {
    if (!roomId || !token) return
    wsClient.connect(roomId, token)

    const unsub = wsClient.subscribe((msg) => {
      if (msg.type === 'RoomState') {
        applyRoomState(msg.payload)
      } else if (msg.type === 'PlayerJoinedRoom') {
        applyPlayerJoinedRoom(msg.payload.slot, msg.payload.user_id, msg.payload.username)
      } else if (msg.type === 'PlayerLeftRoom') {
        applyPlayerLeftRoom(msg.payload.slot)
      } else if (msg.type === 'RoomStarting') {
        applyRoomStarting(msg.payload.countdown_seconds)
      }
    })

    return () => {
      unsub()
    }
  }, [roomId, token, applyRoomState, applyPlayerJoinedRoom, applyPlayerLeftRoom, applyRoomStarting])

  const isStarting = phase === 'starting'

  const playerCount = slots.filter((s) => s.type === 'Human').length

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
      {/* Title */}
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 20, fontWeight: 700, color: '#fff', letterSpacing: 2 }}>
          {isStarting ? 'GAME STARTING' : 'WAITING ROOM'}
        </div>
        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', marginTop: 4, letterSpacing: 1 }}>
          {isStarting
            ? `Starting in ${startCountdown ?? 3}…`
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
              {copied ? '✓' : '📋'}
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
              width: `${100 - ((startCountdown ?? 3) / 3) * 100}%`,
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
