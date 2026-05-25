/**
 * Unit tests for authStore.
 *
 * All network calls are intercepted with vi.stubGlobal('fetch', …) so no
 * real server is required.  localStorage is reset between tests via
 * vitest's built-in jsdom environment.
 */
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { useAuthStore } from '../store/authStore';

// ── helpers ──────────────────────────────────────────────────────────────────

function makeFakeJwt(expOffsetSeconds = 3600): string {
  const exp = Math.floor(Date.now() / 1000) + expOffsetSeconds;
  const header  = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ sub: 'test-user-id', exp, jti: 'test-jti' }));
  return `${header}.${payload}.fake-sig`;
}

const FAKE_USER = {
  id: 'user-123',
  username: 'testuser',
  email: 'test@example.com',
  avatar_url: null,
  tier: 'free',
  online_status: 'online',
  xp: 0,
  level: 1,
  coins: 500,
  games_played: 0,
  win_lose_ratio: 0,
  best_streak: 0,
  linked_providers: [],
};

function mockFetchSuccess(body: object, status = 200) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }));
}

function mockFetchFail(body: object, status = 400) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: false,
    status,
    json: async () => body,
  }));
}

// ── setup / teardown ─────────────────────────────────────────────────────────

beforeEach(() => {
  // Reset Zustand store to initial state between tests.
  useAuthStore.setState({
    user: null,
    accessToken: null,
    isLoading: false,
    error: null,
    _refreshTimer: null,
  });
  localStorage.clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ── 1. register stores tokens and user ───────────────────────────────────────

describe('register', () => {
  it('stores access token in memory and refresh token in localStorage', async () => {
    const accessToken = makeFakeJwt();
    mockFetchSuccess({
      data: {
        tokens: { access_token: accessToken, refresh_token: 'rt-abc' },
        user: FAKE_USER,
      },
      error: null,
    });

    const { register } = useAuthStore.getState();
    await register('testuser', 'test@example.com', 'Password123!');

    const state = useAuthStore.getState();
    expect(state.accessToken).toBe(accessToken);
    expect(state.user).toEqual(FAKE_USER);
    expect(localStorage.getItem('refresh_token')).toBe('rt-abc');
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
  });

  it('sets error and rethrows on failure', async () => {
    mockFetchFail({ error: { code: 'EMAIL_TAKEN', message: 'Email already taken' }, data: null }, 409);

    const { register } = useAuthStore.getState();
    await expect(register('x', 'x@x.com', 'pass')).rejects.toThrow();
    expect(useAuthStore.getState().error).toBeTruthy();
    expect(useAuthStore.getState().isLoading).toBe(false);
  });
});

// ── 2. login stores tokens and user ──────────────────────────────────────────

describe('login', () => {
  it('stores tokens and sets user on success', async () => {
    const accessToken = makeFakeJwt();
    mockFetchSuccess({
      data: {
        tokens: { access_token: accessToken, refresh_token: 'rt-login' },
        user: FAKE_USER,
      },
      error: null,
    });

    await useAuthStore.getState().login('test@example.com', 'Password123!');

    expect(useAuthStore.getState().user?.email).toBe('test@example.com');
    expect(localStorage.getItem('refresh_token')).toBe('rt-login');
  });

  it('does NOT store access token in localStorage', async () => {
    const accessToken = makeFakeJwt();
    mockFetchSuccess({
      data: {
        tokens: { access_token: accessToken, refresh_token: 'rt-check' },
        user: FAKE_USER,
      },
      error: null,
    });

    await useAuthStore.getState().login('test@example.com', 'Password123!');

    const stored = JSON.stringify(localStorage);
    expect(stored).not.toContain('access_token');
    expect(stored).not.toContain(accessToken);
  });
});

// ── 3. logout clears state and localStorage ───────────────────────────────────

describe('logout', () => {
  it('clears user, accessToken, and localStorage', async () => {
    // Pre-populate state as if logged in.
    useAuthStore.setState({ user: FAKE_USER, accessToken: 'some-token' });
    localStorage.setItem('refresh_token', 'rt-xyz');

    // Logout endpoint responds ok (best-effort, so we stub a simple ok).
    mockFetchSuccess({ data: null, error: null });

    await useAuthStore.getState().logout();

    const state = useAuthStore.getState();
    expect(state.user).toBeNull();
    expect(state.accessToken).toBeNull();
    expect(localStorage.getItem('refresh_token')).toBeNull();
  });
});

// ── 4. refreshAccessToken returns new access token ────────────────────────────

describe('refreshAccessToken', () => {
  it('returns a new access token and updates state', async () => {
    localStorage.setItem('refresh_token', 'stored-rt');
    const newToken = makeFakeJwt();
    mockFetchSuccess({
      data: { access_token: newToken, refresh_token: 'new-rt' },
      error: null,
    });

    const result = await useAuthStore.getState().refreshAccessToken();

    expect(result).toBe(newToken);
    expect(useAuthStore.getState().accessToken).toBe(newToken);
    expect(localStorage.getItem('refresh_token')).toBe('new-rt');
  });

  it('returns null and clears state when no refresh token', async () => {
    // No refresh token in localStorage.
    const result = await useAuthStore.getState().refreshAccessToken();
    expect(result).toBeNull();
  });

  it('clears state when refresh fails', async () => {
    localStorage.setItem('refresh_token', 'expired-rt');
    mockFetchFail({ error: 'UNAUTHORIZED', data: null }, 401);

    const result = await useAuthStore.getState().refreshAccessToken();

    expect(result).toBeNull();
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(localStorage.getItem('refresh_token')).toBeNull();
  });
});

// ── 5. fetchWithAuth retries on 401 ──────────────────────────────────────────

describe('fetchWithAuth', () => {
  it('retries with refreshed token after 401 and succeeds', async () => {
    const freshToken = makeFakeJwt();
    localStorage.setItem('refresh_token', 'rt-retry');
    useAuthStore.setState({ accessToken: 'old-token' });

    // First call returns 401; second call (after refresh) returns 200.
    const fetchMock = vi.fn()
      // First attempt — 401
      .mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({ error: 'UNAUTHORIZED', data: null }) })
      // Refresh call returns new token
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ data: { access_token: freshToken, refresh_token: 'rt-new' } }) })
      // Retry with new token succeeds
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ data: { result: 'ok' } }) });

    vi.stubGlobal('fetch', fetchMock);

    const result = await useAuthStore.getState().fetchWithAuth<{ data: { result: string } }>('http://localhost/api/test');
    expect((result as any).data.result).toBe('ok');
  });
});

// ── 6. updateProfile updates user in store ────────────────────────────────────

describe('updateProfile', () => {
  it('updates user state after successful PATCH', async () => {
    useAuthStore.setState({ user: FAKE_USER, accessToken: makeFakeJwt() });

    const updatedUser = { ...FAKE_USER, username: 'newname' };
    mockFetchSuccess({ data: updatedUser, error: null });

    await useAuthStore.getState().updateProfile({ username: 'newname' });

    expect(useAuthStore.getState().user?.username).toBe('newname');
  });
});

// ── 7. loadFromStorage restores session ──────────────────────────────────────

describe('loadFromStorage', () => {
  it('does nothing when no refresh token in storage', async () => {
    await useAuthStore.getState().loadFromStorage();
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().isLoading).toBe(false);
  });

  it('fetches user and restores session when refresh token exists', async () => {
    localStorage.setItem('refresh_token', 'stored-rt');
    const newToken = makeFakeJwt();

    const fetchMock = vi.fn()
      // refreshAccessToken call
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ data: { access_token: newToken, refresh_token: 'new-rt' } }) })
      // fetchWithAuth /auth/me call
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ data: FAKE_USER }) });

    vi.stubGlobal('fetch', fetchMock);

    await useAuthStore.getState().loadFromStorage();

    expect(useAuthStore.getState().user).toEqual(FAKE_USER);
    expect(useAuthStore.getState().isLoading).toBe(false);
  });
});

// ── 8. clearError resets error field ─────────────────────────────────────────

describe('clearError', () => {
  it('sets error to null', () => {
    useAuthStore.setState({ error: 'some error' });
    useAuthStore.getState().clearError();
    expect(useAuthStore.getState().error).toBeNull();
  });
});
