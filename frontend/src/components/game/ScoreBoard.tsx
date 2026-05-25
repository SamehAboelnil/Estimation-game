import { motion, AnimatePresence } from 'framer-motion'
import type { RoundResult } from '../../lib/scoring'
import { isGameOver } from '../../lib/scoring'
import type { BidDisplayType } from '../../lib/scoring'

interface ScoreBoardProps {
  results: RoundResult[]
  visible: boolean
  onNextRound: () => void
  playerNames: string[]
}

const SUIT_SYMS = ['☀️', '♠', '♥', '♦', '♣']

function bidText(bid: BidDisplayType | null): string {
  if (!bid) return '—'
  if (bid.type === 'dash') return 'Dash ⚡'
  if (bid.type === 'pass') return 'Pass'
  if (bid.type === 'call') {
    if (bid.num === 0) return '0 (Nil)'
    return `${bid.num} ${SUIT_SYMS[bid.suit]}`
  }
  if (bid.type === 'with') return `With ${bid.num} ${SUIT_SYMS[bid.suit]}`
  if (bid.type === 'without') return `Solo ${bid.num} ${SUIT_SYMS[bid.suit]}`
  return '—'
}

function suitText(bid: BidDisplayType | null): string {
  if (!bid) return '—'
  if (bid.type === 'call' || bid.type === 'with' || bid.type === 'without') {
    return SUIT_SYMS[bid.suit]
  }
  if (bid.type === 'dash') return '—'
  if (bid.type === 'pass') return '—'
  return '—'
}

export default function ScoreBoard({ results, visible, onNextRound, playerNames }: ScoreBoardProps) {
  const gameOver = isGameOver(results)
  const maxTotal = Math.max(...results.map((r) => r.runningTotal))

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          transition={{ duration: 0.2 }}
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 85,
            background: 'rgba(0,0,0,0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backdropFilter: 'blur(3px)',
            borderRadius: 14,
          }}
        >
          <div
            style={{
              background: '#1a2a1e',
              border: '1px solid rgba(201,168,76,0.35)',
              borderRadius: 14,
              padding: '24px 28px',
              width: 'min(540px, 95%)',
            }}
          >
            <div
              style={{
                fontFamily: "'Cinzel', serif",
                fontSize: 15,
                color: '#c9a84c',
                letterSpacing: 2,
                textAlign: 'center',
                marginBottom: 18,
                textTransform: 'uppercase',
              }}
            >
              {gameOver ? 'Game Over' : 'Round Complete'}
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
                  {['Player', 'Bid', 'Trump', 'Tricks', 'This Round', 'Total'].map((h) => (
                    <th
                      key={h}
                      style={{
                        fontFamily: "'Cinzel', serif",
                        fontSize: 9,
                        color: 'rgba(255,255,255,0.3)',
                        letterSpacing: 1,
                        padding: '4px 8px',
                        textAlign: h === 'Player' ? 'left' : 'center',
                        fontWeight: 400,
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {results.map((r, i) => {
                  const isWinner = gameOver && r.runningTotal === maxTotal
                  const pts = r.pointsThisRound
                  const ptsColour = pts > 0 ? '#c9a84c' : pts < 0 ? '#c0392b' : 'rgba(255,255,255,0.4)'

                  return (
                    <tr
                      key={r.playerId}
                      style={{
                        borderBottom: '1px solid rgba(255,255,255,0.06)',
                        border: isWinner ? '1px solid rgba(201,168,76,0.5)' : undefined,
                        borderRadius: isWinner ? 4 : undefined,
                      }}
                    >
                      <td style={{ padding: '8px 8px', color: '#c9a84c', fontFamily: "'Cinzel', serif", fontSize: 11 }}>
                        {playerNames[i] ?? r.playerId}
                        {isWinner && <span style={{ marginLeft: 6, fontSize: 10 }}>👑</span>}
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'center', color: 'rgba(255,255,255,0.7)' }}>
                        {bidText(r.bid)}
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'center', color: 'rgba(255,255,255,0.5)' }}>
                        {suitText(r.bid)}
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'center', color: 'rgba(255,255,255,0.7)' }}>
                        {r.tricksWon}
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'center', color: ptsColour, fontWeight: 700 }}>
                        {pts > 0 ? `+${pts}` : pts}
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'center', color: '#c9a84c', fontWeight: 700 }}>
                        {r.runningTotal}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            <div style={{ marginTop: 18, display: 'flex', justifyContent: 'center' }}>
              <button
                onClick={onNextRound}
                style={{
                  background: '#c9a84c',
                  border: 'none',
                  borderRadius: 8,
                  padding: '12px 32px',
                  fontFamily: "'Cinzel', serif",
                  fontSize: 14,
                  fontWeight: 700,
                  color: '#1a1a2e',
                  cursor: 'pointer',
                  letterSpacing: 2,
                }}
              >
                {gameOver ? 'New Game' : 'Next Round'}
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
