import { useState, useEffect, useRef } from "react";

interface WinnerConfirmModalProps {
  currentBid: number;
  currentSuit: string;
  timerSeconds: number;
  onConfirm: (bid: number) => void;
  onRaise: (bid: number) => void;
}

const SUITS = [
  { symbol: "☀️", color: "#facc15" },
  { symbol: "♠", color: "#ffffff" },
  { symbol: "♥", color: "#ef4444" },
  { symbol: "♦", color: "#ef4444" },
  { symbol: "♣", color: "#ffffff" },
];

export function WinnerConfirmModal({
  currentBid,
  currentSuit,
  timerSeconds,
  onConfirm,
  onRaise,
}: WinnerConfirmModalProps) {
  const [selected, setSelected] = useState(currentBid);
  const [timeLeft, setTimeLeft] = useState(timerSeconds);
  const startRef = useRef(Date.now());

  useEffect(() => {
    const id = setInterval(() => {
      const remaining = Math.max(0, timerSeconds - (Date.now() - startRef.current) / 1000);
      setTimeLeft(remaining);
      if (remaining <= 0) clearInterval(id);
    }, 50);
    return () => clearInterval(id);
  }, [timerSeconds]);

  const isRaising = selected > currentBid;
  const pct = (timeLeft / timerSeconds) * 100;
  const timerColor = pct > 50 ? "#22c55e" : pct > 25 ? "#eab308" : "#ef4444";

  return (
    <div
      className="absolute top-0 left-0 w-full flex items-center justify-center"
      style={{ height: "65%", background: "rgba(0,0,0,0.65)", backdropFilter: "blur(2px)", zIndex: 50 }}
    >
      <div
        className="rounded-2xl flex flex-col overflow-hidden"
        style={{ background: "#1a1a1a", maxWidth: 400, width: "94%", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}
      >
        <div className="pt-5 pb-1 px-5 text-center">
          <h2 style={{ fontFamily: "'Cinzel', serif", color: "#fff", fontSize: 21, letterSpacing: 1 }}>
            You won the bid!
          </h2>
        </div>
        <div className="text-center pb-3">
          <span style={{ color: "#a1a1aa", fontSize: 13 }}>Raise your bid or confirm?</span>
        </div>

        {/* Number Grid 0–13 */}
        <div className="px-4 pb-3">
          <div className="grid grid-cols-7 gap-[6px]">
            {Array.from({ length: 14 }, (_, i) => {
              const disabled = i < currentBid;
              const isSel = selected === i;
              return (
                <button
                  key={i}
                  disabled={disabled}
                  onClick={() => setSelected(i)}
                  className="rounded-lg transition-all duration-150 flex items-center justify-center"
                  style={{
                    aspectRatio: "1",
                    fontSize: 15,
                    fontFamily: "'Cinzel', serif",
                    cursor: disabled ? "not-allowed" : "pointer",
                    background: isSel ? "#fff" : disabled ? "#222" : "#333",
                    color: isSel ? "#000" : disabled ? "#444" : "#e4e4e7",
                    border: isSel ? "2px solid #fff" : disabled ? "1px solid #2a2a2a" : "1px solid #444",
                    transform: isSel ? "scale(1.12)" : "scale(1)",
                    opacity: disabled ? 0.35 : 1,
                    zIndex: isSel ? 2 : 1,
                  }}
                >
                  {i}
                </button>
              );
            })}
          </div>
        </div>

        {/* Suit Row — all locked except winner */}
        <div className="px-4 pb-3 flex gap-2 justify-center">
          {SUITS.map((s) => {
            const isWinner = s.symbol === currentSuit;
            return (
              <div
                key={s.symbol}
                className="rounded-lg flex items-center justify-center"
                style={{
                  width: 46,
                  height: 38,
                  fontSize: s.symbol === "☀️" ? 17 : 21,
                  background: isWinner ? "#2a2a2a" : "#1f1f1f",
                  color: isWinner ? s.color : "#333",
                  border: isWinner ? `2px solid ${s.color}` : "1px solid #2a2a2a",
                  opacity: isWinner ? 1 : 0.3,
                  boxShadow: isWinner ? `0 0 10px ${s.color}33` : "none",
                }}
              >
                {s.symbol}
              </div>
            );
          })}
        </div>

        {/* Two Buttons */}
        <div className="px-4 pb-3 flex gap-3">
          <button
            onClick={() => onConfirm(selected)}
            className="flex-1 py-3 rounded-xl flex items-center justify-center gap-2"
            style={{
              background: "linear-gradient(135deg, #eab308, #ca8a04)",
              color: "#000",
              fontSize: 14,
              fontFamily: "'Cinzel', serif",
              border: "none",
              cursor: "pointer",
            }}
          >
            ✓ Confirm bid
          </button>
          <button
            disabled={!isRaising}
            onClick={() => isRaising && onRaise(selected)}
            className="flex-1 py-3 rounded-xl flex items-center justify-center gap-2"
            style={{
              background: isRaising ? "linear-gradient(135deg, #ef4444, #dc2626)" : "#2a2a2a",
              color: isRaising ? "#fff" : "#555",
              fontSize: 14,
              fontFamily: "'Cinzel', serif",
              border: "none",
              cursor: isRaising ? "pointer" : "not-allowed",
            }}
          >
            ↑ Raise
          </button>
        </div>

        <div className="px-4 pb-4 pt-1">
          <div className="rounded-full overflow-hidden" style={{ height: 5, background: "#2a2a2a" }}>
            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: timerColor, transition: "width 100ms linear" }} />
          </div>
        </div>
      </div>
    </div>
  );
}
