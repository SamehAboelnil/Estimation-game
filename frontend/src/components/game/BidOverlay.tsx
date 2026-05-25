import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { useCountdown } from '../../hooks/useCountdown'
import { playSound } from '../../lib/sounds'
import type { BidDisplay } from './PlayerArea'

const SUIT_SYMS = ['☀️', '♠', '♥', '♦', '♣']
const SUIT_LABELS = ['Open', 'Spades', 'Hearts', 'Diamonds', 'Clubs']
const SUIT_COLOURS = ['inherit', '#1a1a2e', '#c0392b', '#c0392b', '#1a1a2e']

interface BidOverlayProps {
  existingBids: (BidDisplay | null)[]
  onPass: () => void
  onCall: (num: number, suit: number) => void
  timeoutSeconds: number | null
}

export default function BidOverlay({ existingBids, onPass, onCall, timeoutSeconds }: BidOverlayProps) {
  const [selectedNum, setSelectedNum] = useState<number | null>(null)
  const [selectedSuit, setSelectedSuit] = useState(0)

  const { secondsLeft, isWarning, progress } = useCountdown({
    durationSeconds: timeoutSeconds,
    active: true,
    onExpire: onPass,
  })

  useEffect(() => {
    if (isWarning && secondsLeft !== null && secondsLeft > 0) playSound('tick')
  }, [secondsLeft, isWarning])

  const placed = existingBids.filter((b) => b && b.type === 'call').length
  const currentTotal = existingBids.reduce<number>((sum, b) => {
    if (b?.type === 'call') return sum + b.num
    return sum
  }, 0)
  const isLastBidder = placed === existingBids.length - 1

  function isForbidden(n: number): boolean {
    return isLastBidder && currentTotal + n === 13
  }

  function handleSelectNum(n: number) {
    if (isForbidden(n)) return
    setSelectedNum(n)
  }

  function handleCall() {
    if (selectedNum === null) return
    onCall(selectedNum, selectedSuit)
  }

  return (
    <div
      style={{
        position: 'absolute', inset: 0, zIndex: 80,
        background: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center',
        justifyContent: 'center', backdropFilter: 'blur(2px)', borderRadius: 14,
      }}
    >
      <motion.div
        className="modal-box"
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.2 }}
      >
        <div className="modal-title">Place Your Bid — How Many Tricks?</div>

        {/* Number grid 0–13 in 2 rows of 7 */}
        <div className="num-grid">
          {Array.from({ length: 14 }, (_, i) => {
            const forbidden = isForbidden(i)
            const sel = selectedNum === i
            return (
              <div
                key={i}
                className={`nb ${sel ? 'sel' : ''} ${forbidden ? 'dis' : ''}`}
                onClick={() => handleSelectNum(i)}
                title={forbidden ? 'Total bids cannot equal 13' : undefined}
              >
                {i}
              </div>
            )
          })}
        </div>

        {/* Suit row */}
        <div className="suit-row">
          {SUIT_SYMS.map((sym, i) => (
            <div key={i} className={`sb ${selectedSuit === i ? 'sel' : ''}`} onClick={() => setSelectedSuit(i)}>
              <div className="si2" style={{ color: SUIT_COLOURS[i] }}>{sym}</div>
              <div className="sl">{SUIT_LABELS[i]}</div>
            </div>
          ))}
        </div>

        {/* PASS / CALL */}
        <div className="action-row">
          <button className="btn-pass" onClick={onPass}>PASS</button>
          <button className="btn-call" disabled={selectedNum === null} onClick={handleCall}>
            CALL{isWarning && secondsLeft !== null ? ` (${secondsLeft}s)` : ''}
          </button>
        </div>

        {secondsLeft !== null && (
          <div className="timer-bar-wrap">
            <div className="timer-bar">
              <div className={`t-fill${isWarning ? ' warn' : ''}`} style={{ width: `${progress * 100}%` }} />
            </div>
            <div className={`t-secs${isWarning ? ' warn' : ''}`}>{secondsLeft}</div>
          </div>
        )}
      </motion.div>
    </div>
  )
}
