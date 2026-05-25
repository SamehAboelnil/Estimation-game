interface TurnTimerProps {
  secondsRemaining: number;
  totalSeconds: number;
  isMyTurn: boolean;
  activePlayerName: string;
}

export function TurnTimer({ secondsRemaining, totalSeconds, isMyTurn, activePlayerName }: TurnTimerProps) {
  const pct = Math.max(0, (secondsRemaining / totalSeconds) * 100);
  const isUrgent = secondsRemaining <= 5;

  const barColor = isMyTurn
    ? isUrgent ? "#ef4444" : "#22c55e"
    : isUrgent ? "#ef4444" : "#3b82f6";

  return (
    <div className="w-full px-4 py-2">
      <div className="flex items-center justify-between mb-1">
        <span style={{ color: isMyTurn ? "#22c55e" : "#a1a1aa", fontSize: 11, fontFamily: "'Cinzel', serif" }}>
          {isMyTurn ? "YOUR TURN" : `${activePlayerName}'s turn`}
        </span>
        <span
          style={{
            color: isUrgent ? "#ef4444" : "#a1a1aa",
            fontSize: 12,
            fontFamily: "monospace",
          }}
        >
          {Math.ceil(secondsRemaining)}s
        </span>
      </div>
      <div className="rounded-full overflow-hidden" style={{ height: isMyTurn ? 6 : 4, background: "#2a2a2a", transition: "height 200ms" }}>
        <div
          className="h-full rounded-full"
          style={{
            width: `${pct}%`,
            background: barColor,
            transition: "width 100ms linear, background 300ms",
            boxShadow: isUrgent ? `0 0 8px ${barColor}` : "none",
          }}
        />
      </div>
    </div>
  );
}
