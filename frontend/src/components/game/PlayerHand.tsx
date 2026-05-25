import { useState } from "react";
import { PlayingCard, CardData } from "./PlayingCard";

interface PlayerHandProps {
  cards: CardData[];
  onPlayCard: (card: CardData) => void;
  disabled?: boolean;
}

export function PlayerHand({ cards, onPlayCard, disabled = false }: PlayerHandProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  return (
    <div className="flex justify-center items-end px-2 sm:px-4 py-2 sm:py-3">
      {cards.map((card, i) => {
        const isHovered  = hoveredIdx === i;
        const fanOffset  = (i - (cards.length - 1) / 2) * 2.5;
        return (
          <div
            key={card.id}
            className="transition-transform duration-200"
            style={{
              transform: `rotate(${fanOffset}deg) translateY(${isHovered && !disabled ? -14 : 0}px)`,
              marginLeft: i === 0 ? 0 : "clamp(-16px, -2vw, -10px)",
              zIndex: isHovered ? 20 : i,
              cursor: disabled ? "not-allowed" : "pointer",
            }}
            onMouseEnter={() => setHoveredIdx(i)}
            onMouseLeave={() => setHoveredIdx(null)}
            onClick={() => !disabled && onPlayCard(card)}
          >
            <PlayingCard card={card} selected={isHovered && !disabled} />
          </div>
        );
      })}
    </div>
  );
}
