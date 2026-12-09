interface FinalResult {
  rank: 1 | 2 | 3 | 4;
  name: string;
  avatarUrl: string;
  finalScore: number;
  isLocalPlayer: boolean;
}

interface GameEndScoreboardProps {
  results: FinalResult[];
  onPlayAgain: () => void;
  onHome: () => void;
}

const RANK_STYLES: Record<number, { bg: string; border: string; accent: string; label: string }> = {
  1: { bg: "linear-gradient(135deg, rgba(234,179,8,0.15), rgba(202,138,4,0.08))", border: "#eab308", accent: "#eab308", label: "🏆" },
  2: { bg: "linear-gradient(135deg, rgba(192,192,192,0.1), rgba(150,150,150,0.05))", border: "#999", accent: "#ccc", label: "🥈" },
  3: { bg: "linear-gradient(135deg, rgba(205,127,50,0.1), rgba(180,100,30,0.05))", border: "#b87333", accent: "#cd7f32", label: "🥉" },
  4: { bg: "rgba(40,40,40,0.5)", border: "#333", accent: "#666", label: "4th" },
};

export function GameEndScoreboard({ results, onPlayAgain, onHome }: GameEndScoreboardProps) {
  return (
    <div data-testid="game-end-scoreboard" className="w-full h-full flex items-center justify-center" style={{ background: "#0d0d0d" }}>
      <div
        className="rounded-2xl flex flex-col overflow-hidden"
        style={{ background: "#1a1a1a", maxWidth: 440, width: "94%", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}
      >
        <div className="pt-5 pb-1 text-center">
          <span style={{ color: "#a1a1aa", fontSize: 11, letterSpacing: 2, textTransform: "uppercase" }}>Game Over</span>
          <h2 style={{ fontFamily: "'Cinzel', serif", color: "#eab308", fontSize: 24, letterSpacing: 1, marginTop: 4 }}>
            Final Standings
          </h2>
        </div>

        <div className="px-5 py-4 flex flex-col gap-2">
          {results.map((r) => {
            const s = RANK_STYLES[r.rank];
            return (
              <div
                key={r.name}
                className="flex items-center gap-3 rounded-xl px-4 py-3"
                style={{
                  background: s.bg,
                  border: `1px solid ${r.isLocalPlayer ? "#eab308" : s.border}40`,
                  boxShadow: r.isLocalPlayer ? "0 0 15px rgba(234,179,8,0.15)" : "none",
                }}
              >
                <span style={{ fontSize: r.rank <= 3 ? 22 : 14, width: 32, textAlign: "center", color: s.accent }}>
                  {s.label}
                </span>
                <div
                  className="rounded-full overflow-hidden"
                  style={{ width: 36, height: 36, border: `2px solid ${s.accent}`, flexShrink: 0 }}
                >
                  <img src={r.avatarUrl} alt={r.name} className="w-full h-full object-cover" />
                </div>
                <div className="flex-1 min-w-0">
                  <span style={{ color: r.isLocalPlayer ? "#eab308" : "#e4e4e7", fontSize: 14 }}>
                    {r.name} {r.isLocalPlayer && <span style={{ fontSize: 10, color: "#a1a1aa" }}>(You)</span>}
                  </span>
                </div>
                <span style={{ color: s.accent, fontSize: 18, fontFamily: "'Cinzel', serif" }}>
                  {r.finalScore}
                </span>
              </div>
            );
          })}
        </div>

        <div className="px-5 pb-5 flex gap-3">
          <button
            onClick={onPlayAgain}
            className="flex-1 py-3 rounded-xl"
            style={{
              background: "linear-gradient(135deg, #22c55e, #16a34a)",
              color: "#fff",
              fontSize: 14,
              fontFamily: "'Cinzel', serif",
              border: "none",
              cursor: "pointer",
            }}
          >
            PLAY AGAIN
          </button>
          <button
            onClick={onHome}
            className="flex-1 py-3 rounded-xl"
            style={{
              background: "#2a2a2a",
              color: "#a1a1aa",
              fontSize: 14,
              fontFamily: "'Cinzel', serif",
              border: "1px solid #444",
              cursor: "pointer",
            }}
          >
            HOME
          </button>
        </div>
      </div>
    </div>
  );
}
