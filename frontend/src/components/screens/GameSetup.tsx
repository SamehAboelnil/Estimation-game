import { useState, useCallback } from "react";
import { ChevronLeft, ChevronRight, RotateCcw, Play, Eye, EyeOff, MessageCircleOff, Lock, Copy, Check, Globe } from "lucide-react";
import { useRoomStore } from "../../store/roomStore";
import { useAuthStore } from "../../store/authStore";

type GameMode = "MICRO" | "MINI" | "FULL";
type PlayerMode = "SINGLE" | "COUPLE";

export function GameSetup() {
  const createRoom = useRoomStore((s) => s.createRoom);
  const reset = useRoomStore((s) => s.reset);
  const user = useAuthStore((s) => s.user);

  const [gameMode, setGameMode] = useState<GameMode>("FULL");
  const [playerMode, setPlayerMode] = useState<PlayerMode>("SINGLE");
  const [classicCalc, setClassicCalc] = useState(false);
  const [timePerTurn, setTimePerTurn] = useState(10);
  const [chatEnabled, setChatEnabled] = useState(true);
  const [spectateEnabled, setSpectateEnabled] = useState(true);
  const [hasPassword, setHasPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Generate a stable invite code preview for the session
  const [previewCode] = useState(() => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    return Array.from({ length: 7 }, (_, i) => i === 3 ? "-" : chars[Math.floor(Math.random() * chars.length)]).join("");
  });

  const copyCode = useCallback(() => {
    void navigator.clipboard.writeText(previewCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [previewCode]);

  const gameModeInfo: Record<GameMode, string> = {
    MICRO: "6 Rounds (4 Normal + 2 Colors), all players against each others",
    MINI: "10 Rounds (7 Normal + 3 Colors), all players against each others",
    FULL: "18 Rounds (13 Normal + 5 Colors), all players against each others",
  };

  async function handleStart() {
    setLoading(true);
    setError(null);
    try {
      const username = user?.username ?? 'Player';
      await createRoom({ is_private: hasPassword, turn_seconds: timePerTurn, username, chat_enabled: chatEnabled, user_id: user?.id });
    } catch {
      setError('Failed to create room. Try again.');
      setLoading(false);
    }
  }

  return (
    <div className="w-full h-full flex items-center justify-center p-4 overflow-auto" style={{ background: "linear-gradient(180deg, #1a1a1a 0%, #0d0d0d 100%)" }}>
      <div className="relative w-full max-w-4xl">
        {/* Reset & Back */}
        <div className="absolute -left-16 top-0 flex flex-col gap-3">
          <button className="w-12 h-12 rounded-xl flex flex-col items-center justify-center" style={{ background: "#222", border: "1px solid #333", color: "#a1a1aa", cursor: "pointer" }}>
            <RotateCcw className="w-5 h-5" /><span style={{ fontSize: 12, marginTop: 2 }}>Reset</span>
          </button>
          <button onClick={reset} className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ background: "#222", border: "1px solid #333", color: "#a1a1aa", cursor: "pointer" }}>
            <ChevronLeft className="w-6 h-6" />
          </button>
        </div>

        <div className="rounded-2xl p-6 grid grid-cols-2 gap-6" style={{ background: "#1a1a1a", border: "1px solid #2a2a2a" }}>
          {/* Game Mode */}
          <div>
            <h3 style={{ color: "#eab308", fontSize: 14, fontFamily: 'var(--font-display)', marginBottom: 12 }}>Game Mode</h3>
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                {(["MICRO", "MINI", "FULL"] as GameMode[]).map((mode) => (
                  <button key={mode} onClick={() => setGameMode(mode)} className="px-4 py-1.5 rounded-lg transition-all" style={{
                    fontSize: 13, fontFamily: 'var(--font-display)',
                    background: gameMode === mode ? "linear-gradient(135deg, #22c55e, #16a34a)" : "#222",
                    color: gameMode === mode ? "#fff" : "#a1a1aa",
                    border: `1px solid ${gameMode === mode ? "#22c55e" : "#333"}`,
                  }}>
                    {mode}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                {(["SINGLE", "COUPLE"] as PlayerMode[]).map((mode) => (
                  <button key={mode} onClick={() => setPlayerMode(mode)} className="px-4 py-1.5 rounded-lg" style={{
                    fontSize: 13, fontFamily: 'var(--font-display)',
                    background: playerMode === mode ? "linear-gradient(135deg, #22c55e, #16a34a)" : "#222",
                    color: playerMode === mode ? "#fff" : "#a1a1aa",
                    border: `1px solid ${playerMode === mode ? "#22c55e" : "#333"}`,
                  }}>
                    {mode}
                  </button>
                ))}
                <label className="flex items-center gap-1.5 ml-2 cursor-pointer" style={{ fontSize: 12, color: "#a1a1aa" }}>
                  <input type="checkbox" checked={classicCalc} onChange={() => setClassicCalc(!classicCalc)} className="rounded" />
                  CLASSIC Calculations
                </label>
              </div>
              <p style={{ fontSize: 12, color: "#666", marginTop: 4 }}>{gameModeInfo[gameMode]}</p>
            </div>

            <h3 style={{ color: "#eab308", fontSize: 14, fontFamily: 'var(--font-display)', marginTop: 20, marginBottom: 12 }}>Rank</h3>
            <div className="flex items-center gap-4">
              <button style={{ color: "#555" }}><ChevronLeft className="w-5 h-5" /></button>
              <div className="w-16 h-16 rounded-full flex items-center justify-center" style={{ background: "#222", border: "2px solid #333" }}>
                <span style={{ fontSize: 24 }}>♠</span>
              </div>
              <button style={{ color: "#555" }}><ChevronRight className="w-5 h-5" /></button>
            </div>
          </div>

          {/* Cards & Time */}
          <div>
            <h3 style={{ color: "#eab308", fontSize: 14, fontFamily: 'var(--font-display)', marginBottom: 12 }}>Cards</h3>
            <div className="flex items-center gap-4">
              <button style={{ color: "#555" }}><ChevronLeft className="w-5 h-5" /></button>
              <div className="flex -space-x-3">
                {["10♦", "Q♦", "K♠", "A♥"].map((c, i) => (
                  <div key={i} className="w-10 h-14 rounded flex items-center justify-center" style={{ background: "linear-gradient(145deg, #fff, #f0f0f0)", border: "1px solid #d4d4d4", color: "#1a1a2e", fontSize: 12 }}>
                    {c}
                  </div>
                ))}
              </div>
              <button style={{ color: "#555" }}><ChevronRight className="w-5 h-5" /></button>
            </div>

            <div className="grid grid-cols-2 gap-4 mt-4">
              <div>
                <h3 style={{ color: "#eab308", fontSize: 14, fontFamily: 'var(--font-display)', marginBottom: 12 }}>Time</h3>
                <div className="flex items-center gap-4">
                  <button onClick={() => setTimePerTurn(Math.max(5, timePerTurn - 5))} style={{ color: "#555" }}><ChevronLeft className="w-5 h-5" /></button>
                  <div className="flex items-center gap-1">
                    <span style={{ fontSize: 28, fontFamily: 'var(--font-display)', color: "#e4e4e7" }}>{timePerTurn}</span>
                    <span style={{ color: "#eab308", fontSize: 20 }}>⚡</span>
                  </div>
                  <button onClick={() => setTimePerTurn(Math.min(30, timePerTurn + 5))} style={{ color: "#555" }}><ChevronRight className="w-5 h-5" /></button>
                </div>
              </div>
              <div>
                <h3 style={{ color: "#eab308", fontSize: 14, fontFamily: 'var(--font-display)', marginBottom: 12 }}>Table</h3>
                <div className="flex items-center gap-4">
                  <button style={{ color: "#555" }}><ChevronLeft className="w-5 h-5" /></button>
                  <div className="w-16 h-16 rounded-xl flex items-center justify-center" style={{ background: "radial-gradient(circle, #2d5a27, #14532d)", border: "2px solid #22c55e33" }}>
                    <span style={{ fontSize: 24 }}>♣</span>
                  </div>
                  <button style={{ color: "#555" }}><ChevronRight className="w-5 h-5" /></button>
                </div>
              </div>
            </div>
          </div>

          {/* Visibility + Settings Row */}
          <div className="col-span-2 pt-4" style={{ borderTop: "1px solid #2a2a2a" }}>
            <div className="flex items-start justify-between gap-6">
              {/* Visibility section */}
              <div className="flex-1">
                <h3 style={{ color: "#eab308", fontSize: 14, fontFamily: 'var(--font-display)', marginBottom: 8 }}>Visibility</h3>
                <div className="flex gap-2 mb-3">
                  <button
                    onClick={() => setHasPassword(false)}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg"
                    style={{
                      fontSize: 12, fontFamily: 'var(--font-display)',
                      background: !hasPassword ? "rgba(34,197,94,0.15)" : "#222",
                      border: `1px solid ${!hasPassword ? "#22c55e" : "#333"}`,
                      color: !hasPassword ? "#22c55e" : "#a1a1aa",
                    }}
                  >
                    <Globe className="w-3.5 h-3.5" /> Public
                  </button>
                  <button
                    onClick={() => setHasPassword(true)}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg"
                    style={{
                      fontSize: 12, fontFamily: 'var(--font-display)',
                      background: hasPassword ? "rgba(234,179,8,0.15)" : "#222",
                      border: `1px solid ${hasPassword ? "#eab308" : "#333"}`,
                      color: hasPassword ? "#eab308" : "#a1a1aa",
                    }}
                  >
                    <Lock className="w-3.5 h-3.5" /> Private
                  </button>
                </div>
                {!hasPassword ? (
                  <p style={{ fontSize: 12, color: "#666" }}>Anyone can join via Quick Join</p>
                ) : (
                  <div>
                    <p style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>Share the code to let friends join</p>
                    <div className="flex items-center gap-2">
                      <span className="px-3 py-1.5 rounded-lg" style={{ background: "#111", border: "1px solid #333", color: "#eab308", fontSize: 15, fontFamily: "monospace", letterSpacing: 3 }}>
                        {previewCode}
                      </span>
                      <button
                        onClick={copyCode}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg"
                        style={{ fontSize: 12, background: "#222", border: "1px solid #333", color: copied ? "#22c55e" : "#a1a1aa" }}
                      >
                        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copied ? "Copied!" : "Copy"}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Settings */}
              <div>
                <h3 style={{ color: "#eab308", fontSize: 14, fontFamily: 'var(--font-display)', marginBottom: 8 }}>Settings</h3>
                <div className="flex gap-2">
                  <button onClick={() => setChatEnabled(!chatEnabled)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg" style={{
                    fontSize: 12, background: chatEnabled ? "rgba(34,197,94,0.15)" : "rgba(239,68,68,0.1)",
                    border: `1px solid ${chatEnabled ? "#22c55e33" : "#ef444433"}`,
                    color: chatEnabled ? "#22c55e" : "#ef4444",
                  }}>
                    <MessageCircleOff className="w-4 h-4" /> Chat {chatEnabled ? "On" : "Off"}
                  </button>
                  <button onClick={() => setSpectateEnabled(!spectateEnabled)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg" style={{
                    fontSize: 12, background: spectateEnabled ? "rgba(34,197,94,0.15)" : "#222",
                    border: `1px solid ${spectateEnabled ? "#22c55e33" : "#333"}`,
                    color: spectateEnabled ? "#22c55e" : "#a1a1aa",
                  }}>
                    {spectateEnabled ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />} Spectate {spectateEnabled ? "On" : "Off"}
                  </button>
                </div>
                {error && <p style={{ color: "#ef4444", fontSize: 12, marginTop: 8 }}>{error}</p>}
              </div>
            </div>
            <button
              onClick={() => void handleStart()}
              disabled={loading}
              className="px-8 py-3 rounded-xl flex items-center gap-2"
              style={{
                background: loading ? "#2a2a2a" : "linear-gradient(135deg, #22c55e, #16a34a)",
                color: loading ? "#666" : "#fff",
                fontSize: 17, fontFamily: 'var(--font-display)', border: "none",
                cursor: loading ? "not-allowed" : "pointer",
                boxShadow: loading ? "none" : "0 4px 15px rgba(34,197,94,0.3)",
              }}
            >
              <Play className="w-6 h-6" style={{ fill: loading ? "#666" : "#fff" }} />
              {loading ? "Creating..." : "Start Game"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
