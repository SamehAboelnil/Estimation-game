import { useNavigate } from "react-router";
import { Trophy, Users, Plus, Zap, Settings, Globe, ShoppingCart, Home, Bot } from "lucide-react";
import { useRoomStore } from "../../store/roomStore";
import { useAuthStore } from "../../store/authStore";

export function HomeScreen() {
  const navigate = useNavigate();
  const navigateToCreateGame = useRoomStore((s) => s.navigateToCreateGame);
  const quickJoin = useRoomStore((s) => s.quickJoin);
  const user = useAuthStore((s) => s.user);
  const username = user?.username ?? 'Player';

  const nav = (s: string) => {
    if (s === "setup") navigateToCreateGame();
    else if (s === "game") void quickJoin(username, user?.id);
    else if (s === "profile") navigate("/profile");
    else navigate(`/${s}`);
  };

  return (
    <div className="w-full h-full overflow-auto" style={{ background: "linear-gradient(180deg, #1a1a1a 0%, #0d0d0d 100%)", color: "#e4e4e7" }}>
      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 py-2" style={{ background: "rgba(26,26,26,0.9)", borderBottom: "1px solid #2a2a2a" }}>
        <div className="flex items-center gap-3">
          <button className="p-2 rounded-lg" style={{ background: "#222", border: "1px solid #333" }}>
            <Users className="w-5 h-5" style={{ color: "#a1a1aa" }} />
          </button>
          <div className="flex items-center gap-1 px-3 py-1 rounded-full" style={{ background: "#222", border: "1px solid #333" }}>
            <span style={{ color: "#eab308" }}>🪙</span>
            <span style={{ fontSize: 13, color: "#e4e4e7" }}>670</span>
          </div>
          <button className="px-4 py-1 rounded-full" style={{ background: "linear-gradient(135deg, #eab308, #ca8a04)", color: "#000", fontSize: 12, fontFamily: "'Cinzel', serif" }}>
            SUBSCRIBE
          </button>
        </div>
        <div className="flex flex-col items-center cursor-pointer" onClick={() => nav("profile")}>
          <div className="w-10 h-10 rounded-full flex items-center justify-center" style={{ background: "#333", border: "2px solid #eab308", color: "#eab308", fontSize: 14, fontFamily: "'Cinzel', serif" }}>
            {username[0]?.toUpperCase() ?? 'P'}
          </div>
          <span style={{ fontSize: 10, color: "#a1a1aa" }}>{username}</span>
        </div>
        <div className="flex items-center gap-3">
          <span style={{ fontSize: 12, color: "#a1a1aa" }}>RP Booster</span>
          <div className="flex items-center gap-1 px-3 py-1 rounded-full" style={{ background: "#222", border: "1px solid #333" }}>
            <span style={{ color: "#eab308" }}>🪙</span>
            <span style={{ fontSize: 13 }}>670</span>
          </div>
          <button className="w-7 h-7 rounded-full flex items-center justify-center" style={{ background: "#22c55e", color: "#fff", fontSize: 16 }}>+</button>
        </div>
      </div>

      <div className="flex gap-4 p-4 max-w-6xl mx-auto">
        {/* Left Column */}
        <div className="flex flex-col gap-3 w-[320px] shrink-0">
          <div className="rounded-xl p-3" style={{ background: "linear-gradient(135deg, rgba(234,179,8,0.12), rgba(202,138,4,0.06))", border: "1px solid rgba(234,179,8,0.2)" }}>
            <div className="flex items-center gap-1 mb-2">
              <Trophy className="w-4 h-4" style={{ color: "#eab308" }} />
              <span style={{ color: "#eab308", fontSize: 13, fontFamily: "'Cinzel', serif" }}>Championship Winner</span>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-lg flex items-center justify-center" style={{ background: "#22c55e", color: "#fff", fontSize: 16 }}>K</div>
              <div>
                <p style={{ fontSize: 13 }}>#1 Kamiloz</p>
                <p style={{ fontSize: 11, color: "#a1a1aa" }}>Scored: 22 🪙</p>
              </div>
            </div>
            <p style={{ fontSize: 11, color: "#eab308", marginTop: 8 }}>🏆 Join Next Championship — 6 Days Left</p>
          </div>

          <div className="rounded-xl p-3" style={{ background: "linear-gradient(135deg, rgba(234,179,8,0.08), rgba(202,138,4,0.03))", border: "1px solid rgba(234,179,8,0.12)" }}>
            <p style={{ fontSize: 11, color: "#eab308", marginBottom: 6 }}>Weekly RP Leaderboard Winner</p>
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-lg flex items-center justify-center" style={{ background: "#16a34a", color: "#fff", fontSize: 16 }}>G</div>
              <div>
                <p style={{ fontSize: 13 }}>#1 GHORILLA</p>
                <p style={{ fontSize: 11, color: "#a1a1aa" }}>Scored: 7,612 🪙</p>
              </div>
            </div>
          </div>

          <button
            onClick={() => nav("profile")}
            className="rounded-xl p-3 flex items-center gap-3 text-left w-full"
            style={{ background: "#1a1a1a", border: "1px solid #2a2a2a", cursor: "pointer" }}
          >
            <div className="w-14 h-14 rounded-lg flex items-center justify-center" style={{ background: "#333", color: "#a1a1aa", fontSize: 22 }}>
              {username[0]?.toUpperCase() ?? 'P'}
            </div>
            <div>
              <p style={{ fontSize: 13 }}>{username}</p>
              <p style={{ fontSize: 11, color: "#a1a1aa" }}>🪙 0 | 🎯 0</p>
            </div>
          </button>
        </div>

        {/* Center */}
        <div className="flex-1 flex flex-col gap-3">
          <div className="rounded-xl p-6 flex items-center justify-center min-h-[180px]" style={{ background: "linear-gradient(135deg, #14532d, #1a1a1a)", border: "1px solid #22c55e33" }}>
            <div className="text-center">
              <div style={{ fontSize: 40, marginBottom: 8 }}>🎁</div>
              <p style={{ color: "#eab308", fontSize: 17, fontFamily: "'Cinzel', serif" }}>SURPRISE</p>
              <p style={{ color: "#fff", fontSize: 22, fontFamily: "'Cinzel', serif" }}>BOOSTED RP!</p>
            </div>
          </div>

          <div className="flex items-center gap-4" style={{ fontSize: 11, color: "#a1a1aa" }}>
            <span>PLAY <span style={{ color: "#eab308" }}>4 DAYS</span> +1,000 🪙</span>
            <div className="flex gap-1">
              {["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"].map((d) => (
                <div key={d} className="flex flex-col items-center">
                  <div className="w-3 h-3 rounded-full" style={{ border: "1px solid #555" }} />
                  <span style={{ fontSize: 9, marginTop: 2 }}>{d}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex gap-3 mt-2">
            <button onClick={() => nav("setup")} className="flex-1 rounded-xl py-4 flex items-center justify-center gap-3" style={{ background: "#1a1a1a", border: "1px solid #333", cursor: "pointer" }}>
              <Plus className="w-8 h-8" style={{ color: "#22c55e" }} />
              <div className="text-left">
                <p style={{ fontSize: 11, color: "#a1a1aa" }}>Online</p>
                <p style={{ fontSize: 17, fontFamily: "'Cinzel', serif" }}>New Game</p>
              </div>
            </button>
            <button onClick={() => nav("game")} className="flex-1 rounded-xl py-4 flex items-center justify-center gap-3" style={{ background: "#1a1a1a", border: "1px solid #333", cursor: "pointer" }}>
              <Zap className="w-8 h-8" style={{ color: "#eab308" }} />
              <div className="text-left">
                <p style={{ fontSize: 11, color: "#a1a1aa" }}>Online</p>
                <p style={{ fontSize: 17, fontFamily: "'Cinzel', serif" }}>Quick Join</p>
              </div>
            </button>
            <button data-testid="play-vs-bots" onClick={() => navigate("/offline")} className="flex-1 rounded-xl py-4 flex items-center justify-center gap-3" style={{ background: "#1a1a1a", border: "1px solid #333", cursor: "pointer" }}>
              <Bot className="w-8 h-8" style={{ color: "#60a5fa" }} />
              <div className="text-left">
                <p style={{ fontSize: 11, color: "#a1a1aa" }}>Offline</p>
                <p style={{ fontSize: 17, fontFamily: "'Cinzel', serif" }}>Play vs Bots</p>
              </div>
            </button>
          </div>
        </div>

        {/* Right */}
        <div className="flex flex-col gap-2 shrink-0">
          {[
            { icon: <Trophy className="w-5 h-5" />, label: "Ranks", path: "/leaderboard" },
            { icon: <Globe className="w-5 h-5" />, label: "Social", path: "/" },
            { icon: <Settings className="w-5 h-5" />, label: "Settings", path: "/rules" },
            { icon: <ShoppingCart className="w-5 h-5" />, label: "Shop", path: "/store" },
          ].map((item) => (
            <button key={item.label} onClick={() => navigate(item.path)} className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ background: "#1a1a1a", border: "1px solid #2a2a2a", color: "#a1a1aa", cursor: "pointer" }}>
              {item.icon}
            </button>
          ))}
          <div className="flex-1" />
          <button className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ background: "#1a1a1a", border: "1px solid #2a2a2a", color: "#a1a1aa" }}>
            <Home className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
