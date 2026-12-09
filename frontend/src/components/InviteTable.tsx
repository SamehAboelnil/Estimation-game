import { useState, useEffect, useMemo } from "react";
import { toast } from "sonner";
import { Settings, Info, Calendar, MessageCircle, Send, Clock, Copy, Check } from "lucide-react";
import { useRoomStore } from "../store/roomStore";
import { PlayingCard } from "./game/PlayingCard";
import { playersFromRoom } from "../lib/tableHelpers";
import { useTableStore } from "../store/tableStore";
import { PlayerAvatar } from "./game/PlayerAvatar";
import { ChatPanel } from "./ChatPanel";
import { BRAND_NAME } from "../config/brand";

export function InviteTable() {
  const room = useTableStore((s) => s.room);
  const players = useMemo(() => playersFromRoom(room), [room]);

  const [gameTime, setGameTime] = useState(0);
  const [codeCopied, setCodeCopied] = useState(false);
  const [copied, setCopied] = useState(false);
  const [countdown, setCountdown] = useState(60);

  const storeInviteCode = useRoomStore((s) => s.inviteCode);
  const gameCode = storeInviteCode ?? "---";
  const roomId = useRoomStore((s) => s.roomId);

  const canShare = typeof navigator.share === "function";
  const joinUrl = `${window.location.origin}/join/${roomId}`;
  const shareText = `Join my ${BRAND_NAME} game: ${joinUrl}`;

  useEffect(() => {
    const t = setInterval(() => setGameTime((p) => p + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setCountdown((p) => Math.max(0, p - 1)), 1000);
    return () => clearInterval(t);
  }, []);

  const formatTime = (s: number) =>
    `${Math.floor(s / 60).toString().padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;

  const handleCopyCode = () => {
    void navigator.clipboard.writeText(gameCode);
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 2000);
  };

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const el = document.createElement("textarea");
      el.value = joinUrl;
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  async function handleInvite() {
    try {
      await navigator.share({ title: BRAND_NAME, text: shareText, url: joinUrl });
    } catch (err) {
      if (err instanceof Error && err.name !== "AbortError") {
        toast.error("Could not open share menu");
      }
    }
  }

  return (
    <div className="w-full h-full relative overflow-hidden select-none" style={{ background: "radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)" }}>
      <div className="absolute inset-0 opacity-15" style={{ backgroundImage: "repeating-conic-gradient(#1a3a15 0% 25%, transparent 0% 50%)", backgroundSize: "4px 4px" }} />

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-center gap-4 pt-2 md:pt-3">
        <div className="px-3 py-1 md:px-4 md:py-1.5 rounded-lg flex items-center gap-2" style={{ background: "rgba(26,26,26,0.7)", border: "1px solid #333" }}>
          <Calendar className="w-4 h-4 md:w-5 md:h-5" style={{ color: "#22c55e" }} />
          <span className="text-xs sm:text-sm md:text-base" style={{ color: "#e4e4e7", fontFamily: "'Cinzel', serif" }}>Round 1</span>
        </div>

        {/* Bots join countdown */}
        <div className="px-3 py-1 md:px-4 md:py-1.5 rounded-lg flex items-center gap-2" style={{ background: countdown <= 10 ? "rgba(239,68,68,0.2)" : "rgba(26,26,26,0.7)", border: `1px solid ${countdown <= 10 ? "#ef4444" : "#333"}` }}>
          <Clock className="w-4 h-4 md:w-5 md:h-5" style={{ color: countdown <= 10 ? "#ef4444" : "#eab308" }} />
          <span className="text-xs sm:text-sm md:text-base" style={{ color: countdown <= 10 ? "#ef4444" : "#e4e4e7", fontFamily: "'Cinzel', serif", fontWeight: countdown <= 10 ? 700 : 400 }}>
            {countdown}s
          </span>
        </div>
      </div>

      {/* Last Trick */}
      <div className="absolute top-2 right-2 sm:right-4 z-10">
        <div className="rounded-lg md:rounded-xl p-1.5 sm:p-2 md:p-3" style={{ background: "rgba(26,26,26,0.8)", border: "1px solid #333" }}>
          <p className="text-[8px] sm:text-[10px] md:text-xs" style={{ color: "#22c55e", textAlign: "center", letterSpacing: 2, fontFamily: "'Cinzel', serif" }}>LAST TRICK</p>
          <div className="flex -space-x-1 sm:-space-x-2 mt-1">
            {[0, 1, 2, 3].map((i) => (<PlayingCard key={i} card={{ suit: "spades", rank: "A", id: `ph-${i}` }} faceDown small />))}
          </div>
        </div>
      </div>

      {/* Game Area */}
      <div className="relative z-10 flex items-center justify-center" style={{ height: "calc(100% - 160px)" }}>
        {/* Settings */}
        <button className="absolute left-2 sm:left-3 md:left-4 top-1/2 -translate-y-1/2 w-8 h-8 sm:w-10 sm:h-10 md:w-12 md:h-12 rounded-full flex items-center justify-center" style={{ background: "rgba(26,26,26,0.5)", border: "1px solid #333", color: "#666" }}>
          <Settings className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6" />
        </button>
        {/* Info */}
        <button className="absolute right-2 sm:right-4 bottom-1 sm:bottom-2 w-6 h-6 sm:w-7 sm:h-7 md:w-8 md:h-8 rounded-full flex items-center justify-center" style={{ background: "rgba(26,26,26,0.3)", border: "1px solid #333", color: "#555" }}>
          <Info className="w-3 h-3 sm:w-4 sm:h-4 md:w-5 md:h-5" />
        </button>

        {/* Players */}
        {players.length === 4 && <>
          <div className="absolute top-1 sm:top-2 md:top-4 left-1/2 -translate-x-1/2">
            <PlayerAvatar name={players[1].name} score={players[1].score} bidState="waiting" isWaiting={!players[1].hasJoined} />
          </div>
          <div className="absolute left-4 sm:left-8 md:left-16 lg:left-24 xl:left-32 top-[12%] sm:top-[14%] md:top-[16%]">
            <PlayerAvatar name={players[0].name} score={players[0].score} bidState="waiting" isWaiting={!players[0].hasJoined} />
          </div>
          <div className="absolute right-4 sm:right-8 md:right-16 lg:right-24 xl:right-32 top-[30%] sm:top-[32%] md:top-[35%]">
            <PlayerAvatar name={players[2].name} score={players[2].score} bidState="waiting" isWaiting={!players[2].hasJoined} />
          </div>
          <div className="absolute left-6 sm:left-12 md:left-20 lg:left-32 xl:left-40 bottom-[100px] sm:bottom-[120px] md:bottom-[140px] lg:bottom-[160px]">
            <PlayerAvatar name={players[3].name} score={players[3].score} bidState="waiting" isWaiting={!players[3].hasJoined} />
          </div>
        </>}

        {/* Center - Invite State */}
        <div className="relative" style={{ width: "min(90vw, 380px)" }}>
          {/* Score Display */}
          <div className="text-center mb-3" style={{ color: "#e4e4e7", fontSize: "clamp(16px, 1.5vw, 22px)" }}>
            - (0)
          </div>

          {/* Main Modal */}
          <div className="rounded-xl overflow-hidden" style={{ background: "rgba(26,26,26,0.98)", border: "2px solid #333", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}>
            {/* Title + invite code */}
            <div className="px-4 py-3 sm:px-5 sm:py-4" style={{ borderBottom: "1px solid #333" }}>
              <h2 className="text-base sm:text-lg md:text-xl" style={{ color: "#fff", fontFamily: "'Cinzel', serif", fontWeight: 600 }}>Invite Friends</h2>
              <div className="flex items-center gap-2 mt-2">
                <span style={{ fontFamily: "monospace", fontSize: 16, fontWeight: 700, color: "#eab308", letterSpacing: 3, background: "rgba(0,0,0,0.4)", padding: "4px 10px", borderRadius: 6, border: "1px solid #444" }}>{gameCode}</span>
                <button onClick={handleCopyCode} className="flex items-center gap-1 px-2 py-1 rounded" style={{ background: codeCopied ? "rgba(34,197,94,0.2)" : "rgba(234,179,8,0.15)", border: `1px solid ${codeCopied ? "#22c55e" : "#eab308"}`, color: codeCopied ? "#22c55e" : "#eab308", fontSize: 11 }}>
                  {codeCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {codeCopied ? "Copied!" : "Copy"}
                </button>
              </div>
            </div>

            {/* Waiting for players */}
            <div className="px-3 py-4 sm:px-4 text-center" style={{ color: "#666", fontSize: 13, fontFamily: "'Cinzel', serif" }}>
              Waiting for players to join...
            </div>

            {/* Send Invite / Copy Link buttons */}
            <div className="px-3 pb-3 sm:px-4 sm:pb-4 pt-2 flex flex-col gap-2">
              {canShare && (
                <button onClick={handleInvite} className="w-full py-3 sm:py-3.5 md:py-4 rounded-lg flex items-center justify-center gap-3 transition-all" style={{ background: "linear-gradient(135deg, #22c55e, #16a34a)", border: "none" }}>
                  <span className="text-sm sm:text-base md:text-lg" style={{ color: "#fff", fontFamily: "'Cinzel', serif", fontWeight: 600 }}>Invite via apps</span>
                  <div className="flex gap-2">
                    <div className="w-6 h-6 sm:w-7 sm:h-7 md:w-8 md:h-8 rounded-full flex items-center justify-center" style={{ background: "#25D366" }}>
                      <MessageCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" style={{ color: "#fff", fill: "#fff" }} />
                    </div>
                    <div className="w-6 h-6 sm:w-7 sm:h-7 md:w-8 md:h-8 rounded-full flex items-center justify-center" style={{ background: "#0088cc" }}>
                      <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4" style={{ color: "#fff", fill: "#fff" }} />
                    </div>
                    <div className="w-6 h-6 sm:w-7 sm:h-7 md:w-8 md:h-8 rounded-full flex items-center justify-center" style={{ background: "linear-gradient(135deg, #00B2FF, #006AFF)" }}>
                      <MessageCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" style={{ color: "#fff", fill: "#fff" }} />
                    </div>
                  </div>
                </button>
              )}
              <button onClick={handleCopyLink} className="w-full py-3 sm:py-3.5 md:py-4 rounded-lg flex items-center justify-center gap-3 transition-all" style={{ background: "linear-gradient(135deg, #22c55e, #16a34a)", border: "none" }}>
                <span className="text-sm sm:text-base md:text-lg" style={{ color: "#fff", fontFamily: "'Cinzel', serif", fontWeight: 600 }}>{copied ? "Copied!" : "Copy link"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* No hand during lobby — cards are dealt when game starts */}
      <div className="relative z-10 flex items-end justify-center pb-4">
        <p style={{ color: "rgba(255,255,255,0.2)", fontSize: 12, fontFamily: "'Cinzel', serif", letterSpacing: 2 }}>
          CARDS DEALT WHEN GAME STARTS
        </p>
      </div>

      <ChatPanel playerCount={4} viewerCount={0} elapsedTime={formatTime(gameTime)} />
    </div>
  );
}
