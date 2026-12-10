import { SAMEH_TEXT } from '../../config/samehText'
import { useEffect, useState } from "react";
import { ImageWithFallback } from "../game/figma/ImageWithFallback";
import { Mail, Eye, EyeOff, User, Check } from "lucide-react";
import { useNavigate, useLocation } from "react-router";
import { useAuthStore } from "../../store/authStore";
import { buildGoogleAuthUrl, buildAppleAuthUrl } from "../../lib/oauthProviders";
import { safeReturnPath, stashReturnPath } from "../../lib/returnPath";
import { BRAND_NAME } from "../../config/brand";

type AuthMode = "login" | "signup";

const AVATAR_OPTIONS = [
  "https://images.unsplash.com/photo-1643732994192-03856731da2d?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200",
  "https://images.unsplash.com/photo-1586297135537-94bc9ba060aa?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200",
  "https://images.unsplash.com/photo-1762708590808-c453c0e4fb0f?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200",
  "https://images.unsplash.com/photo-1706824261799-55343861e08e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200",
  "https://images.unsplash.com/photo-1656339907799-bef84de61ef1?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200",
  "https://images.unsplash.com/photo-1758599543111-36ce5c34fceb?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200",
  "https://images.unsplash.com/photo-1762833656874-771c87d26c39?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200",
  "https://images.unsplash.com/photo-1695485121912-25c7ea05119c?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200",
  "https://images.unsplash.com/photo-1563775338924-c4b96058fd90?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200",
  "https://images.unsplash.com/photo-1492633397843-92adffad3d1c?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200",
  "https://images.unsplash.com/photo-1758518727888-ffa196002e59?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200",
  "https://images.unsplash.com/photo-1771766691105-455a273c6ca6?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200",
];

export function AuthScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const returnUrl = safeReturnPath((location.state as { returnUrl?: string } | null)?.returnUrl);

  const login = useAuthStore((s) => s.login);
  const register = useAuthStore((s) => s.register);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const clearError = useAuthStore((s) => s.clearError);

  const user = useAuthStore((s) => s.user);

  // A restored (or just established) session never sits on the login form.
  useEffect(() => {
    if (user) navigate(returnUrl, { replace: true });
  }, [user, returnUrl, navigate]);

  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nickname, setNickname] = useState("");
  const [selectedAvatar, setSelectedAvatar] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "signup" && (!nickname.trim() || !selectedAvatar)) {
      setFormError("Please choose a nickname and avatar.");
      return;
    }
    setFormError(null);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await register(nickname, email, password, selectedAvatar ?? undefined);
      }
      navigate(returnUrl, { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Authentication failed.");
    }
  };

  const handleOAuth = (provider: 'google' | 'apple') => {
    setFormError(null);
    try {
      const url = provider === 'google' ? buildGoogleAuthUrl() : buildAppleAuthUrl();
      stashReturnPath(returnUrl);
      window.location.href = url;
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "OAuth failed.");
    }
  };

  const loading = isLoading;
  const shownError = formError ?? error;

  return (
    <div
      className="w-full h-full flex items-center justify-center p-4"
      style={{ background: "radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)" }}
    >
      {/* Background suit decorations */}
      <div className="absolute inset-0 overflow-hidden opacity-5 pointer-events-none">
        <div className="absolute top-10 left-10" style={{ fontSize: 120 }}>♠</div>
        <div className="absolute top-20 right-20" style={{ fontSize: 120, color: "#ef4444" }}>♥</div>
        <div className="absolute bottom-20 left-20" style={{ fontSize: 120, color: "#ef4444" }}>♦</div>
        <div className="absolute bottom-10 right-10" style={{ fontSize: 120 }}>♣</div>
      </div>

      <div className="relative w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-6">
          <div className="flex items-center justify-center gap-2 mb-2">
            <span style={{ fontSize: 36 }}>♠</span>
            <h1 style={{ fontFamily: "'Cinzel', serif", color: "#eab308", fontSize: 28, letterSpacing: 1 }}>
              {BRAND_NAME}
            </h1>
            <span style={{ fontSize: 36, color: "#ef4444" }}>♥</span>
          </div>
          <p style={{ color: "#22c55e", fontSize: 13, opacity: 0.8 }}>The Ultimate Card Game Experience</p>
        </div>

        {/* Auth Card */}
        <div className="rounded-2xl overflow-hidden" style={{ background: "#1a1a1a", border: "1px solid #333", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}>
          {/* Mode Toggle */}
          <div className="flex" style={{ borderBottom: "1px solid #2a2a2a" }}>
            {(["login", "signup"] as const).map((m) => (
              <button
                key={m}
                onClick={() => { setMode(m); setFormError(null); clearError(); }}
                className="flex-1 py-3 transition-colors"
                style={{
                  background: mode === m ? "linear-gradient(135deg, #22c55e, #16a34a)" : "#111",
                  color: mode === m ? "#fff" : "#666",
                  fontSize: 14,
                  fontFamily: "'Cinzel', serif",
                  letterSpacing: 1,
                }}
              >
                {m === "login" ? "Login" : "Sign Up"}
              </button>
            ))}
          </div>

          <div className="p-6">
            {/* Social Login */}
            <div className="space-y-2 mb-5">
              <button
                onClick={() => handleOAuth('apple')}
                className="w-full py-3 px-4 rounded-xl flex items-center justify-center gap-3"
                style={{ background: "#000", color: "#fff", fontSize: 14, border: "1px solid #333" }}
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/>
                </svg>
                Continue with Apple
              </button>
              <button
                onClick={() => handleOAuth('google')}
                className="w-full py-3 px-4 rounded-xl flex items-center justify-center gap-3"
                style={{ background: "#222", color: "#e4e4e7", fontSize: 14, border: "1px solid #444" }}
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                </svg>
                Continue with Google
              </button>
            </div>

            {/* Divider */}
            <div className="relative mb-5">
              <div className="absolute inset-0 flex items-center"><div className="w-full" style={{ borderTop: "1px solid #333" }} /></div>
              <div className="relative flex justify-center"><span className="px-4" style={{ background: "#1a1a1a", color: "#666", fontSize: 12 }}>OR</span></div>
            </div>

            {/* Form */}
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              {mode === "signup" && (
                <div>
                  <label style={{ color: "#a1a1aa", fontSize: 11, letterSpacing: 1, textTransform: "uppercase" as const }}>Nickname</label>
                  <div className="relative mt-1">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "#555" }} />
                    <input type="text" value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="Enter your nickname" required
                      className="w-full pl-10 pr-4 py-3 rounded-xl outline-none" style={{ background: "#222", border: "1px solid #444", color: "#e4e4e7", fontSize: 14 }} />
                  </div>
                </div>
              )}

              <div>
                <label style={{ color: "#a1a1aa", fontSize: 11, letterSpacing: 1, textTransform: "uppercase" as const }}>Email</label>
                <div className="relative mt-1">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "#555" }} />
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="your@email.com" required
                    className="w-full pl-10 pr-4 py-3 rounded-xl outline-none" style={{ background: "#222", border: "1px solid #444", color: "#e4e4e7", fontSize: 14 }} />
                </div>
              </div>

              <div>
                <label style={{ color: "#a1a1aa", fontSize: 11, letterSpacing: 1, textTransform: "uppercase" as const }}>Password</label>
                <div className="relative mt-1">
                  <input type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required
                    className="w-full pl-4 pr-10 py-3 rounded-xl outline-none" style={{ background: "#222", border: "1px solid #444", color: "#e4e4e7", fontSize: 14 }} />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2" style={{ color: "#555" }}>
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {mode === "signup" && (
                <div>
                  <label style={{ color: "#a1a1aa", fontSize: 11, letterSpacing: 1, textTransform: "uppercase" as const }}>Choose Your Avatar</label>
                  <div className="grid grid-cols-6 gap-2 mt-2 max-h-48 overflow-y-auto p-2 rounded-lg" style={{ background: "#111" }}>
                    {AVATAR_OPTIONS.map((url, i) => (
                      <button key={i} type="button" onClick={() => setSelectedAvatar(url)}
                        className="aspect-square rounded-lg overflow-hidden relative transition-all"
                        style={{
                          border: selectedAvatar === url ? "3px solid #eab308" : "2px solid #333",
                          transform: selectedAvatar === url ? "scale(1.05)" : "scale(1)",
                        }}
                      >
                        <ImageWithFallback src={url} alt={`Avatar ${i + 1}`} className="w-full h-full object-cover" />
                        {selectedAvatar === url && (
                          <div className="absolute inset-0 flex items-center justify-center" style={{ background: "rgba(234,179,8,0.3)" }}>
                            <div className="rounded-full p-0.5" style={{ background: "#eab308" }}>
                              <Check className="w-3 h-3 text-black" />
                            </div>
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {shownError && <p style={{ color: "#ef4444", fontSize: 12, textAlign: "center" }}>{shownError}</p>}

              <button type="submit" disabled={loading} className="w-full py-3 rounded-xl" style={{
                background: loading ? "#2a2a2a" : "linear-gradient(135deg, #22c55e, #16a34a)",
                color: loading ? "#666" : "#fff",
                fontSize: 15,
                fontFamily: "'Cinzel', serif",
                letterSpacing: 1.5,
                border: "none",
                cursor: loading ? "not-allowed" : "pointer",
              }}>
                {mode === "login" ? "Login" : "Create Account"}
              </button>
            </form>

            {mode === "login" && (
              <div className="mt-3 text-center">
                <button
                  onClick={() => navigate('/auth/forgot-password')}
                  style={{ color: "#22c55e", fontSize: 13, background: "none", border: "none", cursor: "pointer" }}
                >
                  Forgot Password?
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="text-center mt-4">
          <button
            data-testid="play-offline"
            onClick={() => navigate('/offline')}
            style={{ color: "#a1a1aa", fontSize: 13, background: "none", border: "none", cursor: "pointer", textDecoration: "underline" }}
          >
            Play offline
          </button>
          <button
            data-testid="sameh-link"
            onClick={() => navigate('/sameh')}
            style={{ color: "#a1a1aa", fontSize: 13, background: "none", border: "none", cursor: "pointer", textDecoration: "underline", marginLeft: 16 }}
          >
            {SAMEH_TEXT.link}
          </button>
        </div>

        <p className="text-center mt-4" style={{ color: "rgba(255,255,255,0.3)", fontSize: 11 }}>
          By continuing, you agree to our Terms of Service and Privacy Policy
        </p>
      </div>
    </div>
  );
}
