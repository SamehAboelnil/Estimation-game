import { useState, useEffect } from "react";
import { toast } from "sonner";
import { Clock, Copy, Check, Share2 } from "lucide-react";
import { useRoomStore } from "../store/roomStore";
import { useTableStore } from "../store/tableStore";
import { TableShell } from "./TableShell";
import { StartNowButton, WaitingForHost } from "./StartNowButton";
import { BRAND_NAME } from "../config/brand";
import { INVITE_TEXT } from "../config/inviteText";
import { useCopy } from "../lib/clipboard";

/**
 * Host's waiting room: the common table frame (seats, round pill) with one invite card under the seats.
 * One main button (Start now with bots), one secondary (Copy link, or Share where the device has it).
 * A public room has no code (the server only makes one for private rooms), so the code row only exists with a code.
 */
export function InviteTable() {
  const { status: codeStatus, copy: copyCode } = useCopy();
  const { status: linkStatus, copy: copyLink } = useCopy();
  const [countdown, setCountdown] = useState(60);

  const storeInviteCode = useRoomStore((s) => s.inviteCode);
  const roomCode = useTableStore((s) => s.room?.invite_code ?? null);
  const code = roomCode ?? storeInviteCode;
  const roomId = useRoomStore((s) => s.roomId);

  const canShare = typeof navigator.share === "function";
  const joinUrl = `${window.location.origin}/join/${roomId}`;
  const shareText = `Join my ${BRAND_NAME} game: ${joinUrl}`;

  useEffect(() => {
    const t = setInterval(() => setCountdown((p) => Math.max(0, p - 1)), 1000);
    return () => clearInterval(t);
  }, []);

  async function handleInvite() {
    try {
      await navigator.share({ title: BRAND_NAME, text: shareText, url: joinUrl });
    } catch (err) {
      if (err instanceof Error && err.name !== "AbortError") {
        toast.error("Could not open share menu");
      }
    }
  }

  const urgent = countdown <= 10;
  const secondary = { background: "rgba(255,255,255,0.08)", border: "1px solid #555", color: "#e4e4e7", fontFamily: "'Cinzel', serif", fontWeight: 600 } as const;

  const countdownPill = (
    <div className="absolute top-2 md:top-3 left-[calc(50%+56px)] md:left-[calc(50%+72px)] z-10 px-3 py-1 md:px-4 md:py-1.5 rounded-lg flex items-center gap-2" style={{ background: urgent ? "rgba(239,68,68,0.2)" : "rgba(26,26,26,0.7)", border: `1px solid ${urgent ? "#ef4444" : "#333"}` }}>
      <Clock className="w-4 h-4 md:w-5 md:h-5" style={{ color: urgent ? "#ef4444" : "#eab308" }} />
      <span className="text-xs sm:text-sm md:text-base" style={{ color: urgent ? "#ef4444" : "#e4e4e7", fontFamily: "'Cinzel', serif", fontWeight: urgent ? 700 : 400 }}>{countdown}s</span>
    </div>
  );

  return (
    <TableShell testId="invite-table" showHand={false} roundLabel="Round 1" chat={false} popup={false} extras={countdownPill}>
      <div className="max-sm:self-end max-sm:mb-10 w-[min(92vw,340px)] rounded-xl p-3 sm:p-4 flex flex-col gap-2" style={{ background: "rgba(26,26,26,0.97)", border: "2px solid #333", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}>
        <h2 className="text-base sm:text-lg" style={{ color: "#fff", fontFamily: "'Cinzel', serif", fontWeight: 600 }}>{INVITE_TEXT.title}</h2>
        {code !== null && (
          <div data-testid="invite-code-row" className="flex items-center gap-2">
            <span data-testid="invite-code" style={{ fontFamily: "monospace", fontSize: 16, fontWeight: 700, color: "#eab308", letterSpacing: 3, background: "rgba(0,0,0,0.4)", padding: "4px 10px", borderRadius: 6, border: "1px solid #444" }}>{code}</span>
            <button onClick={() => void copyCode(code)} className="flex items-center gap-1 px-2 rounded min-h-[32px]" style={{ background: codeStatus === "copied" ? "rgba(34,197,94,0.2)" : "rgba(234,179,8,0.15)", border: `1px solid ${codeStatus === "copied" ? "#22c55e" : "#eab308"}`, color: codeStatus === "copied" ? "#22c55e" : "#eab308", fontSize: 12 }}>
              {codeStatus === "copied" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {codeStatus === "copied" ? "Copied!" : codeStatus === "manual" ? "Select the code" : "Copy"}
            </button>
          </div>
        )}
        <p className="text-center" style={{ color: "#888", fontSize: 13, fontFamily: "'Cinzel', serif" }}>Waiting for players to join...</p>
        <div className="flex flex-col items-center"><StartNowButton /><WaitingForHost /></div>
        <div className="flex gap-2">
          <button onClick={() => void copyLink(joinUrl)} className="flex-1 min-h-[44px] rounded-lg text-sm" style={secondary}>
            {linkStatus === "copied" ? "Copied!" : linkStatus === "manual" ? "Select the link" : "Copy link"}
          </button>
          {canShare && (
            <button onClick={() => void handleInvite()} className="flex-1 min-h-[44px] rounded-lg text-sm flex items-center justify-center gap-2" style={secondary}>
              <Share2 className="w-4 h-4" /> Share
            </button>
          )}
        </div>
      </div>
    </TableShell>
  );
}
