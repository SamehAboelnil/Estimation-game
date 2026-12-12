import { useState } from "react";
import { Users, Eye, X, MessageCircle } from "lucide-react";
import { PHRASES } from "../config/phrases";
import { useTableStore } from "../store/tableStore";

/**
 * Phrase button / picker anchor: the left edge, below the top-left corner (score widget) and the
 * left opponent's seat. The Offline Leave button in App.tsx sits right under it.
 */
const CHAT_ANCHOR = "left-3 top-[58%] land:top-auto land:bottom-[60px]";
/**
 * The open picker takes the place of the button: on sm+ it opens downward from the button's spot (the
 * free left column under the left seat, clear of the hand); on a phone it is a wide, short strip in the
 * band between the side seats and the viewer's seat. It never covers a seat or the hand (#15).
 */
const PICKER_ANCHOR = "left-2 right-2 top-[40%] sm:left-1/2 sm:-translate-x-1/2 sm:right-auto sm:top-[43%] sm:w-96 [@media(max-height:560px)]:!top-[41%]";

interface ChatPanelProps {
  playerCount?: number;
  viewerCount?: number;
  elapsedTime?: string;
}

/** Preset-phrase picker (D22/D35): six buttons, no free text. Received phrases show as bubbles at the seats. */
export function ChatPanel({
  playerCount = 4,
  viewerCount = 0,
  elapsedTime = "00:00",
}: ChatPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const sayPhrase = useTableStore((s) => s.sayPhrase);

  return (
    <>
      {!isOpen && (
        <button
          title="Open phrases"
          onClick={() => setIsOpen(true)}
          className={`absolute ${CHAT_ANCHOR} z-20 w-11 h-11 rounded-lg flex items-center justify-center transition-all`}
          style={{ background: "rgba(26,26,26,0.85)", border: "1px solid #444", color: "#a1a1aa" }}
        >
          <MessageCircle className="w-5 h-5" />
        </button>
      )}

      {isOpen && (
        <div
          data-testid="phrase-picker"
          className={`absolute ${PICKER_ANCHOR} z-20 rounded-xl overflow-hidden`}
          style={{ background: "rgba(26,26,26,0.97)", border: "1px solid #333", boxShadow: "0 12px 40px rgba(0,0,0,0.6)", backdropFilter: "blur(8px)" }}
        >
          <div style={{ borderBottom: "1px solid #2a2a2a" }}>
            <div className="px-3 pt-1 pb-1 flex items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5 px-2 py-1 rounded" style={{ background: "#222" }}>
                <Users className="w-3.5 h-3.5" style={{ color: "#a1a1aa" }} />
                <span style={{ color: "#e4e4e7", fontSize: 12 }}>{playerCount}</span>
              </div>
              <div className="flex items-center gap-1.5 px-2 py-1 rounded" style={{ background: "#222" }}>
                <Eye className="w-3.5 h-3.5" style={{ color: "#a1a1aa" }} />
                <span style={{ color: "#e4e4e7", fontSize: 12 }}>{viewerCount}</span>
              </div>
              <span className="ml-auto" style={{ color: "#e4e4e7", fontSize: 12, fontFamily: "monospace" }}>{elapsedTime}</span>
              <button
                aria-label="Close phrases"
                onClick={() => setIsOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                style={{ background: "rgba(239,68,68,0.8)", color: "#fff" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 sm:gap-2 p-1.5 sm:p-2 [@media(max-height:560px)]:!p-1 [@media(max-height:560px)]:!gap-1">
            {PHRASES.map((p) => (
              <button
                key={p.id}
                data-testid={`phrase-${p.id}`}
                onClick={() => sayPhrase(p.id)}
                className="px-1 sm:px-3 py-1.5 [@media(max-height:560px)]:!py-0.5 [@media(max-height:560px)]:!text-xs rounded-lg text-xs sm:text-sm"
                style={{ background: "#222", border: "1px solid #444", color: "#e4e4e7", cursor: "pointer" }}
              >
                {p.text}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
