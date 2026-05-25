import { useState, useEffect, useMemo } from "react";
import { Settings, Info, Calendar } from "lucide-react";
import { PlayingCard, CardData, Suit } from "./game/PlayingCard";
import { serverHandToSorted } from "../lib/cardSort";
import { playersFromGame } from "../lib/tableHelpers";
import { PlayerAvatar } from "./game/PlayerAvatar";
import { ChatPanel } from "./ChatPanel";
import { wsClient } from "../lib/ws";
import { useGameStore } from "../store/gameStore";
import type { GameState } from "../types/game";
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

/** Suit strength: lower = stronger. Open(null)=0, Spades=1, Hearts=2, Diamonds=3, Clubs=4 */
function suitStr(suit: string | null): number {
  if (suit === null || suit === 'sun') return 0;
  if (suit === 'spades' || suit === 'Spades') return 1;
  if (suit === 'hearts' || suit === 'Hearts') return 2;
  if (suit === 'diamonds' || suit === 'Diamonds') return 3;
  return 4;
}

/** Derive bid constraints from the current game state. */
function deriveBidConstraints(gameState: GameState | null) {
  if (!gameState) return { minCallNum: 4, forbiddenNum: null as number | null, highestCall: null as { num: number; suitStrength: number } | null };

  let highestCallNum = 0;
  let highestCallSuitStr = -1;
  let effectiveTotal = 0;
  let bidsPlaced = 0;

  for (const p of gameState.players) {
    if (p.bid !== null) {
      bidsPlaced++;
      if (typeof p.bid === 'object' && 'Call' in p.bid) {
        const { num, suit } = p.bid.Call;
        effectiveTotal += num;
        const s = suitStr(suit);
        if (highestCallSuitStr < 0 || num > highestCallNum || (num === highestCallNum && s < highestCallSuitStr)) {
          highestCallNum = num;
          highestCallSuitStr = s;
        }
      }
    }
  }

  const minCallNum = highestCallNum === 0 ? 4 :
    highestCallSuitStr === 0 ? highestCallNum + 1 : highestCallNum;

  let forbiddenNum: number | null = null;
  if (bidsPlaced === gameState.players.length - 1) {
    const forbidden = 13 - effectiveTotal;
    if (forbidden >= 1 && forbidden <= 13) forbiddenNum = forbidden;
  }

  return {
    minCallNum: Math.max(4, minCallNum),
    forbiddenNum,
    highestCall: highestCallSuitStr >= 0 ? { num: highestCallNum, suitStrength: highestCallSuitStr } : null,
  };
}

export function BiddingTable() {
  const [bidValue, setBidValue] = useState(4);
  const [bidSuit, setBidSuit] = useState<Suit | "sun" | null>(null);
  const [lastTrick] = useState<CardData[]>([]);
  const [gameTime, setGameTime] = useState(24);
  const [turnTimer, setTurnTimer] = useState(10);
  const [submitted, setSubmitted] = useState(false);

  const gameState    = useGameStore((s) => s.gameState);
  const myPosition   = useGameStore((s) => s.myPosition);
  const playerNames  = useGameStore((s) => s.playerNames);
  const turnSeconds  = useGameStore((s) => s.turnSeconds);
  const bidDisplays  = useGameStore((s) => s.bidDisplays);
  const roundNumber  = gameState?.round_number ?? 1;
  const contractWinner = gameState?.contract_winner ?? null;

  const currentPlayer = gameState?.current_player ?? -1;
  const isMyTurn = currentPlayer === myPosition && !submitted;

  const players = useMemo(
    () => gameState ? playersFromGame(gameState, playerNames) : [],
    [gameState, playerNames]
  );

  const hand: CardData[] = useMemo(
    () => serverHandToSorted(gameState?.players[myPosition]?.hand ?? []),
    [gameState, myPosition]
  );

  const { minCallNum, forbiddenNum, highestCall } = useMemo(
    () => deriveBidConstraints(gameState),
    [gameState]
  );

  useEffect(() => {
    setBidValue(prev => {
      const next = Math.max(prev, minCallNum);
      return next === forbiddenNum ? next + 1 : next;
    });
  }, [minCallNum, forbiddenNum]);

  useEffect(() => {
    const t = setInterval(() => setGameTime((p) => p + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // Reset turn timer whenever the active player changes
  useEffect(() => {
    setTurnTimer(turnSeconds);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPlayer]);

  useEffect(() => {
    if (turnTimer <= 0) {
      if (isMyTurn) handlePass();
      return;
    }
    const t = setTimeout(() => setTurnTimer((p) => p - 1), 1000);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnTimer]);

  function handlePass() {
    setSubmitted(true);
    wsClient.send({ type: 'PlaceBid', payload: { bid: 'Pass' } });
  }

  function handleCall() {
    if (!callIsValid) return;
    const suit = bidSuit === 'sun' || bidSuit === null ? null :
      bidSuit === 'spades' ? 'Spades' :
      bidSuit === 'hearts' ? 'Hearts' :
      bidSuit === 'diamonds' ? 'Diamonds' : 'Clubs';
    setSubmitted(true);
    wsClient.send({ type: 'PlaceBid', payload: { bid: { Call: { num: bidValue, suit } } } });
  }

  const callIsValid =
    bidValue >= 4 &&
    bidValue !== forbiddenNum &&
    (!highestCall ||
      bidValue > highestCall.num ||
      (bidValue === highestCall.num && suitStr(bidSuit) < highestCall.suitStrength));

  const formatTime = (s: number) => `${Math.floor(s / 60).toString().padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;

  return (
    <div data-testid="bidding-table" className="w-full h-full relative overflow-hidden select-none" style={{ background: "radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)" }}>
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
            <PlayerAvatar name={players[1].name} score={players[1].score} tricks={players[1].tricks} isWaiting={false} isCurrentPlayer={currentPlayer === 1} hasDash={bidDisplays[1]?.type === 'dash'} bidState={getBidState(1, bidDisplays, contractWinner)} bidAmount={getBidAmount(1, bidDisplays)} bidSuit={getBidSuit(1, bidDisplays)} />
          </div>
          <div className="absolute left-4 sm:left-8 md:left-16 lg:left-24 xl:left-32 top-[12%] sm:top-[14%] md:top-[16%]">
            <PlayerAvatar name={players[0].name} score={players[0].score} tricks={players[0].tricks} isWaiting={false} isCurrentPlayer={currentPlayer === 0} hasDash={bidDisplays[0]?.type === 'dash'} bidState={getBidState(0, bidDisplays, contractWinner)} bidAmount={getBidAmount(0, bidDisplays)} bidSuit={getBidSuit(0, bidDisplays)} />
          </div>
          <div className="absolute right-4 sm:right-8 md:right-16 lg:right-24 xl:right-32 top-[30%] sm:top-[32%] md:top-[35%]">
            <PlayerAvatar name={players[2].name} score={players[2].score} tricks={players[2].tricks} isWaiting={false} isCurrentPlayer={currentPlayer === 2} hasDash={bidDisplays[2]?.type === 'dash'} bidState={getBidState(2, bidDisplays, contractWinner)} bidAmount={getBidAmount(2, bidDisplays)} bidSuit={getBidSuit(2, bidDisplays)} />
          </div>
          <div className="absolute left-6 sm:left-12 md:left-20 lg:left-32 xl:left-40 bottom-[100px] sm:bottom-[120px] md:bottom-[140px] lg:bottom-[160px]">
            <PlayerAvatar name={players[3].name} score={players[3].score} tricks={players[3].tricks} isWaiting={false} isCurrentPlayer={currentPlayer === 3} hasDash={bidDisplays[3]?.type === 'dash'} bidState={getBidState(3, bidDisplays, contractWinner)} bidAmount={getBidAmount(3, bidDisplays)} bidSuit={getBidSuit(3, bidDisplays)} />
          </div>
        </>}

        {/* Center - Bidding State */}
        {!isMyTurn && !submitted && (
          <div className="text-center" style={{ color: "rgba(255,255,255,0.5)", fontFamily: "'Cinzel', serif", letterSpacing: 2 }}>
            <p className="text-sm sm:text-base md:text-lg">WAITING...</p>
            <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.3)" }}>
              {players[currentPlayer]?.name ?? "other player"} is bidding
            </p>
            <p data-testid="waiting-timer" className="text-sm mt-2" style={{ color: turnTimer <= 3 ? "#ef4444" : "#6b7280" }}>{turnTimer}s</p>
          </div>
        )}
        {(isMyTurn || submitted) && <div className="rounded-xl p-4 sm:p-5 md:p-6" style={{ background: "rgba(26,26,26,0.95)", border: "1px solid #333", minWidth: "min(90vw, 360px)", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}>
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5 md:gap-2 mb-3">
            {Array.from({ length: 14 }, (_, n) => {
              const disabled = n < 4 || n < minCallNum || n === forbiddenNum;
              return (
                <button key={n} onClick={() => !disabled && setBidValue(n)} disabled={disabled}
                  className="w-8 h-8 sm:w-9 sm:h-9 md:w-11 md:h-11 lg:w-12 lg:h-12 rounded-md md:rounded-lg flex items-center justify-center transition-all"
                  style={{
                    fontSize: "clamp(12px, 1.2vw, 18px)", fontFamily: "'Cinzel', serif",
                    background: disabled ? "#1a1a1a" : bidValue === n ? "#fff" : "#333",
                    color: disabled ? "#444" : bidValue === n ? "#000" : "#e4e4e7",
                    border: disabled ? "1px solid #2a2a2a" : bidValue === n ? "2px solid #fff" : "1px solid #444",
                    transform: bidValue === n ? "scale(1.1)" : "scale(1)",
                    cursor: disabled ? "not-allowed" : "pointer",
                  }}>
                  {n === forbiddenNum ? <span style={{ textDecoration: 'line-through', opacity: 0.5 }}>{n}</span> : n}
                </button>
              );
            })}
          </div>
          <div className="flex justify-center gap-2 sm:gap-3 md:gap-4 mb-4">
            {([{ key: "sun", symbol: "☀", color: "#eab308" }, { key: "spades", symbol: "♠", color: "#fff" }, { key: "hearts", symbol: "♥", color: "#ef4444" }, { key: "diamonds", symbol: "♦", color: "#ef4444" }, { key: "clubs", symbol: "♣", color: "#fff" }] as const).map((s) => (
              <button key={s.key} onClick={() => setBidSuit(s.key)} className="w-9 h-9 sm:w-10 sm:h-10 md:w-12 md:h-12 lg:w-14 lg:h-14 rounded-lg flex items-center justify-center transition-all" style={{
                fontSize: "clamp(16px, 1.5vw, 26px)", background: bidSuit === s.key ? "#2a2a2a" : "#222", color: s.color,
                border: bidSuit === s.key ? `2px solid ${s.color}` : "1px solid #444",
                transform: bidSuit === s.key ? "scale(1.1)" : "scale(1)",
                boxShadow: bidSuit === s.key ? `0 0 10px ${s.color}33` : "none",
              }}>
                {s.symbol}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-center mb-2">
            <span data-testid="bid-timer" className="text-xs" style={{ color: turnTimer <= 3 ? "#ef4444" : "#6b7280", fontFamily: "'Cinzel', serif" }}>{turnTimer}s</span>
          </div>
          <div className="flex gap-2 sm:gap-3">
            <button onClick={handlePass} data-testid="bid-pass" disabled={submitted} className="flex-1 py-2 sm:py-2.5 md:py-3 rounded-lg" style={{ background: "#333", color: submitted ? "#666" : "#a1a1aa", fontSize: "clamp(14px, 1.3vw, 20px)", fontFamily: "'Cinzel', serif", border: "1px solid #444", cursor: submitted ? "not-allowed" : "pointer" }}>PASS</button>
            <button onClick={handleCall} data-testid="bid-call" disabled={!callIsValid || submitted} className="flex-1 py-2 sm:py-2.5 md:py-3 rounded-lg" style={{ background: (!callIsValid || submitted) ? "#1a1a1a" : "linear-gradient(135deg, #ef4444, #dc2626)", color: (!callIsValid || submitted) ? "#444" : "#fff", fontSize: "clamp(14px, 1.3vw, 20px)", fontFamily: "'Cinzel', serif", border: "none", cursor: (!callIsValid || submitted) ? "not-allowed" : "pointer" }}>{submitted ? "WAITING..." : "CALL"}</button>
          </div>
        </div>}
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
