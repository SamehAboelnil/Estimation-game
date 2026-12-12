import { useEffect, useMemo, useRef, useState } from "react";
import { AvatarStage, useAvatars3d } from "../Avatar3dLazy";
import { MajlisBackdrop } from "../MajlisBackdrop";
import { lookFor } from "../../lib/avatarLook";
import type { AvatarChoice } from "../../lib/avatarArt";
import { useNavigate } from "react-router";
import { Trophy, Plus, Zap, BookOpen, ShoppingCart, User, Bot, Shirt, SlidersHorizontal } from "lucide-react";
import { useRoomStore, rememberedRoomId, adoptRememberedRoom } from "../../store/roomStore";
import { avatarUrl, defaultAvatarFor } from "../../lib/avatars";
import { CLUB_TEXT } from "../../config/clubText";
import { useAuthStore } from "../../store/authStore";
import { ClubsTile } from "../clubs/ClubsTile";
import { WeeklyTile } from "../weekly/WeeklyTile";
import { FriendsTile } from "../friends/FriendsTile";
import { SettingsSheet } from "../settings/SettingsSheet";
import { SETTINGS_TEXT } from "../../config/settingsText";
import { UNWIRED_UI } from "../../config/features";
import { joinErrorText, normalizeInviteCode, stashJoinError, peekJoinError, clearJoinError } from "../../lib/joinCode";

const PLAY_BUTTON = "flex-1 rounded-xl py-4 flex items-center justify-center gap-3";
const PLAY_STYLE = { background: "#1a1a1a", border: "1px solid #333", cursor: "pointer" } as const;

/** The icon links beside the play buttons. */
const links = (): { icon: React.ReactNode; label: string; path: string }[] => [
  { icon: <Trophy className="w-5 h-5" />, label: "Ranks", path: "/leaderboard" },
  { icon: <BookOpen className="w-5 h-5" />, label: "Rules", path: "/rules" },
  { icon: <ShoppingCart className="w-5 h-5" />, label: "Shop", path: "/store" },
  { icon: <User className="w-5 h-5" />, label: "Profile", path: "/profile" },
  { icon: <SlidersHorizontal className="w-5 h-5" />, label: SETTINGS_TEXT.open, path: "settings" },
  // The avatar locker is built but not wired to the server yet (D70): no link while the flag is off.
  ...(UNWIRED_UI ? [{ icon: <Shirt className="w-5 h-5" />, label: "Locker", path: "/locker" }] : []),
];

/** The viewer's saved avatar standing in the majlis picture: live 3D when allowed, the 2D portrait otherwise. Face and colour only, no accessories (AD63e). */
function HomeAvatarPanel({ choice, name }: { choice: AvatarChoice; name: string }) {
  const avatars3d = useAvatars3d();
  const look = useMemo(() => lookFor(choice), [choice]);
  const portrait = <img data-testid="home-portrait" src={avatarUrl(choice)} alt={name} className="h-32 w-32 rounded-2xl object-cover" style={{ border: "3px solid rgba(255,255,255,0.3)" }} />;
  return (
    <div data-testid="home-avatar-panel" className="relative h-[200px] overflow-hidden rounded-3xl md:h-[260px]" style={{ border: "1px solid rgba(232,201,106,0.2)" }}>
      <MajlisBackdrop />
      {avatars3d ? (
        <AvatarStage look={look} action="idle" className="absolute inset-0" fallback={<div className="absolute inset-0 grid place-items-center">{portrait}</div>} />
      ) : (
        <div className="absolute inset-0 grid place-items-center">{portrait}</div>
      )}
    </div>
  );
}

export function HomeScreen() {
  const navigate = useNavigate();
  const navigateToCreateGame = useRoomStore((s) => s.navigateToCreateGame);
  const quickJoin = useRoomStore((s) => s.quickJoin);
  const joinByInviteCode = useRoomStore((s) => s.joinByInviteCode);
  const user = useAuthStore((s) => s.user);
  const username = user?.username ?? 'Player';
  const myAvatar = user?.avatar ?? defaultAvatarFor(user?.id ?? "");
  const [code, setCode] = useState("");
  // A table remembered by this device (the phone may have closed the app): offered, never rejoined by itself.
  const [rememberedRoom] = useState(() => rememberedRoomId(user?.id));
  const [codeError, setCodeError] = useState<string | null>(peekJoinError);
  const [joining, setJoining] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    clearJoinError();
    return () => { mounted.current = false; };
  }, []);

  const submitCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeInviteCode(code);
    if (!normalized) {
      setCodeError("Codes look like K7X-92M.");
      return;
    }
    setCodeError(null);
    setJoining(true);
    try {
      await joinByInviteCode(normalized, username);
    } catch (err) {
      // The store parks itself in an error phase on failure; go back to Home and say what happened.
      const text = joinErrorText(err instanceof Error ? err.message : "");
      // A failed join unmounts Home (error phase); then the next Home instance picks the message up.
      if (mounted.current) setCodeError(text);
      else stashJoinError(text);
      useRoomStore.setState({ phase: "idle", errorMessage: null });
    } finally {
      if (mounted.current) setJoining(false);
    }
  };

  return (
    <div className="w-full h-full overflow-auto" style={{ background: "linear-gradient(180deg, #1a1a1a 0%, #0d0d0d 100%)", color: "#e4e4e7" }}>
      {/* Top Bar: who you are and your coins */}
      <div className="flex items-center justify-between px-4 py-2" style={{ background: "rgba(26,26,26,0.9)", borderBottom: "1px solid #2a2a2a" }}>
        <button className="flex items-center gap-3" onClick={() => navigate("/profile")} style={{ cursor: "pointer" }}>
          <img data-testid="home-avatar" src={avatarUrl(user?.avatar ?? defaultAvatarFor(user?.id ?? ""))} alt={username} className="w-10 h-10 rounded-full object-cover" style={{ border: "2px solid #eab308" }} />
          <span style={{ fontSize: 14, color: "#e4e4e7" }}>{username}</span>
        </button>
        <div data-testid="home-coins" className="flex items-center gap-1 px-3 py-1 rounded-full" style={{ background: "#222", border: "1px solid #333" }}>
          <span style={{ color: "#eab308" }}>🪙</span>
          <span style={{ fontSize: 13, color: "#e4e4e7" }}>{(user?.coins ?? 0).toLocaleString()}</span>
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-4 p-4 max-w-4xl mx-auto">
        {/* Main column: play first. More entries (Clubs, Weekly tournament) go under the code field. */}
        <div className="flex-1 flex flex-col gap-4">
          {rememberedRoom !== null && (
            <button
              data-testid="back-to-table"
              onClick={() => { if (adoptRememberedRoom(user?.id) !== null) navigate("/game"); }}
              className="rounded-xl py-3 font-semibold"
              style={{ background: "#166534", color: "#fff", cursor: "pointer" }}
            >
              {CLUB_TEXT.backToYourTable}
            </button>
          )}
          <div className="flex flex-col md:flex-row gap-3">
            <button onClick={() => navigateToCreateGame()} className={PLAY_BUTTON} style={PLAY_STYLE}>
              <Plus className="w-8 h-8" style={{ color: "#22c55e" }} />
              <div className="text-left">
                <p style={{ fontSize: 12, color: "#a1a1aa" }}>Online</p>
                <p style={{ fontSize: 17, fontFamily: 'var(--font-display)' }}>New Game</p>
              </div>
            </button>
            <button onClick={() => void quickJoin(username, user?.id)} className={PLAY_BUTTON} style={PLAY_STYLE}>
              <Zap className="w-8 h-8" style={{ color: "#eab308" }} />
              <div className="text-left">
                <p style={{ fontSize: 12, color: "#a1a1aa" }}>Online</p>
                <p style={{ fontSize: 17, fontFamily: 'var(--font-display)' }}>Quick Join</p>
              </div>
            </button>
            <button data-testid="play-vs-bots" onClick={() => navigate("/offline")} className={PLAY_BUTTON} style={PLAY_STYLE}>
              <Bot className="w-8 h-8" style={{ color: "#60a5fa" }} />
              <div className="text-left">
                <p style={{ fontSize: 12, color: "#a1a1aa" }}>Offline</p>
                <p style={{ fontSize: 17, fontFamily: 'var(--font-display)' }}>Play vs Bots</p>
              </div>
            </button>
          </div>

          <form onSubmit={submitCode} className="flex flex-col gap-2">
            <label htmlFor="home-code" style={{ fontSize: 12, color: "#a1a1aa" }}>Have a code?</label>
            <div className="flex gap-2">
              <input
                id="home-code"
                data-testid="join-code-input"
                value={code}
                onChange={(e) => { setCode(e.target.value); setCodeError(null); }}
                placeholder="K7X-92M"
                maxLength={8}
                autoCapitalize="characters"
                autoComplete="off"
                className="flex-1 min-w-0 rounded-lg px-3 py-3"
                style={{ background: "#1a1a1a", border: "1px solid #333", color: "#e4e4e7", fontSize: 16, letterSpacing: 2, textTransform: "uppercase" }}
              />
              <button type="submit" disabled={joining || code.trim() === ""} data-testid="join-code-submit" className="rounded-lg px-5" style={{ background: "#22c55e", color: "#fff", fontWeight: 600, opacity: joining || code.trim() === "" ? 0.5 : 1 }}>
                {joining ? "Joining…" : "Join"}
              </button>
            </div>
            {codeError && <p role="alert" data-testid="join-code-error" style={{ fontSize: 13, color: "#f87171" }}>{codeError}</p>}
          </form>

          {/* Your avatar in the majlis: a picture of your saved face and colour, opens nothing (D79). */}
          <HomeAvatarPanel choice={myAvatar} name={username} />

          {/* Clubs and Weekly: two tiles per row */}
          <div className="grid grid-cols-2 gap-3">
            <ClubsTile onOpen={() => navigate("/clubs")} />
            <WeeklyTile onOpen={() => navigate("/weekly")} />
          </div>
          <FriendsTile onOpen={() => navigate("/friends")} />
        </div>

        {/* Links: a row of four on phones, a column beside the play area on desktop */}
        <div className={`grid ${UNWIRED_UI ? "grid-cols-3 min-[420px]:grid-cols-6" : "grid-cols-5"} md:flex md:flex-col gap-2 shrink-0`}>
          {links().map((item) => (
            <button key={item.label} data-testid={item.path === "settings" ? "home-settings" : undefined} onClick={() => (item.path === "settings" ? setSettingsOpen(true) : navigate(item.path))} className="md:w-24 py-3 rounded-xl flex flex-col items-center justify-center gap-1" style={{ background: "#1a1a1a", border: "1px solid #2a2a2a", color: "#a1a1aa", cursor: "pointer", fontSize: 12 }}>
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>
      {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
