interface TrumpIndicatorProps {
  trumpSymbol: string;
  balance: number;
}

export function TrumpIndicator({ trumpSymbol, balance }: TrumpIndicatorProps) {
  const suitColor = ["♥", "♦"].includes(trumpSymbol) ? "#ef4444" : trumpSymbol === "☀️" ? "#eab308" : "#fff";
  const balanceColor = balance > 0 ? "#22c55e" : balance < 0 ? "#ef4444" : "#eab308";
  const balanceLabel = balance > 0 ? `+${balance}` : `${balance}`;

  return (
    <div
      className="inline-flex items-center gap-2 rounded-xl px-3 py-1.5"
      style={{
        background: "rgba(26,26,26,0.9)",
        border: "1px solid #333",
        backdropFilter: "blur(4px)",
      }}
    >
      <span style={{ fontSize: 18, color: suitColor }}>{trumpSymbol}</span>
      <div style={{ width: 1, height: 18, background: "#444" }} />
      <span
        style={{
          fontSize: 13,
          fontFamily: "monospace",
          color: balanceColor,
        }}
      >
        {balanceLabel}
      </span>
    </div>
  );
}
