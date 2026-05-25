/**
 * OAuth provider URL builders.
 *
 * Both Google and Apple use the OAuth 2.0 implicit flow so the id_token is
 * returned directly in the URL fragment after the user authenticates.
 * The server receives this token and uses it as the provider_id.
 *
 * Required env vars (add to frontend/.env.local):
 *   VITE_GOOGLE_CLIENT_ID  — Google Cloud Console → Credentials → OAuth 2.0 Client ID
 *   VITE_APPLE_CLIENT_ID   — Apple Developer → Certificates, IDs & Profiles → Services ID
 *
 * Both providers must have `<origin>/auth/callback` in their allowed redirect URIs.
 * For local dev: http://localhost:5173/auth/callback
 */

const CALLBACK_URL = () => `${window.location.origin}/auth/callback`;

/** Redirects to Google's consent screen. Returns the id_token in the URL fragment. */
export function buildGoogleAuthUrl(): string {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new Error(
      'Google Sign-In is not configured.\n' +
      'Add VITE_GOOGLE_CLIENT_ID to your frontend/.env.local file.\n' +
      'See .env.example for details.'
    );
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: CALLBACK_URL(),
    response_type: 'id_token',
    scope: 'openid email profile',
    // nonce is required when requesting id_token via implicit flow
    nonce: crypto.randomUUID(),
    // state carries the provider name back to the callback page
    state: 'google',
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

/** Redirects to Apple's sign-in page. Returns the id_token in the URL fragment. */
export function buildAppleAuthUrl(): string {
  const clientId = import.meta.env.VITE_APPLE_CLIENT_ID;
  if (!clientId) {
    throw new Error(
      'Apple Sign-In is not configured.\n' +
      'Add VITE_APPLE_CLIENT_ID to your frontend/.env.local file.\n' +
      'See .env.example for details.'
    );
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: CALLBACK_URL(),
    response_type: 'id_token',
    scope: 'openid email name',
    response_mode: 'fragment',
    state: 'apple',
  });

  return `https://appleid.apple.com/auth/authorize?${params}`;
}
