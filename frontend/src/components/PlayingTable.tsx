import { useState, useEffect, useCallback, useMemo } from "react";
import { Settings, Info, Calendar } from "lucide-react";
import { PlayingCard, CardData, Rank as CardRank } from "./game/PlayingCard";
import { serverHandToSorted, sortCardData } from "../lib/cardSort";
import { playersFromGame } from "../lib/tableHelpers";
import { PlayerAvatar } from "./game/PlayerAvatar";
import { ChatPanel } from "./ChatPanel";
import { useGameStore } from "../store/gameStore";
import { wsClient } from "../lib/ws";
import type { Rank } from "../types/game";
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

const RANK_DISPLAY: Record<Rank, string> = {
  Two: '2', Three: '3', Four: '4', Five: '5', Six: '6', Seven: '7',
  Eight: '8', Nine: '9', Ten: '10', Jack: 'J', Queen: 'Q', King: 'K', Ace: 'A',
}
function rankToDisplay(r: Rank): string { return RANK_DISPLAY[r] }

/** Positions for each player's card in the center trick area (by player index 0-3). */
const TRICK_POSITIONS = [
  { x: "-42%", y: "10%",  rot: -8  },  // player 0 → left
  { x: "10%",  y: "-22%", rot: 5   },  // player 1 → top
  { x: "58%",  y: "10%",  rot: 8   },  // player 2 → right
  { x: "10%",  y: "48%",  rot: -5  },  // player 3 → bottom
]

export function PlayingTable() {
  const gameState      = useGameStore((s) => s.gameState);
  const myPosition     = useGameStore((s) => s.myPosition);
  const playerNames    = useGameStore((s) => s.playerNames);
  const bidDisplays    = useGameStore((s) => s.bidDisplays);
  const turnSeconds    = useGameStore((s) => s.turnSeconds);
  const roundNumber    = gameState?.round_number ?? 1;
  const currentPlayer  = gameState?.current_player ?? -1;
  const contractWinner = gameState?.contract_winner ?? null;

  const players = useMemo(
    () => gameState ? playersFromGame(gameState, playerNames) : [],
    [gameState, playerNames]
  );

  // Maps visual slot → game position so myPosition is always at the bottom (slot 3).
  // Counterclockwise layout: bottom=me, left=(me+1), top=(me+2), right=(me+3)
  const visualToGame = useMemo(() => [
    (myPosition + 1) % 4,  // visual 0 → left
    (myPosition + 2) % 4,  // visual 1 → top
    (myPosition + 3) % 4,  // visual 2 → right
    myPosition,            // visual 3 → bottom (me)
  ], [myPosition]);

  // Hand: server-authoritative but optimistically updated on card play
  const serverHand = useMemo(
    () => serverHandToSorted(gameState?.players[myPosition]?.hand ?? []),
    [gameState, myPosition]
  );
  const [hand, setHand] = useState<CardData[]>([]);
  useEffect(() => { setHand(serverHand); }, [serverHand]);

  // Derive center cards: prefer current_trick; fall back to last_completed_trick so all
  // 4 cards remain visible until the next trick starts or the round ends.
  const centerCards = useMemo((): { card: CardData; playerIndex: number }[] => {
    const source = gameState?.current_trick.cards_played.length
      ? gameState.current_trick.cards_played
      : (gameState?.last_completed_trick ?? []);
    return source.map(([playerIndex, serverCard]) => ({
      card: {
        suit: serverCard.suit.toLowerCase() as 'spades' | 'hearts' | 'diamonds' | 'clubs',
        rank: rankToDisplay(serverCard.rank) as CardRank,
        id: `trick-${playerIndex}-${serverCard.suit}-${serverCard.rank}`,
      },
      playerIndex,
    }));
  }, [gameState]);

  // Turn timer — counts down from turnSeconds when it's any player's turn
  const [turnTimer, setTurnTimer] = useState(turnSeconds);
  const [hasPlayed, setHasPlayed] = useState(false);

  // Reset timer and hasPlayed whenever the active player changes
  useEffect(() => {
    setTurnTimer(turnSeconds);
    setHasPlayed(false);
  }, [currentPlayer, turnSeconds]);

  useEffect(() => {
    if (turnTimer <= 0) return;
    const t = setTimeout(() => setTurnTimer((p) => p - 1), 1000);
    return () => clearTimeout(t);
  }, [turnTimer]);

  const [gameTime, setGameTime] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setGameTime((p) => p + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const formatTime = (s: number) => `${Math.floor(s / 60).toString().padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;

  const isMyTurn = currentPlayer === myPosition && !hasPlayed;

  const playCard = useCallback((card: CardData) => {
    if (gameState?.current_player !== myPosition) return;
    if (hasPlayed) return;
    const myHand = gameState?.players[myPosition]?.hand ?? [];
    const serverCard = myHand.find(
      (c) => c.suit.toLowerCase() === card.suit && rankToDisplay(c.rank) === card.rank
    );
    if (!serverCard) return;
    // Follow-suit validation: if there's a led suit and we have cards of that suit,
    // we must play one. Silently block illegal plays instead of showing an error.
    const ledSuit = gameState?.current_trick.led_suit;
    if (ledSuit) {
      const hasLedSuit = myHand.some(c => c.suit.toLowerCase() === ledSuit.toLowerCase());
      if (hasLedSuit && card.suit !== ledSuit.toLowerCase()) return;
    }
    wsClient.send({ type: 'PlayCard', payload: { card: serverCard } });
    setHasPlayed(true);
    setHand((prev) => sortCardData(prev.filter((c) => c.id !== card.id)));
  }, [gameState, myPosition, hasPlayed]);

  return (
    <div data-testid="playing-table" className="w-full h-full relative overflow-hidden select-none" style={{ background: "radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)" }}>
      <div className="absolute inset-0 opacity-15" style={{ backgroundImage: "repeating-conic-gradient(#1a3a15 0% 25%, transparent 0% 50%)", backgroundSize: "4px 4px" }} />

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-center gap-4 pt-2 md:pt-3">
        <div className="px-3 py-1 md:px-4 md:py-1.5 rounded-lg flex items-center gap-2" style={{ background: "rgba(26,26,26,0.7)", border: "1px solid #333" }}>
          <Calendar className="w-4 h-4 md:w-5 md:h-5" style={{ color: "#22c55e" }} />
          <span className="text-xs sm:text-sm md:text-base" style={{ color: "#e4e4e7", fontFamily: "'Cinzel', serif" }}>Round {roundNumber}</span>
        </div>
      </div>

      {/* Last Trick (top-right) */}
      <div className="absolute top-2 right-2 sm:right-4 z-10">
        <div className="rounded-lg md:rounded-xl p-1.5 sm:p-2 md:p-3" style={{ background: "rgba(26,26,26,0.8)", border: "1px solid #333" }}>
          <p className="text-[8px] sm:text-[10px] md:text-xs" style={{ color: "#22c55e", textAlign: "center", letterSpacing: 2, fontFamily: "'Cinzel', serif" }}>LAST TRICK</p>
          <div className="flex -space-x-1 sm:-space-x-2 mt-1">
            {[0, 1, 2, 3].map((i) => (
              <PlayingCard key={i} card={{ suit: "spades", rank: "A", id: `ph-${i}` }} faceDown small />
            ))}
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

        {/* Players — visual slots: 0=left, 1=top, 2=right, 3=bottom(me) */}
        {players.length === 4 && <>
          {/* top */}
          <div className="absolute top-1 sm:top-2 md:top-4 left-1/2 -translate-x-1/2">
            <PlayerAvatar name={players[visualToGame[1]].name} score={players[visualToGame[1]].score} tricks={players[visualToGame[1]].tricks} isWaiting={false} isCurrentPlayer={currentPlayer === visualToGame[1]} hasDash={bidDisplays[visualToGame[1]]?.type === 'dash'} bidState={getBidState(visualToGame[1], bidDisplays, contractWinner)} bidAmount={getBidAmount(visualToGame[1], bidDisplays)} bidSuit={getBidSuit(visualToGame[1], bidDisplays)} />
          </div>
          {/* left */}
          <div className="absolute left-4 sm:left-8 md:left-16 lg:left-24 xl:left-32 top-[12%] sm:top-[14%] md:top-[16%]">
            <PlayerAvatar name={players[visualToGame[0]].name} score={players[visualToGame[0]].score} tricks={players[visualToGame[0]].tricks} isWaiting={false} isCurrentPlayer={currentPlayer === visualToGame[0]} hasDash={bidDisplays[visualToGame[0]]?.type === 'dash'} bidState={getBidState(visualToGame[0], bidDisplays, contractWinner)} bidAmount={getBidAmount(visualToGame[0], bidDisplays)} bidSuit={getBidSuit(visualToGame[0], bidDisplays)} />
          </div>
          {/* right */}
          <div className="absolute right-4 sm:right-8 md:right-16 lg:right-24 xl:right-32 top-[30%] sm:top-[32%] md:top-[35%]">
            <PlayerAvatar name={players[visualToGame[2]].name} score={players[visualToGame[2]].score} tricks={players[visualToGame[2]].tricks} isWaiting={false} isCurrentPlayer={currentPlayer === visualToGame[2]} hasDash={bidDisplays[visualToGame[2]]?.type === 'dash'} bidState={getBidState(visualToGame[2], bidDisplays, contractWinner)} bidAmount={getBidAmount(visualToGame[2], bidDisplays)} bidSuit={getBidSuit(visualToGame[2], bidDisplays)} />
          </div>
          {/* bottom (me) */}
          <div className="absolute left-6 sm:left-12 md:left-20 lg:left-32 xl:left-40 bottom-[100px] sm:bottom-[120px] md:bottom-[140px] lg:bottom-[160px]">
            <PlayerAvatar name={players[myPosition].name} score={players[myPosition].score} tricks={players[myPosition].tricks} isWaiting={false} isCurrentPlayer={currentPlayer === myPosition} hasDash={bidDisplays[myPosition]?.type === 'dash'} bidState={getBidState(myPosition, bidDisplays, contractWinner)} bidAmount={getBidAmount(myPosition, bidDisplays)} bidSuit={getBidSuit(myPosition, bidDisplays)} />
          </div>
        </>}

        {/* Center — trick area */}
        <div className="absolute" style={{ left: "50%", top: "50%", transform: "translate(-50%, -50%)" }}>
          <div className="relative w-[220px] h-[180px] sm:w-[270px] sm:h-[220px] md:w-[340px] md:h-[270px] lg:w-[400px] lg:h-[310px]">
            {centerCards.map((entry) => {
              // Map game position → visual slot: me=bottom(3), CCW: left(0), top(1), right(2)
              const visualSlot = (entry.playerIndex - myPosition - 1 + 8) % 4;
              const pos = TRICK_POSITIONS[visualSlot] ?? TRICK_POSITIONS[0];
              return (
                <div
                  key={entry.card.id}
                  className="absolute transition-all duration-300"
                  style={{ left: pos.x, top: pos.y, transform: `rotate(${pos.rot}deg)`, zIndex: entry.playerIndex + 1 }}
                >
                  <PlayingCard card={entry.card} />
                </div>
              );
            })}

            {/* Center status when no cards played yet */}
            {centerCards.length === 0 && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
                {isMyTurn ? (
                  <>
                    <p className="text-xs sm:text-sm" style={{ color: "rgba(255,255,255,0.5)", fontFamily: "'Cinzel', serif", letterSpacing: 2 }}>YOUR TURN</p>
                    <p data-testid="play-timer" className="text-lg sm:text-xl font-bold" style={{ color: turnTimer <= 3 ? "#ef4444" : "#22c55e", fontFamily: "'Cinzel', serif" }}>{turnTimer}s</p>
                  </>
                ) : (
                  <>
                    <p className="text-xs sm:text-sm" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "'Cinzel', serif", letterSpacing: 2 }}>WAITING</p>
                    <p className="text-[10px] sm:text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.2)" }}>
                      {players[currentPlayer]?.name ?? "..."} is playing
                    </p>
                    <p className="text-sm sm:text-base font-bold mt-1" style={{ color: turnTimer <= 3 ? "#ef4444" : "#6b7280", fontFamily: "'Cinzel', serif" }}>{turnTimer}s</p>
                  </>
                )}
              </div>
            )}

            {/* Timer overlay when cards are in center and it's your turn */}
            {centerCards.length > 0 && isMyTurn && (
              <div className="absolute -bottom-7 left-1/2 -translate-x-1/2">
                <p data-testid="play-timer" className="text-sm font-bold" style={{ color: turnTimer <= 3 ? "#ef4444" : "#22c55e", fontFamily: "'Cinzel', serif" }}>{turnTimer}s — YOUR TURN</p>
              </div>
            )}

            {/* Timer for other player's turn when cards are being played */}
            {centerCards.length > 0 && !isMyTurn && (
              <div className="absolute -bottom-7 left-1/2 -translate-x-1/2">
                <p className="text-sm" style={{ color: turnTimer <= 3 ? "#ef4444" : "#6b7280", fontFamily: "'Cinzel', serif" }}>{turnTimer}s</p>
              </div>
            )}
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
            const canPlay = isMyTurn;
            return (
              <div
                key={card.id}
                style={{ transform: `rotate(${angle}deg) translateY(${yOff}px)`, zIndex: i, marginLeft: i === 0 ? 0 : "clamp(-20px, -2.5vw, -12px)", opacity: canPlay ? 1 : 0.5, cursor: canPlay ? "pointer" : "not-allowed" }}
                className="relative transition-transform duration-150"
              >
                <PlayingCard card={card} onClick={canPlay ? () => playCard(card) : undefined} />
              </div>
            );
          })}
        </div>
      </div>

      <ChatPanel playerCount={4} viewerCount={0} elapsedTime={formatTime(gameTime)} />
    </div>
  );
}
