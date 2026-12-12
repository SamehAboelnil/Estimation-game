import { PlayingCard } from './PlayingCard'
import { SHEET_TEXT } from '../../config/sheetText'
import { serverCardToCardData } from '../../lib/cardSort'
import { cardKey } from '../../lib/legal'
import type { CompletedTrick } from '../../types/generated/CompletedTrick'

interface LastTrickSheetProps {
  trick: CompletedTrick
  names: string[]
  mySeat: number
  onClose: () => void
}

/** The last finished trick, face up, with who played each card and who won it. Public cards from the view only. */
export function LastTrickSheet({ trick, names, mySeat, onClose }: LastTrickSheetProps) {
  const who = (seat: number): string => (seat === mySeat ? SHEET_TEXT.you : names[seat] || `Player ${seat + 1}`)
  return (
    <div data-testid="last-trick-sheet" role="dialog" aria-label={SHEET_TEXT.lastTrick}
      className="absolute inset-x-2 top-10 z-40 mx-auto max-w-md rounded-2xl p-3" style={{ background: 'rgba(21,28,23,0.97)', border: '1px solid #243329', maxHeight: '60%', overflowY: 'auto' }}>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-display text-lg text-gold">{SHEET_TEXT.lastTrick}</h2>
        <button type="button" data-testid="last-trick-sheet-close" aria-label={SHEET_TEXT.close} onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full text-chalk" style={{ border: '1px solid #243329' }}>✕</button>
      </div>
      <div className="flex justify-center gap-2">
        {trick.cards.map((pc) => (
          <div key={cardKey(pc.card)} data-testid={`last-trick-sheet-card-${pc.seat}`} className="flex flex-col items-center gap-1" style={pc.seat === trick.winner ? { filter: 'drop-shadow(0 0 6px #E8C96A)' } : undefined}>
            <PlayingCard card={serverCardToCardData(pc.card)} widthPx={56} />
            <span className="max-w-[64px] truncate text-xs text-sage">{who(pc.seat)}</span>
            {pc.seat === trick.winner && <span data-testid="last-trick-winner" className="text-xs text-gold">{SHEET_TEXT.winner}</span>}
          </div>
        ))}
      </div>
    </div>
  )
}