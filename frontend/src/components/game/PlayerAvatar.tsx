import type { ReactNode } from "react";
import { ImageWithFallback } from "./figma/ImageWithFallback";
import { ArrowDown, Crown, X } from "lucide-react";
import { useDeadlineSeconds } from "../../hooks/useDeadline";
import { DEFAULT_AVATAR_URL } from "../../lib/avatars";
import { ScoreTicker, type ScoreEffect } from "./ScoreTicker";

type Suit = "hearts" | "diamonds" | "spades" | "clubs" | "notrump";
type BidState = "waiting" | "passed" | "bid" | "winner";

interface PlayerAvatarProps {
  name: string;
  score: number;
  tricks?: number;
  isCurrentPlayer?: boolean;
  hasDash?: boolean;
  avatarUrl?: string;
  isWaiting?: boolean;

  // Bid system - use bidState to control which badge shows
  bidState?: BidState;
  bidAmount?: number;
  bidSuit?: Suit;

  /** Pulsing red AVOID badge (server `seats[i].avoid`). */
  hasAvoid?: boolean;
  /** King (highest total) or Kouz (lowest total), D61; shown bottom-right of the picture. */
  standing?: "King" | "Kouz" | null;
  /** "Away" badge for a disconnected human (D34). */
  away?: boolean;
  /** performance.now()-based deadline; the ring shows only when this is a number (D32). */
  deadlineAt?: number | null;
  /** Length of the turn in ms, used for the ring fraction (default 10 000). */
  deadlineTotalMs?: number;
  /** Show the remaining seconds (own panel, red at <=3 s with tick sound). */
  showSeconds?: boolean;
  /** Small row layout for the viewer's own seat strip (picture, then the name beside it). */
  compact?: boolean;
  /** A round has just been scored: the chip counts in place and the seat glows (made) or dims (missed). */
  scoreEffect?: ScoreEffect;
  /** Test id of the ticking score chip (`seat-<seat>-score`, D78). */
  scoreTestId?: string;
  /** Replaces the 2D picture (a 3D bust drawn into the table's shared canvas); the frame turns see-through. */
  visual?: ReactNode;
}

export function PlayerAvatar({ name, score, tricks, isCurrentPlayer, hasDash, avatarUrl, isWaiting, bidState, bidAmount, bidSuit, hasAvoid, standing, away, deadlineAt, deadlineTotalMs = 10_000, showSeconds, compact, scoreEffect, scoreTestId = "seat-score", visual }: PlayerAvatarProps) {
  const secondsLeft = useDeadlineSeconds(deadlineAt ?? null, showSeconds === true);
  // Helper function to get suit symbol
  const getSuitSymbol = (suit?: Suit) => {
    if (!suit) return null;
    switch (suit) {
      case "hearts": return "♥";
      case "diamonds": return "♦";
      case "spades": return "♠";
      case "clubs": return "♣";
      case "notrump": return "☀️";
      default: return null;
    }
  };

  // Helper function to get suit color
  const getSuitColor = (suit?: Suit) => {
    if (!suit) return "#fff";
    switch (suit) {
      case "hearts":
      case "diamonds":
        return "#ef4444";
      case "spades":
      case "clubs":
        return "#e4e4e7";
      case "notrump":
        return "#d4af37";
      default:
        return "#fff";
    }
  };

  const chipClass = compact
    ? "min-w-8 h-8 px-1.5 rounded-md flex items-center justify-center shrink-0"
    : "absolute -top-2 -right-2 sm:-top-3 sm:-right-3 min-w-7 h-7 sm:min-w-8 sm:h-8 md:min-w-10 md:h-10 lg:min-w-11 lg:h-11 land:!min-w-7 land:!h-7 px-1 rounded-md md:rounded-lg flex items-center justify-center z-10";
  const scoreChip = scoreEffect !== undefined ? <ScoreTicker effect={scoreEffect} className={chipClass} testId={scoreTestId} /> : (
    <div
      data-testid="score-chip"
      className={chipClass}
      style={{
        background: score < 0 ? "linear-gradient(180deg, #dc2626, #7f1d1d)" : "linear-gradient(180deg, #16a34a, #14532d)",
        color: "#fff",
        border: score < 0 ? "2px solid #f87171" : "2px solid #22c55e",
        boxShadow: "0 2px 8px rgba(0,0,0,0.5)",
      }}
    >
      <span className="text-sm font-bold md:text-base lg:text-lg">{score}</span>
    </div>
  );

  if (isWaiting) {    return (
      <div className="flex flex-col items-center gap-1 relative seat-arrive">
        <div
          className="w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 lg:w-28 lg:h-28 land:!w-12 land:!h-12 rounded-xl lg:rounded-2xl overflow-hidden open-seat"
          style={{ border: "3px dashed #71717a", background: "#27272a", boxShadow: "0 4px 12px rgba(0,0,0,0.45)" }}
        >
          <ImageWithFallback src={avatarUrl || DEFAULT_AVATAR_URL} alt="" className="w-full h-full object-cover" />
        </div>
        <span className="text-xs sm:text-sm" style={{ color: "#a1a1aa", letterSpacing: 2, fontFamily: 'var(--font-display)' }}>WAITING</span>
      </div>
    );
  }

  return (
    <div className={`flex ${compact ? "flex-row items-center gap-2.5" : "flex-col items-center gap-1 land:flex-row land:gap-2"} relative seat-arrive`}>
      {/* DASH label */}
      {hasDash && (
        <div
          className="absolute -top-5 sm:-top-6 md:-top-7 left-1/2 -translate-x-1/2 px-2 sm:px-3 md:px-4 py-0.5 rounded-md z-10"
          style={{
            background: "linear-gradient(135deg, #b45309, #78350f)",
            color: "#fbbf24",
            letterSpacing: 3,
            border: "1px solid #d97706",
            fontFamily: 'var(--font-display)',
          }}
        >
          <span className="text-xs md:text-sm">DASH</span>
        </div>
      )}

      {hasAvoid && (
        <div
          data-testid="avoid-badge"
          className="absolute -top-5 sm:-top-6 md:-top-7 left-1/2 -translate-x-1/2 px-2 sm:px-3 py-0.5 rounded-md z-20 animate-pulse"
          style={{ background: "#dc2626", color: "#fff", letterSpacing: 2, border: "1px solid #fca5a5", fontFamily: 'var(--font-display)' }}
        >
          <span className="text-xs md:text-sm">AVOID</span>
        </div>
      )}
      {away && (
        <div
          data-testid="away-badge"
          className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-md z-20"
          style={{ background: "#52525b", color: "#e4e4e7", letterSpacing: 2, border: "1px solid #a1a1aa", fontFamily: 'var(--font-display)' }}
        >
          <span className="text-xs md:text-sm">AWAY</span>
        </div>
      )}
      <div className={`relative${scoreEffect === undefined ? '' : scoreEffect.made ? ' seat-glow' : ' seat-dim'}`} style={scoreEffect === undefined ? undefined : { animationDelay: `${scoreEffect.delay}ms` }} data-score-result={scoreEffect === undefined ? undefined : scoreEffect.made ? 'made' : 'missed'}>
        {/* STATE 2: PASS badge - top left */}
        {bidState === "passed" && (
          <div
            className="absolute -top-2 -left-2 sm:-top-3 sm:-left-3 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-md md:rounded-lg flex items-center gap-1 z-10"
            style={{
              background: "linear-gradient(180deg, #444, #2a2a2a)",
              border: "2px solid #555",
              boxShadow: "0 2px 8px rgba(0,0,0,0.5)",
            }}
          >
            <X className="w-3 h-3 sm:w-3.5 sm:h-3.5 md:w-4 md:h-4" style={{ color: "#888" }} />
            <span
              className="text-xs sm:text-xs md:text-sm"
              style={{
                color: "#888",
                fontFamily: 'var(--font-display)',
                letterSpacing: 1,
              }}
            >
              PASS
            </span>
          </div>
        )}

        {/* STATE 3: Regular bid badge - top left */}
        {bidState === "bid" && bidAmount !== undefined && bidAmount !== null && bidSuit && (
          <div
            className="absolute -top-2 -left-2 sm:-top-3 sm:-left-3 px-1.5 py-1 sm:px-2 sm:py-1.5 rounded-md md:rounded-lg flex items-center gap-0.5 sm:gap-1 z-10"
            style={{
              background: "linear-gradient(180deg, #333, #1a1a1a)",
              border: "2px solid #555",
              boxShadow: "0 2px 8px rgba(0,0,0,0.5)",
            }}
          >
            <span
              className="text-xs sm:text-sm md:text-base lg:text-lg"
              style={{
                color: "#fff",
                fontWeight: 400,
              }}
            >
              {bidAmount}
            </span>
            <span
              className="text-xs sm:text-sm md:text-base lg:text-lg"
              style={{ color: getSuitColor(bidSuit) }}
            >
              {getSuitSymbol(bidSuit)}
            </span>
          </div>
        )}

        {/* STATE 4: Winner badge - top left (premium gold styling) */}
        {bidState === "winner" && bidAmount !== undefined && bidAmount !== null && bidSuit && (
          <div
            className="absolute -top-2 -left-2 sm:-top-3 sm:-left-3 px-1.5 py-1 sm:px-2 sm:py-1.5 rounded-md md:rounded-lg flex items-center gap-0.5 sm:gap-1 z-10"
            style={{
              background: "linear-gradient(135deg, #d4af37, #b8941f)",
              border: "2px solid #f4d361",
              boxShadow: "0 0 12px rgba(212,175,55,0.6), 0 2px 8px rgba(0,0,0,0.5)",
            }}
          >
            <span
              className="text-xs sm:text-sm md:text-base lg:text-lg"
              style={{
                color: "#000",
                fontWeight: 700,
                fontFamily: 'var(--font-display)',
              }}
            >
              {bidAmount}
            </span>
            <span
              className="text-xs sm:text-sm md:text-base lg:text-lg"
              style={{ color: getSuitColor(bidSuit) }}
            >
              {getSuitSymbol(bidSuit)}
            </span>
          </div>
        )}

        {/* Tricks won badge - bottom left */}
        {tricks !== undefined && (
          <div
            className="absolute -bottom-1.5 -left-1.5 sm:-bottom-2 sm:-left-2 px-1 sm:px-1.5 h-5 sm:h-6 md:h-7 lg:h-8 rounded-full flex items-center justify-center z-10"
            style={{
              background: "linear-gradient(180deg, #d97706, #92400e)",
              color: "#fef3c7",
              border: "2px solid #f59e0b",
              boxShadow: "0 2px 6px rgba(0,0,0,0.4)",
              minWidth: "1.25rem",
            }}
          >
            <span className="text-xs sm:text-xs md:text-sm leading-none">
              {bidAmount !== undefined && bidAmount !== null
                ? `${tricks}/${bidAmount}`
                : tricks}
            </span>
          </div>
        )}

        {/* Score badge - top right (inline after the name in the compact strip). Never below 14 px bold (D61). */}
        {!compact && scoreChip}

        {standing && (
          <div
            data-testid={standing === "King" ? "king-mark" : "kouz-mark"}
            role="img"
            aria-label={standing === "King" ? `King, leading with ${score} points` : `Kouz, last with ${score} points`}
            title={standing === "King" ? "King: highest score" : "Kouz: lowest score"}
            className="absolute -bottom-2 -right-2 w-6 h-6 rounded-full flex items-center justify-center z-10"
            style={standing === "King"
              ? { background: "#111", border: "2px solid #eab308", color: "#eab308" }
              : { background: "#dc2626", border: "2px solid #fff", color: "#fff" }}
          >
            {standing === "King" ? <Crown className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />}
          </div>
        )}

        {deadlineAt !== undefined && deadlineAt !== null && (
          <DeadlineRing deadlineAt={deadlineAt} totalMs={deadlineTotalMs} seconds={showSeconds ? secondsLeft : null} />
        )}

        {/* Avatar image */}
        <div
          className={
            // Compact 3D busts need more than 44px or the head reads as a blurry sticker.
            compact && visual
              ? "w-14 h-14 sm:w-16 sm:h-16 rounded-xl overflow-hidden"
              : compact
                ? "w-11 h-11 rounded-xl overflow-hidden"
                : "w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 lg:w-28 lg:h-28 land:!w-12 land:!h-12 rounded-xl lg:rounded-2xl overflow-hidden"
          }
          style={{
            // Transparent when a 3D View is mounted: the shared canvas sits under the seats and shows through this hole.
            background: visual ? "transparent" : undefined,
            border: bidState === "winner"
              ? "3px solid #d4af37"
              : isCurrentPlayer
                ? "3px solid #eab308"
                : "3px solid rgba(255,255,255,0.3)",
            boxShadow: bidState === "winner"
              ? "0 0 20px rgba(212,175,55,0.8), 0 0 40px rgba(212,175,55,0.4)"
              : isCurrentPlayer
                ? "0 0 15px rgba(234,179,8,0.4)"
                : "0 4px 12px rgba(0,0,0,0.5)",
            animation: isCurrentPlayer ? "pulse-border 1.5s ease-in-out infinite" : undefined,
          }}
        >
          {visual ?? (
            <ImageWithFallback
              src={avatarUrl || ""}
              alt={name}
              className="w-full h-full object-cover"
            />
          )}
        </div>
      </div>

      {/* Name */}
      <span
        className={`truncate ${compact ? "max-w-[140px] text-sm" : "max-w-[104px] sm:max-w-[104px] md:max-w-[110px] lg:max-w-[130px] land:max-w-[92px] text-xs md:text-sm lg:text-base"}`}
        style={{
          color: "#e4e4e7",
          textShadow: "0 2px 4px rgba(0,0,0,0.9)",
        }}
      >
        {name}
      </span>
      {compact && scoreChip}
    </div>
  );
}

/** Shrinking ring around the avatar; the visible fraction comes from `deadlineAt` only. */
function DeadlineRing({ deadlineAt, totalMs, seconds }: { deadlineAt: number; totalMs: number; seconds: number | null }) {
  const fraction = Math.max(0, Math.min(1, (deadlineAt - performance.now()) / totalMs));
  const urgent = seconds !== null && seconds <= 3;
  return (
    <div data-testid="deadline-ring" className="absolute inset-0 pointer-events-none" style={{ zIndex: 15 }}>
      <svg viewBox="0 0 36 36" className="w-full h-full absolute inset-0" style={{ transform: "rotate(-90deg)" }}>
        <circle cx="18" cy="18" r="16" fill="none" stroke={urgent ? "#ef4444" : "#eab308"} strokeWidth="2" strokeDasharray={`${fraction * 100.5} 100.5`} />
      </svg>
      {seconds !== null && (
        <span data-testid="deadline-seconds" className="absolute right-full mr-1.5 top-1/2 -translate-y-1/2 text-xs sm:text-sm" style={{ color: urgent ? "#ef4444" : "#e4e4e7", fontFamily: 'var(--font-display)' }}>{seconds}s</span>
      )}
    </div>
  );
}
