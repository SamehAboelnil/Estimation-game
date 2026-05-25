interface PlayerScore {
  name: string;
  bid: number | null;
  won: number;
  score: number;
  isActive: boolean;
}

interface ScoreWidgetProps {
  roundNumber: number;
  totalRounds: number;
  isOver: boolean;
  players: PlayerScore[];
}

export function ScoreWidget({ roundNumber, totalRounds, isOver, players }: ScoreWidgetProps) {
  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{
        background: "rgba(26,26,26,0.92)",
        border: "1px solid #333",
        backdropFilter: "blur(4px)",
        minWidth: 180,
        maxWidth: 220,
      }}
    >
      {/* Header */}
      <div className="px-3 py-1.5 flex items-center justify-between" style={{ borderBottom: "1px solid #2a2a2a" }}>
        <span style={{ color: "#eab308", fontSize: 10, fontFamily: "'Cinzel', serif", letterSpacing: 1 }}>
          {isOver ? "GAME OVER" : `R${roundNumber}/${totalRounds}`}
        </span>
      </div>

      {/* Players */}
      <div className="px-2 py-1">
        {players.map((p) => (
          <div
            key={p.name}
            className="flex items-center justify-between py-1 px-1 rounded"
            style={{
              background: p.isActive ? "rgba(234,179,8,0.1)" : "transparent",
              borderLeft: p.isActive ? "2px solid #eab308" : "2px solid transparent",
            }}
          >
            <span
              style={{
                color: p.isActive ? "#eab308" : "#a1a1aa",
                fontSize: 11,
                maxWidth: 60,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {p.name}
            </span>
            <div className="flex items-center gap-2">
              <span style={{ color: "#666", fontSize: 10 }}>
                {p.bid !== null ? `${p.won}/${p.bid}` : "—"}
              </span>
              <span style={{ color: "#e4e4e7", fontSize: 12, fontFamily: "monospace", minWidth: 28, textAlign: "right" }}>
                {p.score}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
