import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useRoomStore } from "../../store/roomStore";
import { useAuthStore } from "../../store/authStore";

type JoinState = "joining" | "error";

const ERROR_MESSAGES: Record<string, string> = {
  ROOM_NOT_FOUND: "This room link is invalid or has expired.",
  GAME_STARTED: "This game has already started.",
  ROOM_FULL: "This room is full.",
  LEFT_GAME: "You left this game. You cannot be seated again.",
};

export default function JoinByCodeScreen() {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const joinByRoomId = useRoomStore((s) => s.joinByRoomId);
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);

  // One POST per roomId even though React StrictMode runs effects twice in dev.
  const startedFor = useRef<string | null>(null);
  // The roomId on screen now; results for an older roomId are ignored.
  const current = useRef<string | undefined>(roomId);
  current.current = roomId;
  const [joinState, setJoinState] = useState<JoinState>("joining");
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    setJoinState("joining");
    setErrorMessage("");
    if (startedFor.current === (roomId ?? "")) return;
    startedFor.current = roomId ?? "";
    if (!accessToken) {
      sessionStorage.setItem("returnUrl", `/join/${roomId}`);
      navigate("/");
      return;
    }

    if (!roomId) {
      setJoinState("error");
      setErrorMessage("No room ID provided.");
      return;
    }

    const username = user?.username ?? "Player";
    joinByRoomId(roomId, username)
      .then(() => {
        if (current.current === roomId) navigate("/game", { replace: true });
      })
      .catch((err: Error) => {
        if (current.current !== roomId) return;
        // Server returns AppError::NotFound ("not found") for an unknown room id.
        const msg = err.message === "not found" ? "ROOM_NOT_FOUND" : err.message;
        setJoinState("error");
        setErrorMessage(ERROR_MESSAGES[msg] ?? "Failed to join. Please try again.");
      });
  }, [roomId]); // eslint-disable-line react-hooks/exhaustive-deps

  // The failed join left the room store in 'error' (which renders a bogus waiting room). Clear just
  // that; reset() would drop another live room.
  const goHome = () => {
    useRoomStore.setState({ phase: "idle", errorMessage: null });
    navigate("/");
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-green-800 to-green-950 flex items-center justify-center">
      {joinState === "joining" ? (
        <div className="flex flex-col items-center gap-4 text-white">
          <div className="w-12 h-12 border-4 border-green-300 border-t-transparent rounded-full animate-spin" />
          <p className="text-xl">Joining game...</p>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-6 text-white text-center px-8">
          <p className="text-2xl font-semibold">Could not join</p>
          <p className="text-gray-300">{errorMessage}</p>
          <button
            onClick={goHome}
            className="bg-green-600 hover:bg-green-500 text-white px-8 py-3 rounded-xl text-lg transition-all"
          >
            Go home
          </button>
        </div>
      )}
    </div>
  );
}
