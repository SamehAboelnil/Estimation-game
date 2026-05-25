import { useEffect, useRef, useState } from "react";

interface DealingScreenProps {
  secondsRemaining: number;
  onComplete: () => void;
}

export function DealingScreen({ secondsRemaining: initialSeconds, onComplete }: DealingScreenProps) {
  const [seconds, setSeconds] = useState(initialSeconds);
  const startRef = useRef(Date.now());
  const calledRef = useRef(false);

  useEffect(() => {
    const id = setInterval(() => {
      const remaining = Math.max(0, initialSeconds - (Date.now() - startRef.current) / 1000);
      setSeconds(remaining);
      if (remaining <= 0 && !calledRef.current) {
        calledRef.current = true;
        clearInterval(id);
        onComplete();
      }
    }, 50);
    return () => clearInterval(id);
  }, [initialSeconds, onComplete]);

  const displayNum = Math.ceil(seconds);
  const isUrgent = seconds <= 3;

  return (
    <div
      data-testid="dealing-screen"
      className="absolute top-0 left-0 w-full flex items-center justify-center"
      style={{ height: "65%", zIndex: 40 }}
    >
      <div className="flex flex-col items-center gap-3">
        <span
          style={{
            color: "#a1a1aa",
            fontSize: 13,
            letterSpacing: 3,
            textTransform: "uppercase",
            fontFamily: "'Cinzel', serif",
          }}
        >
          Review Your Cards
        </span>
        <div
          className="flex items-center justify-center rounded-full"
          style={{
            width: 100,
            height: 100,
            background: isUrgent
              ? "radial-gradient(circle, rgba(239,68,68,0.2), transparent)"
              : "radial-gradient(circle, rgba(34,197,94,0.15), transparent)",
            border: `3px solid ${isUrgent ? "#ef4444" : "#22c55e"}`,
            transition: "border-color 300ms, background 300ms",
          }}
        >
          <span
            style={{
              fontFamily: "'Cinzel', serif",
              fontSize: 44,
              color: isUrgent ? "#ef4444" : "#ffffff",
              transition: "color 300ms",
            }}
          >
            {displayNum}
          </span>
        </div>
        <span style={{ color: "#666", fontSize: 12 }}>Bidding starts soon…</span>
      </div>
    </div>
  );
}
