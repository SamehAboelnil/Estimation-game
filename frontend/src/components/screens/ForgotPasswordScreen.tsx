import { useState } from "react";

interface ForgotPasswordScreenProps {
  onBack: () => void;
  onSubmit: (email: string) => Promise<void>;
}

export function ForgotPasswordScreen({ onBack, onSubmit }: ForgotPasswordScreenProps) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "success">("idle");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setState("loading");
    try {
      await onSubmit(email);
      setState("success");
    } catch {
      setState("idle");
    }
  };

  return (
    <div
      className="w-full h-full flex items-center justify-center px-5"
      style={{
        background: "radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)",
      }}
    >
      <div
        className="rounded-2xl flex flex-col overflow-hidden w-full"
        style={{ background: "#1a1a1a", maxWidth: 400, boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}
      >
        <div className="pt-6 pb-2 px-6 text-center">
          <h2 style={{ fontFamily: "'Cinzel', serif", color: "#fff", fontSize: 22, letterSpacing: 1 }}>
            Reset Password
          </h2>
          <p style={{ color: "#a1a1aa", fontSize: 13, marginTop: 6 }}>
            {state === "success"
              ? "Check your inbox for a reset link."
              : "Enter your email and we'll send you a reset link."}
          </p>
        </div>

        {state === "success" ? (
          <div className="px-6 pb-6 pt-4 flex flex-col items-center gap-4">
            <div
              className="rounded-full flex items-center justify-center"
              style={{ width: 64, height: 64, background: "rgba(34,197,94,0.15)", border: "2px solid #22c55e" }}
            >
              <span style={{ fontSize: 28 }}>✓</span>
            </div>
            <p style={{ color: "#a1a1aa", fontSize: 13, textAlign: "center" }}>
              A password reset link has been sent to <strong style={{ color: "#e4e4e7" }}>{email}</strong>
            </p>
            <button
              onClick={onBack}
              className="w-full py-3 rounded-xl"
              style={{
                background: "linear-gradient(135deg, #22c55e, #16a34a)",
                color: "#fff",
                fontSize: 14,
                fontFamily: "'Cinzel', serif",
                border: "none",
                cursor: "pointer",
              }}
            >
              BACK TO LOGIN
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="px-6 pb-6 pt-2 flex flex-col gap-4">
            <div>
              <label style={{ color: "#a1a1aa", fontSize: 11, letterSpacing: 1, textTransform: "uppercase" }}>
                Email Address
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
                className="w-full mt-1 px-4 py-3 rounded-xl outline-none"
                style={{
                  background: "#222",
                  border: "1px solid #444",
                  color: "#e4e4e7",
                  fontSize: 14,
                }}
              />
            </div>
            <button
              type="submit"
              disabled={state === "loading"}
              className="w-full py-3 rounded-xl"
              style={{
                background: state === "loading" ? "#2a2a2a" : "linear-gradient(135deg, #22c55e, #16a34a)",
                color: state === "loading" ? "#666" : "#fff",
                fontSize: 14,
                fontFamily: "'Cinzel', serif",
                border: "none",
                cursor: state === "loading" ? "not-allowed" : "pointer",
              }}
            >
              {state === "loading" ? "SENDING…" : "SEND RESET LINK"}
            </button>
            <button
              type="button"
              onClick={onBack}
              style={{ color: "#a1a1aa", fontSize: 13, background: "none", border: "none", cursor: "pointer" }}
            >
              ← Back to login
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
