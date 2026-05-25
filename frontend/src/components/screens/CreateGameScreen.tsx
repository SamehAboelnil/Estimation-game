import { useState } from "react";
import { ArrowLeft, Zap, Minus, Plus, Play } from "lucide-react";
import { useRoomStore } from "../../store/roomStore";
import { useAuthStore } from "../../store/authStore";

type GameMode = "FULL" | "SINGLE";

export interface GameConfig {
  gameMode: GameMode;
  isPublic: boolean;
  timePerTurn: number;
}

export interface CreateGameScreenProps {
  onBack?: () => void;
  onStartGame?: (config: GameConfig) => void;
}

export default function CreateGameScreen({ onBack, onStartGame }: CreateGameScreenProps) {
  const [gameMode, setGameMode] = useState<GameMode>("FULL");
  const [isPublic, setIsPublic] = useState(true);
  const [timePerTurn, setTimePerTurn] = useState(10);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createRoom = useRoomStore((s) => s.createRoom);
  const user = useAuthStore((s) => s.user);
  const username = user?.username ?? "Player";

  const handleStartGame = async () => {
    setLoading(true);
    setError(null);
    try {
      await createRoom({ is_private: !isPublic, turn_seconds: timePerTurn, username, user_id: user?.id });
      onStartGame?.({ gameMode, isPublic, timePerTurn });
    } catch {
      setError("Failed to create room. Try again.");
      setLoading(false);
    }
  };

  const incrementTime = () => {
    setTimePerTurn((prev) => Math.min(60, prev + 5));
  };

  const decrementTime = () => {
    setTimePerTurn((prev) => Math.max(5, prev - 5));
  };

  return (
    <div className="w-full h-full flex flex-col" style={{ background: "#0a0a0a" }}>
      {/* Header */}
      <div className="relative flex items-center justify-center px-4 py-4 sm:py-5 md:py-6" style={{ borderBottom: "1px solid #222" }}>
        <button onClick={onBack} className="absolute left-4 flex items-center gap-2 px-3 py-2 sm:px-4 sm:py-2 rounded-lg transition-all" style={{ background: "rgba(212,175,55,0.1)", border: "1px solid #d4af37", color: "#d4af37" }}>
          <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="text-xs sm:text-sm md:text-base" style={{ fontFamily: "'Cinzel', serif" }}>BACK</span>
        </button>
        <h1 className="text-xl sm:text-2xl md:text-3xl" style={{ color: "#fff", fontFamily: "'Cinzel', serif", letterSpacing: 4, fontWeight: 600 }}>NEW GAME</h1>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 sm:py-8 md:px-8 md:py-10">
        <div className="max-w-3xl mx-auto space-y-6 sm:space-y-8 md:space-y-10">
          {/* Game Mode */}
          <div>
            <h2 className="text-xs sm:text-sm md:text-base mb-3 sm:mb-4" style={{ color: "#888", textTransform: "uppercase", letterSpacing: 2, fontFamily: "'Cinzel', serif" }}>GAME MODE</h2>
            <div className="flex gap-3 sm:gap-4 mb-3">
              <button onClick={() => setGameMode("FULL")} className="flex-1 py-3 sm:py-4 md:py-5 rounded-lg transition-all" style={{
                background: gameMode === "FULL" ? "linear-gradient(135deg, #ef4444, #dc2626)" : "#1a1a1a",
                border: `2px solid ${gameMode === "FULL" ? "#ef4444" : "#333"}`,
                color: "#fff",
                fontSize: "clamp(16px, 1.5vw, 22px)",
                fontFamily: "'Cinzel', serif",
                fontWeight: 700,
              }}>
                FULL
              </button>
              <button onClick={() => setGameMode("SINGLE")} className="flex-1 py-3 sm:py-4 md:py-5 rounded-lg transition-all" style={{
                background: gameMode === "SINGLE" ? "linear-gradient(135deg, #ef4444, #dc2626)" : "#1a1a1a",
                border: `2px solid ${gameMode === "SINGLE" ? "#ef4444" : "#333"}`,
                color: "#fff",
                fontSize: "clamp(16px, 1.5vw, 22px)",
                fontFamily: "'Cinzel', serif",
                fontWeight: 700,
              }}>
                SINGLE
              </button>
            </div>
            <p className="text-xs sm:text-sm" style={{ color: "#666", fontStyle: "italic" }}>
              {gameMode === "FULL"
                ? "In addition to normal 13 colours, I'll reveal all 16 suit"
                : "Single player mode with custom rules"}
            </p>
          </div>

          {/* Visibility */}
          <div>
            <h2 className="text-xs sm:text-sm md:text-base mb-3 sm:mb-4" style={{ color: "#888", textTransform: "uppercase", letterSpacing: 2, fontFamily: "'Cinzel', serif" }}>VISIBILITY</h2>
            <div className="rounded-lg px-4 py-4 sm:px-5 sm:py-5 md:px-6 md:py-6 flex items-center justify-between" style={{ background: "#1a1a1a", border: "1px solid #333" }}>
              <div>
                <p className="text-base sm:text-lg md:text-xl mb-1" style={{ color: "#fff", fontFamily: "'Cinzel', serif", fontWeight: 600 }}>PUBLIC GAME</p>
                <p className="text-xs sm:text-sm" style={{ color: "#666" }}>Anyone can join via Quick Join</p>
              </div>
              <button data-testid="visibility-toggle" onClick={() => setIsPublic(!isPublic)} className="relative flex-shrink-0 rounded-full transition-all" style={{ width: "clamp(52px, 6vw, 64px)", height: "clamp(28px, 3.2vw, 36px)", background: isPublic ? "#22c55e" : "#333", border: "2px solid #444" }}>
                <div className="absolute top-1/2 -translate-y-1/2 rounded-full transition-all" style={{
                  width: "clamp(20px, 2.4vw, 28px)",
                  height: "clamp(20px, 2.4vw, 28px)",
                  background: "#fff",
                  left: isPublic ? "calc(100% - clamp(22px, 2.6vw, 30px))" : "2px",
                }} />
              </button>
            </div>
          </div>

          {/* Time Per Turn */}
          <div>
            <h2 className="text-xs sm:text-sm md:text-base mb-3 sm:mb-4" style={{ color: "#888", textTransform: "uppercase", letterSpacing: 2, fontFamily: "'Cinzel', serif" }}>TIME PER TURN</h2>
            <div className="rounded-lg px-6 py-8 sm:px-8 sm:py-10 md:px-10 md:py-12 flex items-center justify-center gap-6 sm:gap-8 md:gap-12" style={{ background: "#1a1a1a", border: "1px solid #333" }}>
              <button data-testid="time-decrease" onClick={decrementTime} disabled={timePerTurn <= 5} className="w-10 h-10 sm:w-12 sm:h-12 md:w-14 md:h-14 rounded-lg flex items-center justify-center transition-all" style={{ background: "#2a2a2a", border: "1px solid #444", color: "#d4af37" }}>
                <Minus className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7" />
              </button>
              <div className="flex flex-col items-center">
                <div data-testid="time-value" className="flex items-center gap-2 mb-2">
                  <span className="text-4xl sm:text-5xl md:text-6xl lg:text-7xl" style={{ color: "#fff", fontFamily: "'Cinzel', serif", fontWeight: 700 }}>{timePerTurn}</span>
                  <Zap className="w-6 h-6 sm:w-8 sm:h-8 md:w-10 md:h-10" style={{ color: "#eab308", fill: "#eab308" }} />
                </div>
                <p className="text-xs sm:text-sm md:text-base" style={{ color: "#888", textTransform: "uppercase", letterSpacing: 3 }}>SECONDS</p>
              </div>
              <button data-testid="time-increase" onClick={incrementTime} disabled={timePerTurn >= 60} className="w-10 h-10 sm:w-12 sm:h-12 md:w-14 md:h-14 rounded-lg flex items-center justify-center transition-all" style={{ background: "#2a2a2a", border: "1px solid #444", color: "#d4af37" }}>
                <Plus className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Error toast */}
      {error && (
        <div style={{
          margin: "0 16px",
          padding: "10px 14px", borderRadius: 10,
          background: "rgba(231,76,60,0.15)",
          border: "1px solid rgba(231,76,60,0.4)",
          color: "#e74c3c", fontSize: 12, textAlign: "center",
          letterSpacing: 0.5, flexShrink: 0,
        }}>
          {error}
        </div>
      )}

      {/* Start Button */}
      <div className="p-3 sm:p-4 md:p-5" style={{ borderTop: "1px solid #222" }}>
        <button onClick={handleStartGame} disabled={loading} className="w-full py-4 sm:py-5 md:py-6 rounded-xl flex items-center justify-center gap-3 transition-all" style={{ background: loading ? "rgba(34,197,94,0.5)" : "linear-gradient(135deg, #22c55e, #16a34a)", border: "none", cursor: loading ? "default" : "pointer" }}>
          {loading ? (
            <span style={{ color: "#fff", fontFamily: "'Cinzel', serif", fontWeight: 700, letterSpacing: 2, fontSize: "clamp(16px, 1.5vw, 22px)" }}>Creating...</span>
          ) : (
            <>
              <Play className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7" style={{ color: "#fff", fill: "#fff" }} />
              <span className="text-lg sm:text-xl md:text-2xl" style={{ color: "#fff", fontFamily: "'Cinzel', serif", fontWeight: 700, letterSpacing: 2 }}>START GAME</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
