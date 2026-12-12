interface ForgotPasswordScreenProps {
  onBack: () => void;
  /** Unused: there is no email service, so nothing is sent (#39). Kept so existing callers compile. */
  onSubmit?: (email: string) => Promise<void>;
}

/** Plain text for the unavailable reset flow. */
export const RESET_UNAVAILABLE_TEXT = "Password reset by email is not available yet.";

/**
 * Reset Password. No email service exists, so this page says so instead of pretending to send a link.
 * It is not linked from the sign-in screen; it only answers a direct visit.
 */
export function ForgotPasswordScreen({ onBack }: ForgotPasswordScreenProps) {
  return (
    <div
      className="w-full h-full flex items-center justify-center px-5"
      style={{ background: "radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)" }}
    >
      <div
        className="rounded-2xl flex flex-col overflow-hidden w-full"
        style={{ background: "#1a1a1a", maxWidth: 400, boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}
      >
        <div className="pt-6 pb-2 px-6 text-center">
          <h2 style={{ fontFamily: 'var(--font-display)', color: "#fff", fontSize: 22, letterSpacing: 1 }}>Reset Password</h2>
          <p data-testid="reset-unavailable" style={{ color: "#a1a1aa", fontSize: 13, marginTop: 10 }}>{RESET_UNAVAILABLE_TEXT}</p>
        </div>
        <div className="px-6 pb-6 pt-4">
          <button
            onClick={onBack}
            className="w-full py-3 rounded-xl"
            style={{ background: "linear-gradient(135deg, #22c55e, #16a34a)", color: "#fff", fontSize: 14, fontFamily: 'var(--font-display)', border: "none", cursor: "pointer" }}
          >
            BACK TO LOGIN
          </button>
        </div>
      </div>
    </div>
  );
}
