import { useState } from "react";
import { useNavigate } from "react-router";
import { ImageWithFallback } from "../game/figma/ImageWithFallback";
import { Settings, Trophy, Crown, RefreshCw, MoreHorizontal, X, Edit, LogOut, Trash2, Lock, Zap, Check, Link as LinkIcon } from "lucide-react";
import { useAuthStore } from "../../store/authStore";

/** The same avatar as Home: the photo if there is one, else the first letter in a gold ring. */
function ProfileAvatar({ src, name }: { src: string | null; name: string }) {
  return (
    <div data-testid="profile-avatar" className="w-28 h-28 rounded-xl overflow-hidden flex items-center justify-center" style={{ border: "4px solid #333", background: src ? undefined : "#333" }}>
      {src ? (
        <ImageWithFallback src={src} alt={name} className="w-full h-full object-cover" />
      ) : (
        <span style={{ color: "#eab308", fontSize: 44, fontFamily: "'Cinzel', serif" }}>{(name.trim().charAt(0) || "?").toUpperCase()}</span>
      )}
    </div>
  );
}

export function ProfileScreen() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const unlinkProvider = useAuthStore((s) => s.unlinkProvider);

  const username = user?.username ?? 'Player';
  const userAvatar = user?.avatar_url ?? null;

  const [showManageAccount, setShowManageAccount] = useState(false);
  const [isOnline, setIsOnline] = useState(true);

  const stats = {
    level: user?.level ?? 1,
    trophies: 0,
    totalPoints: user?.xp ?? 0,
    maxPoints: 75000,
    gamesPlayed: user?.games_played ?? 0,
    winLoseRatio: user?.win_lose_ratio ?? 0,
    bestStreak: user?.best_streak ?? 0,
    isSubscribed: user?.tier === 'gold' || user?.tier === 'silver',
  };

  const linkedProviders = user?.linked_providers ?? [];

  // Linking needs a real provider id token (OAuth redirect flow); not wired yet (AD16, M5).
  const handleUnlinkAccount = async (provider: "apple" | "google") => {
    await unlinkProvider(provider);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/auth');
  };

  return (
    <div className="w-full h-full overflow-auto" style={{ background: "linear-gradient(180deg, #1a1a1a 0%, #0d0d0d 100%)", color: "#e4e4e7" }}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3" style={{ background: "rgba(26,26,26,0.9)", borderBottom: "1px solid #2a2a2a" }}>
        <button onClick={() => navigate(-1)} className="p-2 rounded-lg" style={{ color: "#a1a1aa" }}><X className="w-5 h-5" /></button>
        <h1 style={{ fontFamily: "'Cinzel', serif", fontSize: 20, color: "#eab308", letterSpacing: 1 }}>Profile</h1>
        <button data-testid="profile-signout" onClick={() => void handleLogout()} className="px-2 min-h-[44px] rounded-lg flex items-center gap-1" style={{ color: "#a1a1aa", fontSize: 13 }}>
          <LogOut className="w-4 h-4" /> Sign out
        </button>
      </div>

      <div className="max-w-2xl mx-auto p-4">
        <div className="rounded-2xl p-5" style={{ background: "#1a1a1a", border: "1px solid #2a2a2a" }}>
          {/* Avatar + Info */}
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 mb-5">
            <ProfileAvatar src={userAvatar} name={username} />
            <div className="flex-1 text-center sm:text-left space-y-2">
              <h2 style={{ fontSize: 26, fontFamily: "'Cinzel', serif" }}>{username}</h2>
              {!stats.isSubscribed && (
                <button className="px-3 py-1 rounded-full" style={{ fontSize: 12, color: "#eab308", border: "1px solid #eab308" }}>+ Not Subscribed</button>
              )}
              <div className="flex items-center justify-center sm:justify-start gap-4">
                <button onClick={() => setIsOnline(true)} className="flex items-center gap-2 px-3 py-1.5 rounded-lg"
                  style={{ background: isOnline ? "rgba(34,197,94,0.2)" : "#222", color: isOnline ? "#22c55e" : "#666", border: `1px solid ${isOnline ? "#22c55e33" : "#333"}` }}>
                  <div className="w-2 h-2 rounded-full" style={{ background: isOnline ? "#22c55e" : "#666" }} /><span style={{ fontSize: 13 }}>Online</span>
                </button>
                <button onClick={() => setIsOnline(false)} className="flex items-center gap-2 px-3 py-1.5 rounded-lg"
                  style={{ background: !isOnline ? "rgba(255,255,255,0.1)" : "#222", color: !isOnline ? "#a1a1aa" : "#666", border: `1px solid ${!isOnline ? "#555" : "#333"}` }}>
                  <div className="w-2 h-2 rounded-full" style={{ background: !isOnline ? "#a1a1aa" : "#666" }} /><span style={{ fontSize: 13 }}>Offline</span>
                </button>
              </div>
              <div className="flex items-center justify-center sm:justify-start gap-3">
                <div className="flex items-center gap-2 px-4 py-2 rounded-lg" style={{ background: "rgba(234,179,8,0.15)", border: "1px solid rgba(234,179,8,0.3)" }}>
                  <Crown className="w-5 h-5" style={{ color: "#eab308" }} /><span style={{ fontSize: 22, color: "#eab308", fontFamily: "'Cinzel', serif" }}>{stats.level}</span>
                </div>
                <div className="flex items-center gap-2 px-4 py-2 rounded-lg" style={{ background: "#222", border: "1px solid #333" }}>
                  <Trophy className="w-5 h-5" style={{ color: "#a1a1aa" }} /><span style={{ fontSize: 22, fontFamily: "'Cinzel', serif" }}>{stats.trophies}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Progress */}
          <div className="rounded-xl p-4 mb-4" style={{ background: "#111", border: "1px solid #2a2a2a" }}>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className="w-10 h-10 rounded-full flex items-center justify-center" style={{ background: "#222", border: "2px solid #333" }}>
                  <span style={{ fontSize: 14, fontFamily: "'Cinzel', serif" }}>II</span>
                </div>
                <div>
                  <p style={{ fontSize: 20, color: "#eab308", fontFamily: "'Cinzel', serif" }}>{stats.totalPoints.toLocaleString()}</p>
                  <p style={{ fontSize: 10, color: "#666" }}>{stats.totalPoints.toLocaleString()}/{stats.maxPoints.toLocaleString()}</p>
                </div>
              </div>
            </div>
            <div className="w-full rounded-full h-2 overflow-hidden" style={{ background: "#222" }}>
              <div className="h-full rounded-full" style={{ width: `${Math.min(100, (stats.totalPoints / stats.maxPoints) * 100)}%`, background: "linear-gradient(90deg, #22c55e, #eab308)" }} />
            </div>
          </div>

          {/* Stats */}
          <div className="grid gap-2 mb-4">
            {[
              { label: "Games Played", value: stats.gamesPlayed, icon: <RefreshCw className="w-4 h-4" style={{ color: "#555" }} /> },
              { label: "Win/Lose Ratio", value: stats.winLoseRatio.toFixed(2), icon: <MoreHorizontal className="w-4 h-4" style={{ color: "#555" }} /> },
              { label: "Best Round Win Streak", value: stats.bestStreak, icon: <MoreHorizontal className="w-4 h-4" style={{ color: "#555" }} /> },
            ].map((s) => (
              <div key={s.label} className="rounded-xl p-3 flex items-center justify-between" style={{ background: "#111", border: "1px solid #2a2a2a" }}>
                <span style={{ fontSize: 13, color: "#a1a1aa" }}>{s.label}</span>
                <div className="flex items-center gap-2">
                  <span style={{ fontSize: 20, fontFamily: "'Cinzel', serif" }}>{s.value}</span>
                  <button className="p-1.5 rounded-lg">{s.icon}</button>
                </div>
              </div>
            ))}
          </div>

          <button onClick={() => setShowManageAccount(true)} className="w-full py-3 rounded-xl flex items-center justify-center gap-2"
            style={{ background: "#222", color: "#e4e4e7", fontSize: 14, fontFamily: "'Cinzel', serif", border: "1px solid #333", cursor: "pointer" }}>
            <Settings className="w-4 h-4" /> Manage Account
          </button>
        </div>
      </div>

      {/* Manage Account Modal */}
      {showManageAccount && (
        <div className="fixed inset-0 flex items-center justify-center p-4 z-50" style={{ background: "rgba(0,0,0,0.85)", backdropFilter: "blur(4px)" }}>
          <div className="rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" style={{ background: "#1a1a1a", border: "1px solid #333" }}>
            <div className="sticky top-0 px-6 py-4" style={{ background: "#1a1a1a", borderBottom: "1px solid #2a2a2a" }}>
              <h2 className="text-center" style={{ fontSize: 20, fontFamily: "'Cinzel', serif", color: "#eab308" }}>Manage Account</h2>
            </div>
            <div className="p-6">
              <div className="flex flex-col sm:flex-row gap-6 mb-6">
                <div className="flex justify-center"><ProfileAvatar src={userAvatar} name={username} /></div>
                <div className="flex-1 space-y-2">
                  {(["apple", "google"] as const).map((p) => {
                    const isLinked = linkedProviders.includes(p);
                    return (
                      <div key={p} className="flex items-center justify-between rounded-lg px-3 py-2" style={{ background: "#222" }}>
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded flex items-center justify-center" style={{ background: p === "apple" ? "#000" : "#fff" }}>
                            <span style={{ color: p === "google" ? "#dc2626" : "#fff", fontSize: 12 }}>{p === "apple" ? "🍎" : "G"}</span>
                          </div>
                          {isLinked ? (
                            <button onClick={() => void handleUnlinkAccount(p)} className="flex items-center gap-1" style={{ color: "#22c55e", fontSize: 13 }}><Check className="w-4 h-4" /> Linked</button>
                          ) : (
                            <button disabled aria-label={`Link ${p} (coming soon)`} className="flex items-center gap-1" style={{ color: "#666", fontSize: 13, cursor: "not-allowed" }}><LinkIcon className="w-4 h-4" /> Coming soon</button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  <button className="w-full rounded-lg px-3 py-2 flex items-center justify-center gap-2" style={{ background: "#222", color: "#eab308", fontSize: 13 }}>
                    <Lock className="w-4 h-4" /> Set Password
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 mb-6">
                <button className="py-3 rounded-lg flex items-center justify-center gap-2" style={{ background: "#222", color: "#e4e4e7", fontSize: 13 }}>
                  <Edit className="w-4 h-4" /> Change Username
                </button>
                <button onClick={() => void handleLogout()} className="py-3 rounded-lg flex items-center justify-center gap-2" style={{ background: "rgba(239,68,68,0.1)", color: "#ef4444", fontSize: 13, border: "1px solid rgba(239,68,68,0.3)", cursor: "pointer" }}>
                  <LogOut className="w-4 h-4" /> Sign Out
                </button>
              </div>
              <div className="rounded-xl p-4 mb-4" style={{ background: "linear-gradient(135deg, rgba(234,179,8,0.08), rgba(202,138,4,0.04))", border: "1px solid rgba(234,179,8,0.2)" }}>
                <div className="space-y-2 mb-4">
                  {[
                    { icon: <X className="w-4 h-4" />, bg: "rgba(239,68,68,0.2)", text: "Remove Ads" },
                    { icon: <span>🪙</span>, bg: "rgba(234,179,8,0.2)", text: "Extra Coins" },
                    { icon: <Zap className="w-4 h-4" />, bg: "rgba(59,130,246,0.2)", text: "Extra XP" },
                    { icon: <span>⚡</span>, bg: "rgba(168,85,247,0.2)", text: "RP x2 Boosters" },
                  ].map((b) => (
                    <div key={b.text} className="flex items-center gap-2" style={{ fontSize: 13 }}>
                      <div className="w-8 h-8 rounded-full flex items-center justify-center" style={{ background: b.bg }}>{b.icon}</div>
                      <span>{b.text}</span>
                    </div>
                  ))}
                </div>
                <button className="w-full py-3 rounded-lg" style={{ background: "linear-gradient(135deg, #eab308, #ca8a04)", color: "#000", fontSize: 16, fontFamily: "'Cinzel', serif" }}>
                  SUBSCRIBE
                </button>
              </div>
              <div className="flex items-center justify-between pt-4" style={{ borderTop: "1px solid #2a2a2a" }}>
                <button onClick={() => setShowManageAccount(false)} className="flex items-center gap-2" style={{ color: "#eab308", fontSize: 14 }}>← Back</button>
                <button className="flex items-center gap-2" style={{ color: "#ef4444", fontSize: 14 }}>Delete Account <Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
