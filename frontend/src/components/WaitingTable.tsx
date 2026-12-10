import { UserPlus } from "lucide-react";
import { TableShell } from "./TableShell";
import { StartNowButton, WaitingForHost } from "./StartNowButton";

interface WaitingTableProps {
  onInvite?: () => void;
}

/** Lobby table: avatars come from the server's RoomState (via TableShell). */
export function WaitingTable({ onInvite }: WaitingTableProps) {
  return (
    <TableShell testId="waiting-table" showHand={false} roundLabel="Round 1" chat={false}>
      <div className="flex flex-col items-center gap-2">
        <div className="flex items-center gap-0 opacity-20 text-5xl sm:text-6xl md:text-7xl lg:text-8xl">
          <span>♠</span><span style={{ color: "#ef4444" }}>♥</span>
        </div>
        <p className="text-xl sm:text-2xl md:text-3xl lg:text-4xl" style={{ color: "rgba(255,255,255,0.6)", fontFamily: "'Cinzel', serif", letterSpacing: 6 }}>WAITING...</p>
        <p className="text-xs sm:text-sm md:text-base" style={{ color: "rgba(255,255,255,0.3)" }}>For Other Players</p>
        <StartNowButton />
        <WaitingForHost />
        {onInvite && (
          <button
            onClick={onInvite}
            className="flex items-center gap-2 mt-3 px-5 py-2.5 rounded-lg"
            style={{ background: "linear-gradient(135deg, #22c55e, #16a34a)", border: "none", color: "#fff", fontSize: 13, fontFamily: "'Cinzel', serif", fontWeight: 600, letterSpacing: 1, cursor: "pointer" }}
          >
            <UserPlus className="w-4 h-4" /> Invite Friends
          </button>
        )}
      </div>
    </TableShell>
  );
}
