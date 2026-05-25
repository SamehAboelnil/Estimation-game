import { useState, useEffect, useMemo } from "react";
import { Settings, Info, Calendar } from "lucide-react";
import { PlayingCard, CardData } from "./game/PlayingCard";
import { serverHandToSorted } from "../lib/cardSort";
import { playersFromGame } from "../lib/tableHelpers";
import { PlayerAvatar } from "./game/PlayerAvatar";
import { ChatPanel } from "./ChatPanel";
import { useGameStore } from "../store/gameStore";
import { wsClient } from "../lib/ws";
import type { BidDisplay } from "./game/PlayerArea";

type BidStateProp = 'waiting' | 'passed' | 'bid' | 'winner'
type SuitProp = 'hearts' | 'diamonds' | 'spades' | 'clubs' | 'notrump'

const SUIT_MAP: SuitProp[] = ['notrump', 'spades', 'hearts', 'diamonds', 'clubs']

function getBidState(i: number, bds: (BidDisplay | null)[], winner: number | null): BidStateProp {
  const bd = bds[i]
  if (!bd || bd.type === 'waiting' || bd.type === 'dash') return 'waiting'
  if (bd.type === 'pass') return 'passed'
  if (i === winner) return 'winner'
  return 'bid'
}

function getBidAmount(i: number, bds: (BidDisplay | null)[]): number | undefined {
  const bd = bds[i]
  if (!bd || !('num' in bd)) return undefined
  return bd.num
}

function getBidSuit(i: number, bds: (BidDisplay | null)[]): SuitProp | undefined {
  const bd = bds[i]
  if (!bd || !('suit' in bd)) return undefined
  return SUIT_MAP[bd.suit]
}

export function DashCallTable() {
  const [lastTrick] = useState<CardData[]>([]);
  const [gameTime, setGameTime] = useState(0);
  const [turnTimer, setTurnTimer] = useState(10);

  const gameState      = useGameStore((s) => s.gameState);
  const myPosition     = useGameStore((s) => s.myPosition);
  const playerNames    = useGameStore((s) => s.playerNames);
  const setDashDecision = useGameStore((s) => s.setDashDecision);
  const bidDisplays    = useGameStore((s) => s.bidDisplays);
  const contractWinner = gameState?.contract_winner ?? null;

  const roundNumber = gameState?.round_number ?? 1;

  const players = useMemo(
    () => gameState ? playersFromGame(gameState, playerNames) : [],
    [gameState, playerNames]
  );

  const hand: CardData[] = useMemo(
    () => serverHandToSorted(gameState?.players[myPosition]?.hand ?? []),
    [gameState, myPosition]
  );

  useEffect(() => {
    const t = setInterval(() => setGameTime((p) => p + 1), 1000);
    return () => clearInterval(t);
  }, []);

  function handleYes() {
    wsClient.send({ type: 'PlaceBid', payload: { bid: 'Dash' } });
    setDashDecision(true);
  }

  function handleNo() {
    setDashDecision(false);
  }

  useEffect(() => {
    if (turnTimer <= 0) {
      handleNo();
      return;
    }
    const t = setTimeout(() => setTurnTimer((p) => p - 1), 1000);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnTimer]);

  const formatTime = (s: number) => `${Math.floor(s / 60).toString().padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;

  return (
    <div data-testid="dash-call-table" className="w-full h-full relative overflow-hidden select-none" style={{ background: "radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)" }}>
      <div className="absolute inset-0 opacity-15" style={{ backgroundImage: "repeating-conic-gradient(#1a3a15 0% 25%, transparent 0% 50%)", backgroundSize: "4px 4px" }} />

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-center gap-4 pt-2 md:pt-3">
        <div className="px-3 py-1 md:px-4 md:py-1.5 rounded-lg flex items-center gap-2" style={{ background: "rgba(26,26,26,0.7)", border: "1px solid #333" }}>
          <Calendar className="w-4 h-4 md:w-5 md:h-5" style={{ color: "#22c55e" }} />
          <span className="text-xs sm:text-sm md:text-base" style={{ color: "#e4e4e7", fontFamily: "'Cinzel', serif" }}>Round {roundNumber}</span>
        </div>
      </div>

      {/* Last Trick */}
      <div className="absolute top-2 right-2 sm:right-4 z-10">
        <div className="rounded-lg md:rounded-xl p-1.5 sm:p-2 md:p-3" style={{ background: "rgba(26,26,26,0.8)", border: "1px solid #333" }}>
          <p className="text-[8px] sm:text-[10px] md:text-xs" style={{ color: "#22c55e", textAlign: "center", letterSpacing: 2, fontFamily: "'Cinzel', serif" }}>LAST TRICK</p>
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
            <PlayerAvatar name={players[1].name} score={players[1].score} tricks={players[1].tricks} isWaiting={false} hasDash={bidDisplays[1]?.type === 'dash'} bidState={getBidState(1, bidDisplays, contractWinner)} bidAmount={getBidAmount(1, bidDisplays)} bidSuit={getBidSuit(1, bidDisplays)} />
          </div>
          <div className="absolute left-4 sm:left-8 md:left-16 lg:left-24 xl:left-32 top-[12%] sm:top-[14%] md:top-[16%]">
            <PlayerAvatar name={players[0].name} score={players[0].score} tricks={players[0].tricks} isWaiting={false} hasDash={bidDisplays[0]?.type === 'dash'} bidState={getBidState(0, bidDisplays, contractWinner)} bidAmount={getBidAmount(0, bidDisplays)} bidSuit={getBidSuit(0, bidDisplays)} />
          </div>
          <div className="absolute right-4 sm:right-8 md:right-16 lg:right-24 xl:right-32 top-[30%] sm:top-[32%] md:top-[35%]">
            <PlayerAvatar name={players[2].name} score={players[2].score} tricks={players[2].tricks} isWaiting={false} hasDash={bidDisplays[2]?.type === 'dash'} bidState={getBidState(2, bidDisplays, contractWinner)} bidAmount={getBidAmount(2, bidDisplays)} bidSuit={getBidSuit(2, bidDisplays)} />
          </div>
          <div className="absolute left-6 sm:left-12 md:left-20 lg:left-32 xl:left-40 bottom-[100px] sm:bottom-[120px] md:bottom-[140px] lg:bottom-[160px]">
            <PlayerAvatar name={players[3].name} score={players[3].score} tricks={players[3].tricks} isWaiting={false} hasDash={bidDisplays[3]?.type === 'dash'} bidState={getBidState(3, bidDisplays, contractWinner)} bidAmount={getBidAmount(3, bidDisplays)} bidSuit={getBidSuit(3, bidDisplays)} />
          </div>
        </>}

        {/* Center - Dash Call State */}
        <div className="rounded-xl p-5 sm:p-6 md:p-8 text-center" style={{ background: "rgba(26,26,26,0.95)", border: "1px solid #333", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}>
          <p className="text-lg sm:text-xl md:text-2xl lg:text-3xl mb-2" style={{ color: "#fff", fontFamily: "'Cinzel', serif" }}>Dash Call?</p>
          <p data-testid="dash-timer" className="text-sm mb-4" style={{ color: turnTimer <= 3 ? "#ef4444" : "#6b7280", fontFamily: "'Cinzel', serif" }}>{turnTimer}s</p>
          <div className="flex gap-3 sm:gap-4 md:gap-5 justify-center">
            <button onClick={handleYes} data-testid="dash-yes" className="flex items-center gap-2 px-5 sm:px-6 md:px-8 py-2 sm:py-2.5 md:py-3 rounded-lg" style={{ background: "#222", color: "#e4e4e7", fontSize: "clamp(14px, 1.2vw, 20px)", border: "1px solid #333" }}>
              <span className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7 rounded flex items-center justify-center text-xs sm:text-sm" style={{ background: "#22c55e" }}>✓</span> Yes
            </button>
            <button onClick={handleNo} data-testid="dash-no" className="flex items-center gap-2 px-5 sm:px-6 md:px-8 py-2 sm:py-2.5 md:py-3 rounded-lg" style={{ background: "#222", color: "#e4e4e7", fontSize: "clamp(14px, 1.2vw, 20px)", border: "1px solid #333" }}>
              <span className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7 rounded flex items-center justify-center text-xs sm:text-sm" style={{ background: "#ef4444" }}>✕</span> No
            </button>
          </div>
        </div>
      </div>

      {/* Hand */}
      <div className="relative z-10 flex items-end justify-center px-1 sm:px-2 md:px-4 pb-1 sm:pb-2 -mt-4 sm:-mt-6">
        <div className="flex items-end">
          {hand.map((card, i) => {
            const mid = (hand.length - 1) / 2;
            const angle = (i - mid) * 2;
            const yOff = Math.abs(i - mid) * 2;
            return (
              <div key={card.id} style={{ transform: `rotate(${angle}deg) translateY(${yOff}px)`, zIndex: i, marginLeft: i === 0 ? 0 : "clamp(-20px, -2.5vw, -12px)" }} className="relative transition-transform duration-150">
                <PlayingCard card={card} />
              </div>
            );
          })}
        </div>
      </div>

      <ChatPanel playerCount={4} viewerCount={0} elapsedTime={formatTime(gameTime)} />
    </div>
  );
}
