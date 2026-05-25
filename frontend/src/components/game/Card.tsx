import { motion } from 'framer-motion'
import type { Card as CardType } from '../../types/game'
import { RANK_DISPLAY, SUIT_SYMBOL, isRedSuit } from '../../types/game'

export interface CardProps {
  card?: CardType
  faceDown?: boolean
  size?: 'normal' | 'mini' | 'side'
  onClick?: () => void
  disabled?: boolean
  style?: React.CSSProperties
}

const SIZES = {
  normal: { width: 64, height: 92, rankSz: 15, suitSz: 10, centreSz: 26, radius: 8, pad: 4 },
  mini:   { width: 28, height: 40, rankSz: 11, suitSz: 9,  centreSz: 14, radius: 4, pad: 3 },
  side:   { width: 44, height: 62, rankSz: 13, suitSz: 9,  centreSz: 20, radius: 6, pad: 4 },
}

export default function Card({ card, faceDown = false, size = 'normal', onClick, disabled = false, style }: CardProps) {
  const d = SIZES[size]
  const isClickable = !!onClick && !disabled && !faceDown

  const base: React.CSSProperties = {
    width: d.width,
    height: d.height,
    borderRadius: d.radius,
    border: '1px solid rgba(0,0,0,0.12)',
    boxShadow: '0 2px 8px rgba(0,0,0,0.35)',
    padding: d.pad,
    position: 'absolute',
    userSelect: 'none',
    flexShrink: 0,
    cursor: isClickable ? 'pointer' : 'default',
    opacity: disabled ? 0.6 : 1,
    ...style,
  }

  if (faceDown || !card) {
    return (
      <div
        style={{
          ...base,
          background: 'linear-gradient(135deg, #1a3a5c, #0d2340)',
          position: style?.position ?? 'relative',
        }}
      >
        {/* diagonal pattern overlay */}
        <div
          style={{
            position: 'absolute',
            inset: 4,
            borderRadius: 4,
            border: '1px solid rgba(201,168,76,0.25)',
            background: 'repeating-linear-gradient(45deg,rgba(201,168,76,0.04) 0,rgba(201,168,76,0.04) 2px,transparent 2px,transparent 8px)',
          }}
        />
      </div>
    )
  }

  const red = isRedSuit(card.suit)
  const colour = red ? '#c0392b' : '#1a1a2e'
  const rankStr = RANK_DISPLAY[card.rank]
  const suitStr = SUIT_SYMBOL[card.suit]

  const inner = (
    <>
      {/* Top-left label */}
      <div style={{ position: 'absolute', top: 4, left: 5 }}>
        <div style={{ fontSize: d.rankSz, fontWeight: 700, color: colour, lineHeight: 1 }}>{rankStr}</div>
        <div style={{ fontSize: d.suitSz, color: colour, lineHeight: 1, marginTop: 1 }}>{suitStr}</div>
      </div>
      {/* Centre suit */}
      <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', fontSize: d.centreSz, color: colour, lineHeight: 1 }}>
        {suitStr}
      </div>
      {/* Bottom-right label (rotated) */}
      <div style={{ position: 'absolute', bottom: 4, right: 5, transform: 'rotate(180deg)' }}>
        <div style={{ fontSize: d.rankSz, fontWeight: 700, color: colour, lineHeight: 1 }}>{rankStr}</div>
        <div style={{ fontSize: d.suitSz, color: colour, lineHeight: 1, marginTop: 1 }}>{suitStr}</div>
      </div>
    </>
  )

  if (size === 'normal' && isClickable) {
    return (
      <motion.div
        style={{ ...base, background: '#faf8f4', position: style?.position ?? 'absolute' }}
        whileHover={{ y: -20, scale: 1.07, boxShadow: '0 16px 32px rgba(0,0,0,0.6)', zIndex: 200 }}
        transition={{ duration: 0.14, ease: 'easeOut' }}
        onClick={onClick}
      >
        {inner}
      </motion.div>
    )
  }

  return (
    <div
      style={{ ...base, background: '#faf8f4', position: style?.position ?? 'absolute' }}
      onClick={isClickable ? onClick : undefined}
    >
      {inner}
    </div>
  )
}
