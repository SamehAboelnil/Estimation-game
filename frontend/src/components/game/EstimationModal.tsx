import { useState } from "react";
import { useDeadlineSeconds } from "../../hooks/useDeadline";
import type { Action } from "../../types/generated/Action";
import type { Trump } from "../../types/generated/Trump";

type EstimateAction = Extract<Action, { type: "Estimate" }>;

interface EstimationModalProps {
  /** Round trump, or null while unknown. */
  trump: Trump | null;
  /** The caller's number, for the "With" label; null in color rounds. */
  callerNum: number | null;
  /** Legal plain estimates (`estimateChoices(view).options`). */
  options: EstimateAction[];
  /** Legal Super Call estimates (`estimateChoices(view).superCalls`). */
  superCalls: EstimateAction[];
  /** performance.now() deadline from tableStore, or null. */
  deadlineAt: number | null;
  /** Sends exactly the given legal action. */
  onAct: (a: Action) => void;
}

const SYMBOL: Record<Trump, string> = { NoTrump: "☀️", Spades: "♠", Hearts: "♥", Diamonds: "♦", Clubs: "♣" };

/** Estimation picker. Options come from `estimateChoices(view)`; nothing is computed here. */
export function EstimationModal({ trump, callerNum, options, superCalls, deadlineAt, onAct }: EstimationModalProps) {
  const [selected, setSelected] = useState<EstimateAction | null>(null);
  const seconds = useDeadlineSeconds(deadlineAt, true);
  const urgent = seconds !== null && seconds <= 3;
  const byNum = new Map(options.map((o) => [o.payload.num, o]));
  const maxNum = Math.max(0, ...options.map((o) => o.payload.num));
  const isWith = (a: EstimateAction) => callerNum !== null && a.payload.num === callerNum && a.payload.super_trump === null;

  return (
    <div
      data-testid="estimation-modal"
      className="absolute top-0 left-0 w-full flex items-center justify-center max-sm:items-start max-sm:pt-[92px]"
      style={{ height: "65%", background: "rgba(0,0,0,0.65)", backdropFilter: "blur(2px)", zIndex: 50 }}
    >
      <div className="rounded-2xl flex flex-col overflow-hidden max-sm:!w-[calc(100%-168px)]" style={{ background: "#1a1a1a", maxWidth: 380, width: "92%", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}>
        <div className="pt-3 sm:pt-5 pb-1 px-3 sm:px-5 text-center">
          <h2 style={{ fontFamily: 'var(--font-display)', color: "#fff", fontSize: 21, letterSpacing: 1 }}>Your Estimation</h2>
        </div>
        {trump !== null && (
          <div className="text-center pb-3">
            <span style={{ color: "#a1a1aa", fontSize: 13 }}>
              Trump: <span style={{ color: trump === "Hearts" || trump === "Diamonds" ? "#ef4444" : "#ffffff" }}>{SYMBOL[trump]}</span>
            </span>
          </div>
        )}

        <div className="px-3 sm:px-4 pb-3 sm:pb-4">
          <div className="grid grid-cols-5 sm:grid-cols-7 gap-[6px]">
            {Array.from({ length: maxNum + 1 }, (_, i) => {
              const action = byNum.get(i);
              const isSel = selected !== null && selected === action;
              return (
                <button
                  key={i}
                  data-testid={`est-num-${i}`}
                  disabled={action === undefined}
                  onClick={() => action && setSelected(action)}
                  className="rounded-lg transition-all duration-150 flex flex-col items-center justify-center"
                  style={{
                    aspectRatio: "1", fontSize: 16, fontFamily: 'var(--font-display)',
                    cursor: action ? "pointer" : "not-allowed",
                    background: isSel ? "#fff" : action ? "#333" : "#222",
                    color: isSel ? "#000" : action ? "#e4e4e7" : "#444",
                    border: isSel ? "2px solid #fff" : action ? "1px solid #444" : "1px solid #2a2a2a",
                    opacity: action ? 1 : 0.35,
                  }}
                >
                  {i}
                  {action !== undefined && isWith(action) && <span data-testid="with-label" style={{ fontSize: 12, letterSpacing: 1 }}>With</span>}
                </button>
              );
            })}
          </div>
        </div>

        {superCalls.length > 0 && (
          <div className="px-4 pb-3 flex flex-wrap gap-2 justify-center">
            {superCalls.map((a) => {
              const t = a.payload.super_trump;
              const isSel = selected === a;
              return (
                <button
                  key={`${a.payload.num}:${t}`}
                  data-testid={`super-${a.payload.num}-${t}`}
                  onClick={() => setSelected(a)}
                  className="px-3 py-1.5 rounded-lg"
                  style={{ background: isSel ? "#fff" : "#2a2a2a", color: isSel ? "#000" : "#eab308", border: "1px solid #eab308", fontFamily: 'var(--font-display)', fontSize: 12 }}
                >
                  Super {a.payload.num} {t !== null ? SYMBOL[t] : ""}
                </button>
              );
            })}
          </div>
        )}

        <div className="px-4 pb-3">
          <button
            data-testid="est-confirm"
            disabled={selected === null}
            onClick={() => selected && onAct(selected)}
            className="w-full py-3 rounded-xl transition-all duration-200"
            style={{ background: selected !== null ? "linear-gradient(135deg, #22c55e, #16a34a)" : "#2a2a2a", color: selected !== null ? "#fff" : "#555", fontSize: 15, fontFamily: 'var(--font-display)', letterSpacing: 1.5, cursor: selected !== null ? "pointer" : "not-allowed", border: "none" }}
          >
            CONFIRM
          </button>
        </div>

        {seconds !== null && (
          <div className="px-4 pb-4 text-center">
            <span data-testid="est-timer" style={{ color: urgent ? "#ef4444" : "#6b7280", fontFamily: 'var(--font-display)', fontSize: 12 }}>{seconds}s</span>
          </div>
        )}
      </div>
    </div>
  );
}
