import { useState } from "react";
import { useDeadlineSeconds } from "../../hooks/useDeadline";
import type { Action } from "../../types/generated/Action";
import type { Call } from "../../types/generated/Call";

type ConfirmAction = Extract<Action, { type: "Confirm" }>;
type RaiseAction = Extract<Action, { type: "Raise" }>;

interface WinnerConfirmModalProps {
  /** The leader's current call (trump is locked). */
  call: Call;
  /** Legal Confirm action, if any. */
  confirm?: ConfirmAction;
  /** Legal Raise actions (each carries the new number). */
  raises: RaiseAction[];
  /** performance.now() deadline from tableStore, or null. */
  deadlineAt: number | null;
  /** Sends exactly the given legal action. */
  onAct: (a: Action) => void;
}

const SUITS: { trump: Call["trump"]; symbol: string; color: string }[] = [
  { trump: "NoTrump", symbol: "☀️", color: "#facc15" },
  { trump: "Spades", symbol: "♠", color: "#ffffff" },
  { trump: "Hearts", symbol: "♥", color: "#ef4444" },
  { trump: "Diamonds", symbol: "♦", color: "#ef4444" },
  { trump: "Clubs", symbol: "♣", color: "#ffffff" },
];

/** "You won! Confirm or raise?" Controls come from `confirmChoices(view)`. */
export function WinnerConfirmModal({ call, confirm, raises, deadlineAt, onAct }: WinnerConfirmModalProps) {
  const [selected, setSelected] = useState(call.num);
  const seconds = useDeadlineSeconds(deadlineAt, true);
  const raiseFor = raises.find((r) => r.payload.num === selected);
  const urgent = seconds !== null && seconds <= 3;

  return (
    <div
      data-testid="winner-confirm-modal"
      className="absolute top-0 left-0 w-full flex items-center justify-center"
      style={{ height: "65%", background: "rgba(0,0,0,0.65)", backdropFilter: "blur(2px)", zIndex: 50 }}
    >
      <div className="rounded-2xl flex flex-col overflow-hidden" style={{ background: "#1a1a1a", maxWidth: 400, width: "94%", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}>
        <div className="pt-5 pb-1 px-5 text-center">
          <h2 style={{ fontFamily: 'var(--font-display)', color: "#fff", fontSize: 21, letterSpacing: 1 }}>You won! Confirm or raise?</h2>
        </div>

        <div className="px-4 py-3">
          <div className="grid grid-cols-7 gap-[6px]">
            {Array.from({ length: 14 }, (_, i) => {
              const enabled = i === call.num || raises.some((r) => r.payload.num === i);
              const isSel = selected === i;
              return (
                <button
                  key={i}
                  data-testid={`confirm-num-${i}`}
                  disabled={!enabled}
                  onClick={() => setSelected(i)}
                  className="rounded-lg transition-all duration-150 flex items-center justify-center"
                  style={{
                    aspectRatio: "1", fontSize: 15, fontFamily: 'var(--font-display)',
                    cursor: enabled ? "pointer" : "not-allowed",
                    background: isSel ? "#fff" : enabled ? "#333" : "#222",
                    color: isSel ? "#000" : enabled ? "#e4e4e7" : "#444",
                    border: isSel ? "2px solid #fff" : enabled ? "1px solid #444" : "1px solid #2a2a2a",
                    opacity: enabled ? 1 : 0.35,
                  }}
                >
                  {i}
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-4 pb-3 flex gap-2 justify-center">
          {SUITS.map((s) => {
            const locked = s.trump === call.trump;
            return (
              <div key={s.trump} className="rounded-lg flex items-center justify-center" style={{ width: 46, height: 38, fontSize: s.symbol === "☀️" ? 17 : 21, background: locked ? "#2a2a2a" : "#1f1f1f", color: locked ? s.color : "#333", border: locked ? `2px solid ${s.color}` : "1px solid #2a2a2a", opacity: locked ? 1 : 0.3 }}>
                {s.symbol}
              </div>
            );
          })}
        </div>

        <div className="px-4 pb-3 flex gap-3">
          <button
            data-testid="confirm-bid"
            disabled={confirm === undefined}
            onClick={() => confirm && onAct(confirm)}
            className="flex-1 py-3 rounded-xl flex items-center justify-center gap-2"
            style={{ background: confirm ? "linear-gradient(135deg, #eab308, #ca8a04)" : "#2a2a2a", color: confirm ? "#000" : "#555", fontSize: 14, fontFamily: 'var(--font-display)', border: "none", cursor: confirm ? "pointer" : "not-allowed" }}
          >
            ✓ CONFIRM
          </button>
          <button
            data-testid="raise-bid"
            disabled={raiseFor === undefined}
            onClick={() => raiseFor && onAct(raiseFor)}
            className="flex-1 py-3 rounded-xl flex items-center justify-center gap-2"
            style={{ background: raiseFor ? "linear-gradient(135deg, #ef4444, #dc2626)" : "#2a2a2a", color: raiseFor ? "#fff" : "#555", fontSize: 14, fontFamily: 'var(--font-display)', border: "none", cursor: raiseFor ? "pointer" : "not-allowed" }}
          >
            ↑ RAISE
          </button>
        </div>

        {seconds !== null && (
          <div className="px-4 pb-4 text-center">
            <span data-testid="confirm-timer" style={{ color: urgent ? "#ef4444" : "#6b7280", fontFamily: 'var(--font-display)', fontSize: 12 }}>{seconds}s</span>
          </div>
        )}
      </div>
    </div>
  );
}
