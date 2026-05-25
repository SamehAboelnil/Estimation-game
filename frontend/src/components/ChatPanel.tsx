import { useState, useRef, useEffect } from "react";
import { Users, Eye, X, Send, MessageCircle } from "lucide-react";

interface ChatMessage {
  id: string;
  sender: string;
  text: string;
  timestamp: Date;
  isOwn?: boolean;
}

interface ChatPanelProps {
  playerCount?: number;
  viewerCount?: number;
  elapsedTime?: string;
}

export function ChatPanel({
  playerCount = 4,
  viewerCount = 0,
  elapsedTime = "00:24",
}: ChatPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: "1", sender: "king.of.the.road", text: "Good luck everyone!", timestamp: new Date(Date.now() - 120000), isOwn: false },
    { id: "2", sender: "You", text: "Thanks, you too!", timestamp: new Date(Date.now() - 60000), isOwn: true },
  ]);
  const [inputValue, setInputValue] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const handleSend = () => {
    if (!inputValue.trim()) return;
    setMessages((prev) => [...prev, { id: Date.now().toString(), sender: "You", text: inputValue.trim(), timestamp: new Date(), isOwn: true }]);
    setInputValue("");
    setTimeout(() => {
      const responses = ["Nice play!", "Well done", "Good one", "Let's go!", "😄"];
      setMessages((prev) => [...prev, {
        id: (Date.now() + 1).toString(),
        sender: ["king.of.the.road", "MedoAdel010", "JJWE7"][Math.floor(Math.random() * 3)],
        text: responses[Math.floor(Math.random() * responses.length)],
        timestamp: new Date(),
        isOwn: false,
      }]);
    }, 1500);
  };

  return (
    <>
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className="absolute left-3 top-3 z-20 w-11 h-11 rounded-lg flex items-center justify-center transition-all"
          style={{ background: "rgba(26,26,26,0.85)", border: "1px solid #444", color: "#a1a1aa" }}
        >
          <MessageCircle className="w-5 h-5" />
        </button>
      )}

      {isOpen && (
        <div
          className="absolute left-3 top-3 z-20 w-72 rounded-xl overflow-hidden"
          style={{ background: "rgba(26,26,26,0.97)", border: "1px solid #333", boxShadow: "0 12px 40px rgba(0,0,0,0.6)", backdropFilter: "blur(8px)" }}
        >
          {/* Header */}
          <div style={{ borderBottom: "1px solid #2a2a2a" }}>
            <div className="p-2 flex items-center gap-2">
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSend()}
                placeholder="Tap to type..."
                className="flex-1 px-3 py-2 rounded-lg text-sm outline-none"
                style={{ background: "#222", border: "1px solid #444", color: "#e4e4e7" }}
              />
              <button
                onClick={handleSend}
                disabled={!inputValue.trim()}
                className="w-9 h-9 rounded-lg flex items-center justify-center transition-all"
                style={{
                  background: inputValue.trim() ? "linear-gradient(135deg, #22c55e, #16a34a)" : "#222",
                  color: inputValue.trim() ? "#fff" : "#555",
                  cursor: inputValue.trim() ? "pointer" : "not-allowed",
                }}
              >
                <Send className="w-4 h-4" />
              </button>
              <button
                onClick={() => setIsOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center"
                style={{ background: "rgba(239,68,68,0.8)", color: "#fff" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-3 pb-2 flex items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5 px-2 py-1 rounded" style={{ background: "#222" }}>
                <Users className="w-3.5 h-3.5" style={{ color: "#a1a1aa" }} />
                <span style={{ color: "#e4e4e7", fontSize: 11 }}>{playerCount}</span>
              </div>
              <div className="flex items-center gap-1.5 px-2 py-1 rounded" style={{ background: "#222" }}>
                <Eye className="w-3.5 h-3.5" style={{ color: "#a1a1aa" }} />
                <span style={{ color: "#e4e4e7", fontSize: 11 }}>{viewerCount}</span>
              </div>
              <div className="flex items-center gap-1.5 px-2 py-1 rounded ml-auto" style={{ background: "#222" }}>
                <div className="w-3 h-3 rounded-full flex items-center justify-center" style={{ background: "#eab308" }}>
                  <div className="w-1.5 h-1.5 rounded-full bg-white" />
                </div>
                <span style={{ color: "#e4e4e7", fontSize: 11, fontFamily: "monospace" }}>{elapsedTime}</span>
              </div>
            </div>
          </div>

          {/* Messages */}
          <div className="h-56 overflow-y-auto p-3 space-y-2">
            {messages.map((msg) => (
              <div key={msg.id} className={`flex flex-col ${msg.isOwn ? "items-end" : "items-start"}`}>
                {!msg.isOwn && <span style={{ fontSize: 10, color: "#666", marginBottom: 2, paddingLeft: 4 }}>{msg.sender}</span>}
                <div
                  className="max-w-[80%] px-3 py-1.5 rounded-lg text-sm"
                  style={{
                    background: msg.isOwn ? "rgba(34,197,94,0.2)" : "#222",
                    color: msg.isOwn ? "#86efac" : "#e4e4e7",
                    border: `1px solid ${msg.isOwn ? "rgba(34,197,94,0.3)" : "#333"}`,
                  }}
                >
                  {msg.text}
                </div>
                <span style={{ fontSize: 9, color: "#555", marginTop: 2, paddingLeft: 4 }}>
                  {msg.timestamp.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>
        </div>
      )}
    </>
  );
}
