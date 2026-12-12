import { useState, useEffect, useMemo } from "react";
import { Settings, Info, Calendar } from "lucide-react";
import { PlayingCard, CardData, Suit } from "./PlayingCard";
import { PlayerAvatar } from "./PlayerAvatar";
import { ChatPanel } from "../ChatPanel";
import { serverHandToSorted } from "../../lib/cardSort";
import { playersFromRoom } from "../../lib/tableHelpers";
import { callGrid, dashChoices, passAction } from "../../lib/legal";
import { uiPhaseOf } from "../../lib/viewSelectors";
import { useTableStore } from "../../store/tableStore";

/** Legacy phase names this static layout switches on, derived from the server view (never stored). */
type LegacyPhase = 'start' | 'preview' | 'roundEnd' | 'gameEnd' | 'dash' | 'bidding' | 'playing';

export function GameTableScreen() {
  const view = useTableStore((s) => s.view);
  const room = useTableStore((s) => s.room);
  const act = useTableStore((s) => s.act);
  const phase = uiPhaseOf(room, view, null, 0);
  const uiPhase: LegacyPhase = phase === 'dash' ? 'dash' : phase === 'auction' ? 'bidding' : phase === 'playing' ? 'playing' : phase === 'preview' ? 'preview' : phase === 'roundEnd' ? 'roundEnd' : phase === 'gameEnd' ? 'gameEnd' : 'start';

  const roundNumber = view?.round ?? 1;

  const players = useMemo(
    () => playersFromRoom(room).map((p) => ({ ...p, name: p.name === '' ? '...' : p.name })),
    [room]
  );

  const hand: CardData[] = useMemo(
    () => serverHandToSorted(view?.hand ?? []),
    [view]
  );

  const [lastTrick] = useState<CardData[]>([]);
  const [gameTime, setGameTime] = useState(0);
  const [bidValue, setBidValue] = useState(4);
  const [bidSuit, setBidSuit] = useState<Suit | "sun" | null>(null);

  useEffect(() => {
    const t = setInterval(() => setGameTime((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const formatTime = (s: number) =>
    `${Math.floor(s / 60).toString().padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;

  // Controls send only actions the server listed in view.legal_actions (D8).
  function handlePass() {
    const a = view ? passAction(view) : undefined;
    if (a) act(a);
  }

  function handleCall() {
    const a = view ? callGrid(view).get(`${bidValue}:NoTrump`) : undefined;
    if (a) act(a);
  }

  function handleDashYes() {
    const a = view ? dashChoices(view).dash : undefined;
    if (a) act(a);
  }

  return (
    <div
      className="w-full h-full relative overflow-hidden select-none"
      style={{ background: "radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)" }}
    >
      <div
        className="absolute inset-0 opacity-15"
        style={{ backgroundImage: "repeating-conic-gradient(#1a3a15 0% 25%, transparent 0% 50%)", backgroundSize: "4px 4px" }}
      />

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-center gap-4 pt-2 md:pt-3">
        <div className="px-3 py-1 md:px-4 md:py-1.5 rounded-lg flex items-center gap-2" style={{ background: "rgba(26,26,26,0.7)", border: "1px solid #333" }}>
          <Calendar className="w-4 h-4 md:w-5 md:h-5" style={{ color: "#22c55e" }} />
          <span className="text-xs sm:text-sm md:text-base" style={{ color: "#e4e4e7", fontFamily: 'var(--font-display)' }}>Round {roundNumber}</span>
        </div>
      </div>

      {/* Last Trick */}
      <div className="absolute top-2 right-2 sm:right-4 z-10">
        <div className="rounded-lg md:rounded-xl p-1.5 sm:p-2 md:p-3" style={{ background: "rgba(26,26,26,0.8)", border: "1px solid #333" }}>
          <p className="text-xs sm:text-xs md:text-xs" style={{ color: "#22c55e", textAlign: "center", letterSpacing: 2, fontFamily: 'var(--font-display)' }}>LAST TRICK</p>
          <div className="flex -space-x-1 sm:-space-x-2 mt-1">
            {lastTrick.length > 0
              ? lastTrick.map((card, i) => (<div key={card.id} style={{ zIndex: i }} className="relative"><PlayingCard card={card} small /></div>))
              : [0, 1, 2, 3].map((i) => (<PlayingCard key={i} card={{ suit: "spades", rank: "A", id: `ph-${i}` }} faceDown small />))
            }
          </div>
        </div>
      </div>

      {/* Game Area */}
      <div className="relative z-10 flex items-center justify-center" style={{ height: "calc(100% - 160px)" }}>
        <button className="absolute left-2 sm:left-3 md:left-4 top-1/2 -translate-y-1/2 w-8 h-8 sm:w-10 sm:h-10 md:w-12 md:h-12 rounded-full flex items-center justify-center" style={{ background: "rgba(26,26,26,0.5)", border: "1px solid #333", color: "#666" }}>
          <Settings className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6" />
        </button>
        <button className="absolute right-2 sm:right-4 bottom-1 sm:bottom-2 w-6 h-6 sm:w-7 sm:h-7 md:w-8 md:h-8 rounded-full flex items-center justify-center" style={{ background: "rgba(26,26,26,0.3)", border: "1px solid #333", color: "#555" }}>
          <Info className="w-3 h-3 sm:w-4 sm:h-4 md:w-5 md:h-5" />
        </button>

        {/* Players */}
        {players.length === 4 && <>
          <div className="absolute top-1 sm:top-2 md:top-4 left-1/2 -translate-x-1/2">
            <PlayerAvatar name={players[1].name} score={players[1].score} tricks={players[1].tricks} bidState="waiting" />
          </div>
          <div className="absolute left-4 sm:left-8 md:left-16 lg:left-24 xl:left-32 top-[12%] sm:top-[14%] md:top-[16%]">
            <PlayerAvatar name={players[0].name} score={players[0].score} tricks={players[0].tricks} bidState="waiting" />
          </div>
          <div className="absolute right-4 sm:right-8 md:right-16 lg:right-24 xl:right-32 top-[30%] sm:top-[32%] md:top-[35%]">
            <PlayerAvatar name={players[2].name} score={players[2].score} tricks={players[2].tricks} bidState="waiting" />
          </div>
          <div className="absolute left-6 sm:left-12 md:left-20 lg:left-32 xl:left-40 bottom-[100px] sm:bottom-[120px] md:bottom-[140px] lg:bottom-[160px]">
            <PlayerAvatar name={players[3].name} score={players[3].score} tricks={players[3].tricks} hasDash={players[3].hasDash} bidState="waiting" />
          </div>
        </>}

        {/* Center phase content */}
        <div className="flex flex-col items-center gap-2">
          {(uiPhase === 'start' || uiPhase === 'preview' || uiPhase === 'roundEnd' || uiPhase === 'gameEnd') && (
            <>
              <div className="flex items-center gap-0 opacity-20 text-5xl sm:text-6xl md:text-7xl lg:text-8xl">
                <span>♠</span><span style={{ color: "#ef4444" }}>♥</span>
              </div>
              <p className="text-xl sm:text-2xl md:text-3xl lg:text-4xl" style={{ color: "rgba(255,255,255,0.6)", fontFamily: 'var(--font-display)', letterSpacing: 6 }}>WAITING...</p>
              <p className="text-xs sm:text-sm md:text-base" style={{ color: "rgba(255,255,255,0.3)" }}>For Other Players</p>
            </>
          )}

          {uiPhase === 'bidding' && (
            <div className="rounded-xl p-4 sm:p-5 md:p-6" style={{ background: "rgba(26,26,26,0.95)", border: "1px solid #333", minWidth: "min(90vw, 360px)", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}>
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5 md:gap-2 mb-3">
                {Array.from({ length: 14 }, (_, n) => (
                  <button key={n} onClick={() => setBidValue(n)} disabled={n < 4}
                    className="w-8 h-8 sm:w-9 sm:h-9 md:w-11 md:h-11 lg:w-12 lg:h-12 rounded-md md:rounded-lg flex items-center justify-center transition-all"
                    style={{ fontSize: "clamp(12px, 1.2vw, 18px)", fontFamily: 'var(--font-display)', background: n < 4 ? "#1a1a1a" : bidValue === n ? "#fff" : "#333", color: n < 4 ? "#444" : bidValue === n ? "#000" : "#e4e4e7", border: bidValue === n ? "2px solid #fff" : "1px solid #444", cursor: n < 4 ? "not-allowed" : "pointer" }}>
                    {n}
                  </button>
                ))}
              </div>
              <div className="flex justify-center gap-2 sm:gap-3 md:gap-4 mb-4">
                {([{ key: "sun", symbol: "☀", color: "#eab308" }, { key: "spades", symbol: "♠", color: "#fff" }, { key: "hearts", symbol: "♥", color: "#ef4444" }, { key: "diamonds", symbol: "♦", color: "#ef4444" }, { key: "clubs", symbol: "♣", color: "#fff" }] as const).map((s) => (
                  <button key={s.key} onClick={() => setBidSuit(s.key)} className="w-9 h-9 sm:w-10 sm:h-10 md:w-12 md:h-12 lg:w-14 lg:h-14 rounded-lg flex items-center justify-center transition-all" style={{ fontSize: "clamp(16px, 1.5vw, 26px)", background: bidSuit === s.key ? "#2a2a2a" : "#222", color: s.color, border: bidSuit === s.key ? `2px solid ${s.color}` : "1px solid #444" }}>
                    {s.symbol}
                  </button>
                ))}
              </div>
              <div className="flex gap-2 sm:gap-3">
                <button onClick={handlePass} className="flex-1 py-2 sm:py-2.5 md:py-3 rounded-lg" style={{ background: "#333", color: "#a1a1aa", fontSize: "clamp(14px, 1.3vw, 20px)", fontFamily: 'var(--font-display)', border: "1px solid #444" }}>PASS</button>
                <button onClick={handleCall} className="flex-1 py-2 sm:py-2.5 md:py-3 rounded-lg" style={{ background: "linear-gradient(135deg, #ef4444, #dc2626)", color: "#fff", fontSize: "clamp(14px, 1.3vw, 20px)", fontFamily: 'var(--font-display)', border: "none" }}>CALL</button>
              </div>
            </div>
          )}

          {uiPhase === 'dash' && (
            <div className="rounded-xl p-5 sm:p-6 md:p-8 text-center" style={{ background: "rgba(26,26,26,0.95)", border: "1px solid #333", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}>
              <p className="text-lg sm:text-xl md:text-2xl lg:text-3xl mb-4" style={{ color: "#fff", fontFamily: 'var(--font-display)' }}>Dash Call?</p>
              <div className="flex gap-3 sm:gap-4 md:gap-5 justify-center">
                <button onClick={handleDashYes} className="flex items-center gap-2 px-5 sm:px-6 md:px-8 py-2 sm:py-2.5 md:py-3 rounded-lg" style={{ background: "#222", color: "#e4e4e7", fontSize: "clamp(14px, 1.2vw, 20px)", border: "1px solid #333" }}>
                  <span className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7 rounded flex items-center justify-center text-xs sm:text-sm" style={{ background: "#22c55e" }}>✓</span> Yes
                </button>
                <button className="flex items-center gap-2 px-5 sm:px-6 md:px-8 py-2 sm:py-2.5 md:py-3 rounded-lg" style={{ background: "#222", color: "#e4e4e7", fontSize: "clamp(14px, 1.2vw, 20px)", border: "1px solid #333" }}>
                  <span className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7 rounded flex items-center justify-center text-xs sm:text-sm" style={{ background: "#ef4444" }}>✗</span> No
                </button>
              </div>
            </div>
          )}

          {uiPhase === 'playing' && (
            <p className="text-xs sm:text-sm md:text-base" style={{ color: "rgba(255,255,255,0.3)", fontStyle: "italic" }}>Your turn — play a card</p>
          )}
        </div>
      </div>

      {/* Hand */}
      <div className="relative z-10 flex items-end justify-center px-1 sm:px-2 md:px-4 pb-1 sm:pb-2 -mt-4 sm:-mt-6">
        <div className="flex items-end">
          {hand.length > 0 ? hand.map((card, i) => {
            const mid = (hand.length - 1) / 2;
            const angle = (i - mid) * 2;
            const yOff = Math.abs(i - mid) * 2;
            return (
              <div key={card.id} style={{ transform: `rotate(${angle}deg) translateY(${yOff}px)`, zIndex: i, marginLeft: i === 0 ? 0 : "clamp(-20px, -2.5vw, -12px)" }} className="relative transition-transform duration-150">
                <PlayingCard card={card} />
              </div>
            );
          }) : Array.from({ length: 13 }, (_, i) => {
            const mid = 6;
            const angle = (i - mid) * 2;
            const yOff = Math.abs(i - mid) * 2;
            return (
              <div key={i} style={{ transform: `rotate(${angle}deg) translateY(${yOff}px)`, zIndex: i, marginLeft: i === 0 ? 0 : "clamp(-20px, -2.5vw, -12px)" }} className="relative">
                <PlayingCard card={{ suit: "spades", rank: "A", id: `fb-${i}` }} faceDown />
              </div>
            );
          })}
        </div>
      </div>

      <ChatPanel playerCount={4} viewerCount={0} elapsedTime={formatTime(gameTime)} />
    </div>
  );
}

// Backward-compat alias
export { GameTableScreen as GameTable };
