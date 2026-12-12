import { useRoomStore } from '../../store/roomStore';
import { useAuthStore } from '../../store/authStore';

export default function NoRoomsScreen() {
  const quickJoin = useRoomStore((s) => s.quickJoin);
  const reset = useRoomStore((s) => s.reset);
  const navigateToCreateGame = useRoomStore((s) => s.navigateToCreateGame);
  const user = useAuthStore((s) => s.user);
  const username = user?.username ?? 'Player';

  return (
    <div
      className="w-full h-full flex items-center justify-center px-5"
      style={{ background: "radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)" }}
    >
      <div
        className="rounded-2xl flex flex-col items-center overflow-hidden w-full"
        style={{ background: "#1a1a1a", maxWidth: 400, boxShadow: "0 20px 60px rgba(0,0,0,0.7)", padding: "32px 24px" }}
      >
        <div
          className="rounded-full flex items-center justify-center mb-4"
          style={{ width: 64, height: 64, background: "rgba(239,68,68,0.1)", border: "2px solid #ef4444" }}
        >
          <span style={{ fontSize: 28 }}>🔍</span>
        </div>

        <h2 style={{ fontFamily: 'var(--font-display)', color: "#fff", fontSize: 20, letterSpacing: 1 }}>
          No Rooms Found
        </h2>
        <p style={{ color: "#a1a1aa", fontSize: 13, marginTop: 6, textAlign: "center" }}>
          We couldn't find an available game. Create your own or search again.
        </p>

        <div className="flex gap-3 mt-6 w-full">
          <button
            onClick={navigateToCreateGame}
            className="flex-1 py-3 rounded-xl"
            style={{ background: "linear-gradient(135deg, #eab308, #ca8a04)", color: "#000", fontSize: 14, fontFamily: 'var(--font-display)', border: "none", cursor: "pointer" }}
          >
            CREATE GAME
          </button>
          <button
            onClick={() => void quickJoin(username)}
            className="flex-1 py-3 rounded-xl"
            style={{ background: "#2a2a2a", color: "#a1a1aa", fontSize: 14, fontFamily: 'var(--font-display)', border: "1px solid #444", cursor: "pointer" }}
          >
            TRY AGAIN
          </button>
        </div>

        <button
          onClick={reset}
          style={{ marginTop: 12, color: "#666", fontSize: 13, background: "none", border: "none", cursor: "pointer" }}
        >
          ← Back to Home
        </button>
      </div>
    </div>
  );
}
