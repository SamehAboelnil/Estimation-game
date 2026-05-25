import { useState, useEffect, useRef } from "react";

interface EstimationModalProps {
  trumpSuit: string;
  trumpName: string;
  maxTricks: number;
  bidsSoFar: number[];
  timerSeconds: number;
  onConfirm: (estimate: number) => void;
}

export function EstimationModal({
  trumpSuit,
  trumpName,
  maxTricks,
  bidsSoFar,
  timerSeconds,
  onConfirm,
}: EstimationModalProps) {
  const [selected, setSelected] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState(timerSeconds);
  const startRef = useRef(Date.now());

  useEffect(() => {
    const id = setInterval(() => {
      const elapsed = (Date.now() - startRef.current) / 1000;
      const remaining = Math.max(0, timerSeconds - elapsed);
      setTimeLeft(remaining);
      if (remaining <= 0) clearInterval(id);
    }, 50);
    return () => clearInterval(id);
  }, [timerSeconds]);

  const bidSum = bidsSoFar.reduce((a, b) => a + b, 0);
  const isRestricted = (n: number) => bidSum + n === 13;
  const pct = (timeLeft / timerSeconds) * 100;
  const timerColor = pct > 50 ? "#22c55e" : pct > 25 ? "#eab308" : "#ef4444";
  const suitColor = ["♥", "♦"].includes(trumpSuit) ? "#ef4444" : "#ffffff";

  return (
    <div
      data-testid="estimation-modal"
      className="absolute top-0 left-0 w-full flex items-center justify-center"
      style={{ height: "65%", background: "rgba(0,0,0,0.65)", backdropFilter: "blur(2px)", zIndex: 50 }}
    >
      <div
        className="rounded-2xl flex flex-col overflow-hidden"
        style={{ background: "#1a1a1a", maxWidth: 380, width: "92%", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}
      >
        <div className="pt-5 pb-1 px-5 text-center">
          <h2 style={{ fontFamily: "'Cinzel', serif", color: "#fff", fontSize: 21, letterSpacing: 1 }}>
            Your Estimation
          </h2>
        </div>
        <div className="text-center pb-3">
          <span style={{ color: "#a1a1aa", fontSize: 13 }}>
            Trump: <span style={{ color: suitColor }}>{trumpSuit}</span> {trumpName} — Max: {maxTricks} tricks
          </span>
        </div>

        <div className="px-4 pb-4">
          <div className="grid grid-cols-7 gap-[6px]">
            {Array.from({ length: maxTricks + 1 }, (_, i) => {
              const restricted = isRestricted(i);
              const isSel = selected === i;
              return (
                <button
                  key={i}
                  disabled={restricted}
                  onClick={() => setSelected(i)}
                  className="rounded-lg transition-all duration-150 flex items-center justify-center"
                  style={{
                    aspectRatio: "1",
                    fontSize: 16,
                    fontFamily: "'Cinzel', serif",
                    cursor: restricted ? "not-allowed" : "pointer",
                    background: isSel ? "#fff" : restricted ? "#222" : "#333",
                    color: isSel ? "#000" : restricted ? "#444" : "#e4e4e7",
                    border: isSel ? "2px solid #fff" : restricted ? "1px solid #2a2a2a" : "1px solid #444",
                    transform: isSel ? "scale(1.12)" : "scale(1)",
                    opacity: restricted ? 0.35 : 1,
                    zIndex: isSel ? 2 : 1,
                  }}
                >
                  {i}
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-4 pb-3">
          <button
            disabled={selected === null}
            onClick={() => selected !== null && onConfirm(selected)}
            className="w-full py-3 rounded-xl transition-all duration-200"
            style={{
              background: selected !== null ? "linear-gradient(135deg, #22c55e, #16a34a)" : "#2a2a2a",
              color: selected !== null ? "#fff" : "#555",
              fontSize: 15,
              fontFamily: "'Cinzel', serif",
              letterSpacing: 1.5,
              cursor: selected !== null ? "pointer" : "not-allowed",
              border: "none",
            }}
          >
            CONFIRM
          </button>
        </div>

        <div className="px-4 pb-4">
          <div className="rounded-full overflow-hidden" style={{ height: 5, background: "#2a2a2a" }}>
            <div
              className="h-full rounded-full"
              style={{ width: `${pct}%`, background: timerColor, transition: "width 100ms linear, background 300ms" }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
