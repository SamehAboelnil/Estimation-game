import { create } from 'zustand';
import { apiBase } from '../config/server';
import { errorText } from '../config/errorText';
import type { AvatarChoice } from '../lib/avatarArt';

const API = apiBase();
const REFRESH_KEY = 'refresh_token';

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  avatar_url: string | null;
  /** Chosen picture (face and colour); absent until the server sends it, then the id-based default is drawn. */
  avatar?: AvatarChoice | null;
  tier: string;
  online_status: string;
  xp: number;
  level: number;
  coins: number;
  games_played: number;
  win_lose_ratio: number;
  best_streak: number;
  linked_providers: string[];
}

interface AuthState {
  user: AuthUser | null;
  /** Access token lives in memory only — never persisted. */
  accessToken: string | null;
  isLoading: boolean;
  /**
   * Whether the stored session has been resolved. False only while a refresh token is being
   * exchanged at start-up; route guards wait for it instead of treating "no user yet" as signed out.
   * Separate from `isLoading`, which also drives form submits.
   */
  sessionReady: boolean;
  /** Set when the restore could not reach the server (token kept); cleared by a retry. */
  sessionUnreachable: boolean;
  error: string | null;
  _refreshTimer: ReturnType<typeof setTimeout> | null;

  // Internal token helpers
  _setTokens: (accessToken: string, refreshToken: string) => void;
  _clearTokens: () => void;
  _scheduleRefresh: (accessToken: string) => void;

  // Actions
  register: (username: string, email: string, password: string, avatarUrl?: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  loginOAuth: (provider: 'google' | 'apple', idToken: string, nickname?: string, avatarUrl?: string) => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  updateProfile: (updates: { username?: string; avatar_url?: string; online_status?: string }) => Promise<void>;
  linkProvider: (provider: 'google' | 'apple', idToken: string) => Promise<void>;
  unlinkProvider: (provider: 'google' | 'apple') => Promise<void>;
  refreshAccessToken: () => Promise<string | null>;
  /** Access token with more than 30 s left (or of unknown expiry); refreshes it otherwise. */
  getFreshAccessToken: () => Promise<string | null>;
  loadFromStorage: () => Promise<void>;
  /** Re-fetches the signed-in user's profile (e.g. coins after a purchase). */
  refreshProfile: () => Promise<void>;
  fetchWithAuth: <T>(url: string, init?: RequestInit) => Promise<T>;
  clearError: () => void;
}

/** Shown when the server cannot be reached at all. */
const NETWORK_ERROR = 'Cannot reach the server, try again.';

/** Error thrown by a sign-in/sign-up call: carries the HTTP status so the message can be friendly. */
function authFailure(res: Response, serverMessage: string | undefined, fallback: string, wrong401: string): Error {
  if (res.status === 401) return new Error(wrong401);
  if (res.status >= 500) return new Error('Something went wrong on our side, try again.');
  // Register conflicts arrive as readable text ("Email already registered"); anything bare/opaque gets the fallback.
  const text = serverMessage?.trim();
  return new Error(text && text !== 'unauthorized' ? text : fallback);
}

/** Plain sentences for the sign-in refusals the server names by code. */
const AUTH_CODE_TEXT: Readonly<Record<string, string>> = {
  EMAIL_TAKEN: 'An account with this email already exists. Sign in with your password.',
  PROVIDER_UNAVAILABLE: 'This sign-in is not available yet.',
  PROVIDER_ALREADY_LINKED: 'That account is already linked to another player.',
  LAST_SIGN_IN_METHOD: 'This is your only way to sign in, so it cannot be removed.',
  RATE_LIMITED: 'Too many tries. Wait a few minutes and try again.',
};

/** The sentence for a server error code, or undefined when it has none. */
function authCodeText(code: unknown): string | undefined {
  return typeof code === 'string' ? AUTH_CODE_TEXT[code] : undefined;
}

/** Extracts a displayable message from an unknown thrown value. */
function errorMessage(e: unknown): string {
  if (e instanceof TypeError || (e instanceof DOMException && e.name === 'AbortError')) return NETWORK_ERROR;
  return e instanceof Error ? e.message : String(e);
}

function parseJwtExp(token: string): number | null {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    return typeof payload.exp === 'number' ? payload.exp : null;
  } catch {
    return null;
  }
}

/** Network calls of the session restore give up after this long (an unreachable server must not hang the UI). */
const AUTH_TIMEOUT_MS = 8_000;
/** An access token with less than this left is refreshed before use. */
const FRESH_MARGIN_S = 30;

/** fetch that aborts after AUTH_TIMEOUT_MS (rejects like a network failure). */
async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), AUTH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Outcome of one refresh-token exchange. */
type RefreshResult =
  | { kind: 'ok'; accessToken: string }
  | { kind: 'none' }
  | { kind: 'rejected' }
  | { kind: 'unreachable' };

/** Status codes that mean the server refused the token (anything else is treated as transient). */
function isRejection(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/** True when a refresh token is stored (a session may be restored). */
function hasStoredSession(): boolean {
  try {
    return localStorage.getItem(REFRESH_KEY) !== null;
  } catch {
    return false;
  }
}

// Refresh tokens rotate, so concurrent exchanges of one token are wasteful and risky. Callers share
// one in-flight exchange, but only while the stored token is still the one that exchange sent: a
// different login must never join (or be undone by) another account's exchange.
let refreshInFlight: { sent: string; promise: Promise<RefreshResult> } | null = null;
let restoreInFlight: Promise<void> | null = null;

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  accessToken: null,
  isLoading: false,
  // A stored token means the first paint must wait for the restore (no flash of the login screen).
  sessionReady: !hasStoredSession(),
  sessionUnreachable: false,
  error: null,
  _refreshTimer: null,

  clearError: () => set({ error: null }),

  // ── Internal token helpers ──────────────────────────────────────────────────

  _scheduleRefresh(accessToken: string) {
    const exp = parseJwtExp(accessToken);
    if (!exp) return;
    const msUntilRefresh = (exp * 1000 - Date.now()) - 60_000;
    if (msUntilRefresh <= 0) return;

    const prev = get()._refreshTimer;
    if (prev) clearTimeout(prev);

    const timer = setTimeout(() => {
      get().refreshAccessToken();
    }, msUntilRefresh);

    set({ _refreshTimer: timer });
  },

  _setTokens(accessToken: string, refreshToken: string) {
    localStorage.setItem(REFRESH_KEY, refreshToken);
    set({ accessToken });
    get()._scheduleRefresh(accessToken);
  },

  _clearTokens() {
    localStorage.removeItem(REFRESH_KEY);
    const timer = get()._refreshTimer;
    if (timer) clearTimeout(timer);
    set({ accessToken: null, user: null, _refreshTimer: null });
  },

  // ── Auth actions ────────────────────────────────────────────────────────────

  async register(username, email, password, avatarUrl) {
    set({ isLoading: true, error: null });
    try {
      const res = await fetch(`${API}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, email, password, avatar_url: avatarUrl }),
      });
      const json = await res.json();
      if (!res.ok) throw authFailure(res, json.error?.message, 'Registration failed', 'Could not create the account.');
      get()._setTokens(json.data.tokens.access_token, json.data.tokens.refresh_token);
      set({ user: json.data.user, isLoading: false });
    } catch (e) {
      set({ error: errorMessage(e), isLoading: false });
      throw e;
    }
  },

  async login(email, password) {
    set({ isLoading: true, error: null });
    try {
      const res = await fetch(`${API}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const json = await res.json();
      if (!res.ok) throw authFailure(res, json.error?.message, 'Login failed', 'Wrong email or password.');
      get()._setTokens(json.data.tokens.access_token, json.data.tokens.refresh_token);
      set({ user: json.data.user, isLoading: false });
    } catch (e) {
      set({ error: errorMessage(e), isLoading: false });
      throw e;
    }
  },

  async loginOAuth(provider, idToken, nickname, avatarUrl) {
    set({ isLoading: true, error: null });
    try {
      const res = await fetch(`${API}/auth/oauth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, id_token: idToken, nickname, avatar_url: avatarUrl }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(authCodeText(json.error?.code) ?? errorText(json.error?.code));
      get()._setTokens(json.data.tokens.access_token, json.data.tokens.refresh_token);
      set({ user: json.data.user, isLoading: false });
    } catch (e) {
      set({ error: errorMessage(e), isLoading: false });
      throw e;
    }
  },

  async logout() {
    const refreshToken = localStorage.getItem(REFRESH_KEY);
    // Sign out locally first: an in-flight refresh or profile fetch must find nothing to resurrect.
    get()._clearTokens();
    if (refreshToken) {
      try {
        await fetchWithTimeout(`${API}/auth/logout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
      } catch {
        // best-effort
      }
    }
  },

  async deleteAccount() {
    const refreshToken = localStorage.getItem(REFRESH_KEY) ?? '';
    await get().fetchWithAuth(`${API}/auth/account`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    get()._clearTokens();
  },

  async changePassword(currentPassword, newPassword) {
    set({ isLoading: true, error: null });
    try {
      await get().fetchWithAuth(`${API}/auth/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      set({ isLoading: false });
    } catch (e) {
      set({ error: errorMessage(e), isLoading: false });
      throw e;
    }
  },

  async updateProfile(updates) {
    set({ isLoading: true, error: null });
    try {
      const json = await get().fetchWithAuth<{ data: AuthUser }>(`${API}/auth/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      set({ user: json.data, isLoading: false });
    } catch (e) {
      set({ error: errorMessage(e), isLoading: false });
      throw e;
    }
  },

  async linkProvider(provider, idToken) {
    const json = await get().fetchWithAuth<{ data: AuthUser }>(`${API}/auth/link-provider`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, id_token: idToken }),
    });
    set({ user: json.data });
  },

  async unlinkProvider(provider) {
    const json = await get().fetchWithAuth<{ data: AuthUser }>(`${API}/auth/unlink-provider`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, id_token: '' }),
    });
    set({ user: json.data });
  },

  async refreshAccessToken() {
    const stored = localStorage.getItem(REFRESH_KEY);
    if (!stored) return null;
    if (refreshInFlight === null || refreshInFlight.sent !== stored) {
      const sent = stored;
      const promise = (async (): Promise<RefreshResult> => {
        try {
          const res = await fetchWithTimeout(`${API}/auth/refresh`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh_token: sent }),
          });
          // The world may have changed while the request was out (logout, another login).
          const nowStored = localStorage.getItem(REFRESH_KEY);
          if (!res.ok) {
            if (!isRejection(res.status)) return { kind: 'unreachable' };
            if (nowStored !== sent) return { kind: 'none' };
            get()._clearTokens();
            return { kind: 'rejected' };
          }
          const json = await res.json();
          const received = json.data.refresh_token as string;
          // Re-read: a logout or login may have happened while the body was arriving.
          const storedAfter = localStorage.getItem(REFRESH_KEY);
          if (storedAfter !== sent && storedAfter !== received) return { kind: 'none' };
          get()._setTokens(json.data.access_token, received);
          return { kind: 'ok', accessToken: json.data.access_token as string };
        } catch {
          return { kind: 'unreachable' };
        }
      })();
      const flight = { sent, promise };
      refreshInFlight = flight;
      void promise.finally(() => {
        if (refreshInFlight === flight) refreshInFlight = null;
      });
    }
    const result = await refreshInFlight.promise;
    // A refusal already ended the session inside the exchange; a network failure keeps the token.
    return result.kind === 'ok' ? result.accessToken : null;
  },

  async getFreshAccessToken() {
    const token = get().accessToken;
    if (token !== null) {
      const exp = parseJwtExp(token);
      if (exp === null || exp * 1000 - Date.now() > FRESH_MARGIN_S * 1000) return token;
    }
    return get().refreshAccessToken();
  },

  loadFromStorage() {
    if (restoreInFlight === null) {
      restoreInFlight = (async () => {
        if (!hasStoredSession()) {
          set({ sessionReady: true, sessionUnreachable: false });
          return;
        }
        set({ sessionReady: false, sessionUnreachable: false });
        const accessToken = await get().refreshAccessToken();
        if (accessToken === null) {
          // Token gone or refused -> signed out; token still stored -> server unreachable.
          set({ sessionReady: true, sessionUnreachable: hasStoredSession() && get().user === null });
          return;
        }
        try {
          const res = await fetchWithTimeout(`${API}/auth/me`, { headers: { Authorization: `Bearer ${accessToken}` } });
          // Apply the result only if no logout/login replaced this session meanwhile.
          const current = get().accessToken === accessToken;
          if (!current) {
            set({ sessionReady: true });
          } else if (res.ok) {
            const json = await res.json();
            if (get().accessToken === accessToken) set({ user: json.data, sessionReady: true });
            else set({ sessionReady: true });
          } else if (isRejection(res.status)) {
            get()._clearTokens();
            set({ sessionReady: true });
          } else {
            set({ sessionReady: true, sessionUnreachable: true });
          }
        } catch {
          set({ sessionReady: true, sessionUnreachable: true });
        }
      })().finally(() => {
        restoreInFlight = null;
      });
    }
    return restoreInFlight;
  },

  async refreshProfile() {
    if (!get().user) return;
    try {
      const json = await get().fetchWithAuth<{ data: AuthUser }>(`${API}/auth/me`);
      if (get().user) set({ user: json.data });
    } catch {
      // keep the cached profile
    }
  },

  // ── Authenticated fetch with 401 retry ──────────────────────────────────────

  async fetchWithAuth<T>(url: string, init: RequestInit = {}): Promise<T> {
    const doRequest = async (token: string) => {
      return fetch(url, {
        ...init,
        headers: {
          ...init.headers,
          Authorization: `Bearer ${token}`,
        },
      });
    };

    let token = get().accessToken;
    if (!token) {
      token = await get().refreshAccessToken();
    }
    if (!token) throw new Error('Not authenticated');

    let res = await doRequest(token);

    if (res.status === 401) {
      const refreshed = await get().refreshAccessToken();
      if (!refreshed) throw new Error('Session expired');
      res = await doRequest(refreshed);
    }

    const json = await res.json();
    if (!res.ok) throw new Error(authCodeText(json.error?.code) ?? errorText(json.error?.code));
    return json as T;
  },
}));
