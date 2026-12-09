import { create } from 'zustand';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8080';
const REFRESH_KEY = 'refresh_token';

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  avatar_url: string | null;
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
  loadFromStorage: () => Promise<void>;
  /** Re-fetches the signed-in user's profile (e.g. coins after a purchase). */
  refreshProfile: () => Promise<void>;
  fetchWithAuth: <T>(url: string, init?: RequestInit) => Promise<T>;
  clearError: () => void;
}

/** Extracts a displayable message from an unknown thrown value. */
function errorMessage(e: unknown): string {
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

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  accessToken: null,
  isLoading: false,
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
      if (!res.ok) throw new Error(json.error?.message ?? 'Registration failed');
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
      if (!res.ok) throw new Error(json.error?.message ?? 'Login failed');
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
      if (!res.ok) throw new Error(json.error?.message ?? 'OAuth login failed');
      get()._setTokens(json.data.tokens.access_token, json.data.tokens.refresh_token);
      set({ user: json.data.user, isLoading: false });
    } catch (e) {
      set({ error: errorMessage(e), isLoading: false });
      throw e;
    }
  },

  async logout() {
    const refreshToken = localStorage.getItem(REFRESH_KEY);
    if (refreshToken) {
      try {
        await fetch(`${API}/auth/logout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
      } catch {
        // best-effort
      }
    }
    get()._clearTokens();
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
    const refreshToken = localStorage.getItem(REFRESH_KEY);
    if (!refreshToken) return null;
    try {
      const res = await fetch(`${API}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) {
        get()._clearTokens();
        return null;
      }
      const json = await res.json();
      get()._setTokens(json.data.access_token, json.data.refresh_token);
      return json.data.access_token as string;
    } catch {
      get()._clearTokens();
      return null;
    }
  },

  async loadFromStorage() {
    const refreshToken = localStorage.getItem(REFRESH_KEY);
    if (!refreshToken) return;
    set({ isLoading: true });
    const newAccessToken = await get().refreshAccessToken();
    if (!newAccessToken) {
      set({ isLoading: false });
      return;
    }
    try {
      const json = await get().fetchWithAuth<{ data: AuthUser }>(`${API}/auth/me`);
      set({ user: json.data, isLoading: false });
    } catch {
      set({ isLoading: false });
    }
  },

  async refreshProfile() {
    if (!get().user) return;
    try {
      const json = await get().fetchWithAuth<{ data: AuthUser }>(`${API}/auth/me`);
      set({ user: json.data });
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
    if (!res.ok) throw new Error(json.error?.message ?? `Request failed: ${res.status}`);
    return json as T;
  },
}));
