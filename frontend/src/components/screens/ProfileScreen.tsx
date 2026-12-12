import { useState } from "react";
import { useNavigate } from "react-router";
import { Pencil, Settings, Crown, X, LogOut, Trash2, Check, Link as LinkIcon } from "lucide-react";
import { useAuthStore } from "../../store/authStore";
import { api } from "../../lib/api";
import { useQueryClient } from "@tanstack/react-query";
import { endLocalSession } from "../../lib/endSession";
import { PROFILE_TEXT } from "../../config/profileText";
import { AVATAR_TEXT } from "../../config/avatarText";
import { avatarUrl, defaultAvatarFor } from "../../lib/avatars";
import type { AvatarChoice } from "../../lib/avatarArt";
import { AvatarSheet } from "../profile/AvatarSheet";

/** The player's own picture; tapping it (or the pencil) opens the avatar sheet. */
function ProfileAvatar({ avatar, name, onEdit }: { avatar: AvatarChoice; name: string; onEdit?: () => void }) {
  const picture = <img src={avatarUrl(avatar)} alt={name} className="w-full h-full object-cover" />;
  return (
    <div className="relative w-28 h-28">
      <div data-testid="profile-avatar" className="w-28 h-28 rounded-xl overflow-hidden" style={{ border: "4px solid #333" }}>{picture}</div>
      {onEdit && (
        <button type="button" data-testid="profile-avatar-edit" aria-label={AVATAR_TEXT.edit} onClick={onEdit}
          className="absolute inset-0 rounded-xl flex items-end justify-end p-1" style={{ background: "transparent" }}>
          <span className="rounded-full flex items-center justify-center" style={{ width: 30, height: 30, background: "#eab308", color: "#000", border: "2px solid #1a1a1a" }}><Pencil className="w-4 h-4" /></span>
        </button>
      )}
    </div>
  );
}

export function ProfileScreen() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const unlinkProvider = useAuthStore((s) => s.unlinkProvider);
  const queryClient = useQueryClient();
  const deleteAccount = useAuthStore((s) => s.deleteAccount);

  const username = user?.username ?? 'Player';
  // A Google photo is never shown (U6): the avatar is the chosen one, else the id-based default.
  const avatar: AvatarChoice = user?.avatar ?? defaultAvatarFor(user?.id ?? "");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [savedNote, setSavedNote] = useState(false);

  /** Stores only face and colour, then shows it at once. A failure throws so the sheet stays open. */
  const saveAvatar = async (choice: AvatarChoice) => {
    const token = await useAuthStore.getState().getFreshAccessToken();
    if (!user || !token) throw new Error("not signed in");
    await api.users.update(user.id, { avatar_config: { face: choice.face, color: choice.color } }, token);
    useAuthStore.setState({ user: { ...user, avatar: { face: choice.face, color: choice.color } } });
    setSavedNote(true);
  };

  const [showManageAccount, setShowManageAccount] = useState(false);

  const stats = {
    level: user?.level ?? 1,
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

  const [deleteStep, setDeleteStep] = useState<"idle" | "confirm" | "busy">("idle");
  const [deleteError, setDeleteError] = useState(false);
  const handleDelete = async () => {
    setDeleteStep("busy");
    setDeleteError(false);
    try {
      await deleteAccount();
      endLocalSession(queryClient);
      navigate("/auth");
    } catch {
      // The session itself had expired: the store signed us out, so there is no account left to delete here.
      if (useAuthStore.getState().user === null) {
        endLocalSession(queryClient);
        navigate("/auth");
        return;
      }
      setDeleteError(true);
      setDeleteStep("confirm");
    }
  };

  const handleLogout = async () => {
    await logout();
    endLocalSession(queryClient);
    navigate('/auth');
  };

  return (
    <div className="w-full h-full overflow-auto" style={{ background: "linear-gradient(180deg, #1a1a1a 0%, #0d0d0d 100%)", color: "#e4e4e7" }}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3" style={{ background: "rgba(26,26,26,0.9)", borderBottom: "1px solid #2a2a2a" }}>
        <button onClick={() => navigate(-1)} className="p-2 rounded-lg" style={{ color: "#a1a1aa" }}><X className="w-5 h-5" /></button>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 20, color: "#eab308", letterSpacing: 1 }}>Profile</h1>
        <button data-testid="profile-signout" onClick={() => void handleLogout()} className="px-2 min-h-[44px] rounded-lg flex items-center gap-1" style={{ color: "#a1a1aa", fontSize: 13 }}>
          <LogOut className="w-4 h-4" /> Sign out
        </button>
      </div>

      <div className="max-w-2xl mx-auto p-4">
        <div className="rounded-2xl p-5" style={{ background: "#1a1a1a", border: "1px solid #2a2a2a" }}>
          {/* Avatar + Info */}
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 mb-5">
            <ProfileAvatar avatar={avatar} name={username} onEdit={() => { setSavedNote(false); setSheetOpen(true); }} />
            <div className="flex-1 text-center sm:text-left space-y-2">
              <h2 style={{ fontSize: 26, fontFamily: 'var(--font-display)' }}>{username}</h2>
              {savedNote && <p role="status" data-testid="avatar-saved" style={{ fontSize: 13, color: "#22c55e" }}>{AVATAR_TEXT.saved}</p>}
              {stats.isSubscribed && <span data-testid="profile-tier" style={{ fontSize: 12, color: "#eab308" }}>Subscriber</span>}
              <div className="flex items-center justify-center sm:justify-start gap-3">
                <div className="flex items-center gap-2 px-4 py-2 rounded-lg" style={{ background: "rgba(234,179,8,0.15)", border: "1px solid rgba(234,179,8,0.3)" }}>
                  <Crown className="w-5 h-5" style={{ color: "#eab308" }} /><span style={{ fontSize: 22, color: "#eab308", fontFamily: 'var(--font-display)' }}>{stats.level}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Progress */}
          <div className="rounded-xl p-4 mb-4" style={{ background: "#111", border: "1px solid #2a2a2a" }}>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className="w-10 h-10 rounded-full flex items-center justify-center" style={{ background: "#222", border: "2px solid #333" }}>
                  <span data-testid="profile-level-mark" style={{ fontSize: 14, fontFamily: 'var(--font-display)' }}>{stats.level}</span>
                </div>
                <div>
                  <p style={{ fontSize: 20, color: "#eab308", fontFamily: 'var(--font-display)' }}>{stats.totalPoints.toLocaleString()}</p>
                  <p style={{ fontSize: 12, color: "#666" }}>{stats.totalPoints.toLocaleString()}/{stats.maxPoints.toLocaleString()}</p>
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
              { label: "Games Played", value: stats.gamesPlayed,},
              { label: "Win/Lose Ratio", value: stats.winLoseRatio.toFixed(2) },
              { label: "Best Round Win Streak", value: stats.bestStreak },
            ].map((s) => (
              <div key={s.label} className="rounded-xl p-3 flex items-center justify-between" style={{ background: "#111", border: "1px solid #2a2a2a" }}>
                <span style={{ fontSize: 13, color: "#a1a1aa" }}>{s.label}</span>
                <div className="flex items-center gap-2">
                  <span style={{ fontSize: 20, fontFamily: 'var(--font-display)' }}>{s.value}</span>
                </div>
              </div>
            ))}
          </div>

          <button onClick={() => setShowManageAccount(true)} className="w-full py-3 rounded-xl flex items-center justify-center gap-2"
            style={{ background: "#222", color: "#e4e4e7", fontSize: 14, fontFamily: 'var(--font-display)', border: "1px solid #333", cursor: "pointer" }}>
            <Settings className="w-4 h-4" /> Manage Account
          </button>
        </div>
      </div>

      {sheetOpen && <AvatarSheet current={avatar} onSave={saveAvatar} onClose={() => setSheetOpen(false)} />}

      {/* Manage Account Modal */}
      {showManageAccount && (
        <div className="fixed inset-0 flex items-center justify-center p-4 z-50" style={{ background: "rgba(0,0,0,0.85)", backdropFilter: "blur(4px)" }}>
          <div className="rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" style={{ background: "#1a1a1a", border: "1px solid #333" }}>
            <div className="sticky top-0 px-6 py-4" style={{ background: "#1a1a1a", borderBottom: "1px solid #2a2a2a" }}>
              <h2 className="text-center" style={{ fontSize: 20, fontFamily: 'var(--font-display)', color: "#eab308" }}>Manage Account</h2>
            </div>
            <div className="p-6">
              <div className="flex flex-col sm:flex-row gap-6 mb-6">
                <div className="flex justify-center"><ProfileAvatar avatar={avatar} name={username} /></div>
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
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 mb-6">
                <button onClick={() => void handleLogout()} className="py-3 rounded-lg flex items-center justify-center gap-2" style={{ background: "rgba(239,68,68,0.1)", color: "#ef4444", fontSize: 13, border: "1px solid rgba(239,68,68,0.3)", cursor: "pointer" }}>
                  <LogOut className="w-4 h-4" /> Sign Out
                </button>
                {deleteStep === "idle" ? (
                  <button data-testid="delete-account" onClick={() => setDeleteStep("confirm")} className="py-3 rounded-lg flex items-center justify-center gap-2" style={{ background: "transparent", color: "#a1a1aa", fontSize: 13, border: "1px solid #3f3f46" }}>
                    <Trash2 className="w-4 h-4" /> {PROFILE_TEXT.deleteAccount}
                  </button>
                ) : (
                  <div data-testid="delete-confirm" className="rounded-lg p-4 space-y-3" style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.4)" }}>
                    <p style={{ color: "#fca5a5", fontSize: 14, fontWeight: 700 }}>{PROFILE_TEXT.deleteTitle}</p>
                    <p style={{ color: "#d4d4d8", fontSize: 13 }}>{PROFILE_TEXT.deleteBody}</p>
                    {deleteError && <p role="alert" data-testid="delete-error" style={{ color: "#f87171", fontSize: 13 }}>{PROFILE_TEXT.deleteFailed}</p>}
                    <div className="flex gap-3">
                      <button data-testid="delete-cancel" disabled={deleteStep === "busy"} onClick={() => { setDeleteStep("idle"); setDeleteError(false); }} className="flex-1 py-2 rounded-lg" style={{ background: "#27272a", color: "#fff", fontSize: 13 }}>{PROFILE_TEXT.deleteCancel}</button>
                      <button data-testid="delete-confirm-yes" disabled={deleteStep === "busy"} onClick={() => void handleDelete()} className="flex-1 py-2 rounded-lg" style={{ background: "#b91c1c", color: "#fff", fontSize: 13 }}>{deleteStep === "busy" ? PROFILE_TEXT.deleting : PROFILE_TEXT.deleteConfirm}</button>
                    </div>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between pt-4" style={{ borderTop: "1px solid #2a2a2a" }}>
                <button onClick={() => setShowManageAccount(false)} className="flex items-center gap-2" style={{ color: "#eab308", fontSize: 14 }}>← Back</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
