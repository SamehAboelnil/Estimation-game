import { useRoomStore } from '../../store/roomStore';

export default function SearchingScreen() {
  const searchElapsed = useRoomStore((s) => s.searchElapsed);
  const leaveRoom = useRoomStore((s) => s.leaveRoom);

  const pct = Math.min(100, (searchElapsed / 60) * 100);

  return (
    <div
      className="w-full h-full flex items-center justify-center px-5"
      style={{ background: "radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)" }}
    >
      <div
        className="rounded-2xl flex flex-col items-center overflow-hidden w-full"
        style={{ background: "#1a1a1a", maxWidth: 400, boxShadow: "0 20px 60px rgba(0,0,0,0.7)", padding: "32px 24px" }}
      >
        {/* Spinner */}
        <div
          className="rounded-full mb-5"
          style={{
            width: 64,
            height: 64,
            border: "3px solid #333",
            borderTopColor: "#22c55e",
            animation: "spin 1s linear infinite",
          }}
        />

        <h2 style={{ fontFamily: 'var(--font-display)', color: "#fff", fontSize: 20, letterSpacing: 1 }}>
          Searching for a Game…
        </h2>
        <p style={{ color: "#a1a1aa", fontSize: 13, marginTop: 6 }}>{searchElapsed}s elapsed</p>

        {/* Progress */}
        <div className="w-full mt-4 rounded-full overflow-hidden" style={{ height: 4, background: "#2a2a2a" }}>
          <div className="h-full rounded-full" style={{ width: `${pct}%`, background: "#22c55e", transition: "width 1s linear" }} />
        </div>

        <button
          onClick={() => void leaveRoom()}
          className="mt-5 px-8 py-2.5 rounded-xl"
          style={{ background: "#2a2a2a", color: "#a1a1aa", fontSize: 14, fontFamily: 'var(--font-display)', border: "1px solid #444", cursor: "pointer" }}
        >
          CANCEL
        </button>

        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    </div>
  );
}
