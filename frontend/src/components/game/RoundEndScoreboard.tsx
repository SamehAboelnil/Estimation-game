interface PlayerRoundResult {
  name: string;
  bid: number;
  won: number;
  thisRound: number;
  total: number;
  isDash: boolean;
  success: boolean;
}

interface RoundEndScoreboardProps {
  roundNumber: number;
  totalRounds: number;
  isOver: boolean;
  isSaaydeh: boolean;
  results: PlayerRoundResult[];
  onNextRound: () => void;
}

export function RoundEndScoreboard({
  roundNumber,
  totalRounds,
  isOver,
  isSaaydeh,
  results,
  onNextRound,
}: RoundEndScoreboardProps) {
  return (
    <div className="w-full h-full flex items-center justify-center" style={{ background: "#0d0d0d" }}>
      <div
        className="rounded-2xl flex flex-col overflow-hidden"
        style={{ background: "#1a1a1a", maxWidth: 500, width: "94%", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}
      >
        {/* Header */}
        <div className="pt-5 pb-2 px-5 text-center">
          <span style={{ color: "#a1a1aa", fontSize: 12, letterSpacing: 2, textTransform: "uppercase" }}>
            Round {roundNumber} of {totalRounds}
          </span>
          <h2 style={{ fontFamily: "'Cinzel', serif", color: "#fff", fontSize: 22, letterSpacing: 1, marginTop: 4 }}>
            Round Complete
          </h2>
        </div>

        {/* Sa'aydeh Banner */}
        {isSaaydeh && (
          <div className="mx-5 mb-3 py-2 rounded-lg text-center" style={{ background: "linear-gradient(135deg, #b91c1c, #991b1b)", border: "1px solid #dc2626" }}>
            <span style={{ color: "#fca5a5", fontSize: 13, fontFamily: "'Cinzel', serif", letterSpacing: 2 }}>
              ☠️ SA'AYDEH — Everyone Failed!
            </span>
          </div>
        )}

        {/* Table Header */}
        <div className="px-5 pb-1">
          <div className="grid grid-cols-5 gap-1 py-2" style={{ borderBottom: "1px solid #333" }}>
            {["Player", "Bid", "Won", "±Pts", "Total"].map((h) => (
              <span key={h} className="text-center" style={{ color: "#666", fontSize: 10, textTransform: "uppercase", letterSpacing: 1 }}>
                {h}
              </span>
            ))}
          </div>
        </div>

        {/* Player Rows */}
        <div className="px-5 pb-4">
          {results.map((r) => (
            <div
              key={r.name}
              className="grid grid-cols-5 gap-1 py-2 rounded-lg mb-1"
              style={{
                background: r.success ? "rgba(34,197,94,0.08)" : "rgba(239,68,68,0.08)",
                border: `1px solid ${r.success ? "rgba(34,197,94,0.2)" : "rgba(239,68,68,0.15)"}`,
                padding: "8px 6px",
              }}
            >
              <span className="text-center" style={{ color: "#e4e4e7", fontSize: 13 }}>
                {r.name}
              </span>
              <span className="text-center" style={{ color: "#a1a1aa", fontSize: 13 }}>{r.bid}</span>
              <span className="text-center" style={{ color: "#a1a1aa", fontSize: 13 }}>{r.won}</span>
              <span
                className="text-center"
                style={{ color: r.thisRound >= 0 ? "#22c55e" : "#ef4444", fontSize: 13 }}
              >
                {r.thisRound >= 0 ? "+" : ""}{r.thisRound}
              </span>
              <span className="text-center" style={{ color: "#eab308", fontSize: 13, fontFamily: "'Cinzel', serif" }}>
                {r.total}
              </span>
            </div>
          ))}
        </div>

        {/* Button */}
        <div className="px-5 pb-5">
          <button
            onClick={onNextRound}
            className="w-full py-3 rounded-xl"
            style={{
              background: isOver ? "linear-gradient(135deg, #eab308, #ca8a04)" : "linear-gradient(135deg, #22c55e, #16a34a)",
              color: isOver ? "#000" : "#fff",
              fontSize: 15,
              fontFamily: "'Cinzel', serif",
              letterSpacing: 1.5,
              border: "none",
              cursor: "pointer",
            }}
          >
            {isOver ? "VIEW FINAL RESULTS" : "NEXT ROUND"}
          </button>
        </div>
      </div>
    </div>
  );
}
