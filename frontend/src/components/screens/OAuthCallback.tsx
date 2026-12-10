/**
 * OAuthCallback — handles the redirect from Google / Apple after authentication.
 *
 * Both providers append the id_token to the URL fragment (#id_token=...&state=google).
 * This component reads the fragment, calls the server, then navigates home.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuthStore } from '../../store/authStore';
import { takeReturnPath } from '../../lib/returnPath';

export function OAuthCallback() {
  const navigate = useNavigate();
  const loginOAuth = useAuthStore((s) => s.loginOAuth);
  const [status, setStatus] = useState<'working' | 'error'>('working');
  const [errorMsg, setErrorMsg] = useState('');
  // StrictMode runs the effect twice on the same instance: read the stored page once and keep it here.
  const target = useRef<string | null>(null);

  useEffect(() => {
    // Params come back in the URL fragment (#) for implicit flow.
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    // Apple uses fragment; fall back to search params just in case.
    const search  = new URLSearchParams(window.location.search);

    const idToken  = fragment.get('id_token')  ?? search.get('id_token');
    const provider = fragment.get('state')     ?? search.get('state');
    const error    = fragment.get('error')     ?? search.get('error');
    const errorDesc = fragment.get('error_description') ?? search.get('error_description');

    if (error) {
      setStatus('error');
      setErrorMsg(errorDesc ?? error);
      return;
    }

    if (!idToken || (provider !== 'google' && provider !== 'apple')) {
      setStatus('error');
      setErrorMsg('Invalid OAuth callback — missing id_token or provider.');
      return;
    }

    target.current ??= takeReturnPath();
    const to = target.current;
    loginOAuth(provider, idToken)
      .then(() => navigate(to, { replace: true }))
      .catch((e: Error) => {
        setStatus('error');
        setErrorMsg(e.message ?? 'Sign-in failed. Please try again.');
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (status === 'error') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-green-900 via-green-800 to-emerald-900 flex items-center justify-center p-6">
        <div className="bg-white/95 rounded-2xl shadow-2xl p-8 max-w-md w-full text-center">
          <p className="text-2xl mb-3">⚠️</p>
          <h2 className="text-xl font-bold text-gray-800 mb-2">Sign-in failed</h2>
          <p className="text-gray-600 text-sm mb-6 whitespace-pre-line">{errorMsg}</p>
          <button
            onClick={() => navigate('/auth', { replace: true })}
            className="w-full bg-green-600 hover:bg-green-700 text-white py-3 rounded-lg font-semibold transition-colors"
          >
            Back to Login
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-900 via-green-800 to-emerald-900 flex items-center justify-center">
      <div className="text-white text-center space-y-4">
        <div className="w-12 h-12 border-4 border-white border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-lg font-medium">Completing sign-in…</p>
      </div>
    </div>
  );
}
