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

describe('friendly auth errors', () => {
  it('wrong password (401 "unauthorized") reads as wrong email or password', async () => {
    mockFetchFail({ error: { code: 'UNAUTHORIZED', message: 'unauthorized' }, data: null }, 401);
    await expect(useAuthStore.getState().login('a@b.com', 'x')).rejects.toThrow('Wrong email or password.');
    expect(useAuthStore.getState().error).toBe('Wrong email or password.');
  });

  it('a network failure reads as cannot reach the server', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(useAuthStore.getState().login('a@b.com', 'x')).rejects.toThrow();
    expect(useAuthStore.getState().error).toBe('Cannot reach the server, try again.');
  });

  it('register keeps a readable server message and hides a bare "unauthorized"', async () => {
    mockFetchFail({ error: { code: 'BAD_REQUEST', message: 'Email already registered' }, data: null }, 400);
    await expect(useAuthStore.getState().register('n', 'a@b.com', 'pw')).rejects.toThrow('Email already registered');
    mockFetchFail({ error: { code: 'UNAUTHORIZED', message: 'unauthorized' }, data: null }, 401);
    await expect(useAuthStore.getState().register('n', 'a@b.com', 'pw')).rejects.toThrow('Could not create the account.');
  });

  it('a server error reads as our side', async () => {
    mockFetchFail({ error: { code: 'INTERNAL_ERROR', message: 'internal server error' }, data: null }, 500);
    await expect(useAuthStore.getState().register('n', 'a@b.com', 'pw')).rejects.toThrow('Something went wrong on our side, try again.');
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
    expect(result.data.result).toBe('ok');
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

// ── session restore (#12) ────────────────────────────────────────────────────

describe('session restore', () => {
  function route(handlers: Record<string, () => { status: number; body?: object } | Promise<never>>) {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const path = new URL(url, 'http://x').pathname;
      calls.push(path);
      const h = handlers[path];
      if (!h) throw new Error(`unexpected ${path}`);
      const r = await h();
      return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body ?? {} };
    }));
    return calls;
  }
  const okRefresh = () => ({ status: 200, body: { data: { access_token: makeFakeJwt(), refresh_token: 'rt-new' } } });
  const okMe = () => ({ status: 200, body: { data: FAKE_USER } });

  it('is not ready while a stored token is being exchanged, and ready without one', async () => {
    useAuthStore.setState({ sessionReady: true });
    localStorage.setItem('refresh_token', 'rt-old');
    route({ '/auth/refresh': okRefresh, '/auth/me': okMe });
    const p = useAuthStore.getState().loadFromStorage();
    expect(useAuthStore.getState().sessionReady).toBe(false);
    await p;
    const s = useAuthStore.getState();
    expect(s.sessionReady).toBe(true);
    expect(s.user).toEqual(FAKE_USER);
    expect(localStorage.getItem('refresh_token')).toBe('rt-new');

    localStorage.clear();
    useAuthStore.setState({ user: null, sessionReady: false });
    await useAuthStore.getState().loadFromStorage();
    expect(useAuthStore.getState().sessionReady).toBe(true);
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('StrictMode double restore exchanges the rotating token once', async () => {
    localStorage.setItem('refresh_token', 'rt-old');
    const calls = route({ '/auth/refresh': okRefresh, '/auth/me': okMe });
    await Promise.all([useAuthStore.getState().loadFromStorage(), useAuthStore.getState().loadFromStorage()]);
    expect(calls.filter((c) => c === '/auth/refresh')).toHaveLength(1);
    expect(useAuthStore.getState().user).toEqual(FAKE_USER);
  });

  it('concurrent refreshes share one exchange and both succeed', async () => {
    localStorage.setItem('refresh_token', 'rt-old');
    const calls = route({ '/auth/refresh': okRefresh });
    const [a, b] = await Promise.all([useAuthStore.getState().refreshAccessToken(), useAuthStore.getState().refreshAccessToken()]);
    expect(a).toBeTruthy();
    expect(b).toBe(a);
    expect(calls).toHaveLength(1);
    expect(localStorage.getItem('refresh_token')).toBe('rt-new');
  });

  it('a refused token signs out and clears storage', async () => {
    localStorage.setItem('refresh_token', 'rt-old');
    route({ '/auth/refresh': () => ({ status: 401 }) });
    await useAuthStore.getState().loadFromStorage();
    const s = useAuthStore.getState();
    expect(s.user).toBeNull();
    expect(s.sessionReady).toBe(true);
    expect(s.sessionUnreachable).toBe(false);
    expect(localStorage.getItem('refresh_token')).toBeNull();
  });

  it('a network failure keeps the token and flags the server as unreachable', async () => {
    localStorage.setItem('refresh_token', 'rt-old');
    route({ '/auth/refresh': () => Promise.reject(new TypeError('Failed to fetch')) });
    await useAuthStore.getState().loadFromStorage();
    const s = useAuthStore.getState();
    expect(s.user).toBeNull();
    expect(s.sessionReady).toBe(true);
    expect(s.sessionUnreachable).toBe(true);
    expect(localStorage.getItem('refresh_token')).toBe('rt-old');
  });

  it('a 5xx on refresh is transient, not a refusal', async () => {
    localStorage.setItem('refresh_token', 'rt-old');
    route({ '/auth/refresh': () => ({ status: 503 }) });
    await useAuthStore.getState().loadFromStorage();
    expect(useAuthStore.getState().sessionUnreachable).toBe(true);
    expect(localStorage.getItem('refresh_token')).toBe('rt-old');
  });

  it('a failed /auth/me: 500 keeps the session for retry, 401 signs out', async () => {
    localStorage.setItem('refresh_token', 'rt-old');
    route({ '/auth/refresh': okRefresh, '/auth/me': () => ({ status: 500 }) });
    await useAuthStore.getState().loadFromStorage();
    expect(useAuthStore.getState().sessionUnreachable).toBe(true);
    expect(useAuthStore.getState().user).toBeNull();
    expect(localStorage.getItem('refresh_token')).toBe('rt-new');

    route({ '/auth/refresh': okRefresh, '/auth/me': () => ({ status: 401 }) });
    await useAuthStore.getState().loadFromStorage();
    expect(useAuthStore.getState().sessionUnreachable).toBe(false);
    expect(localStorage.getItem('refresh_token')).toBeNull();
  });
});

describe('getFreshAccessToken and timeouts', () => {
  it('returns the token when more than 30 s remain, or when its expiry is unknown', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const tok = makeFakeJwt(600);
    useAuthStore.setState({ accessToken: tok });
    expect(await useAuthStore.getState().getFreshAccessToken()).toBe(tok);
    useAuthStore.setState({ accessToken: 'opaque' });
    expect(await useAuthStore.getState().getFreshAccessToken()).toBe('opaque');
    expect(f).not.toHaveBeenCalled();
  });

  it('refreshes when 30 s or less remain, and returns null if that fails', async () => {
    localStorage.setItem('refresh_token', 'rt-old');
    useAuthStore.setState({ accessToken: makeFakeJwt(20) });
    const fresh = makeFakeJwt(900);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: { access_token: fresh, refresh_token: 'rt-new' } }) }));
    expect(await useAuthStore.getState().getFreshAccessToken()).toBe(fresh);

    useAuthStore.setState({ accessToken: makeFakeJwt(5) });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    expect(await useAuthStore.getState().getFreshAccessToken()).toBeNull();
    expect(localStorage.getItem('refresh_token')).toBe('rt-new');
  });

  it('a refresh that never answers is aborted after 8 s and counts as unreachable', async () => {
    vi.useFakeTimers();
    try {
      localStorage.setItem('refresh_token', 'rt-old');
      vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_res, rej) => {
        init.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
      })));
      const p = useAuthStore.getState().loadFromStorage();
      await vi.advanceTimersByTimeAsync(8_001);
      await p;
      const s = useAuthStore.getState();
      expect(s.sessionReady).toBe(true);
      expect(s.sessionUnreachable).toBe(true);
      expect(localStorage.getItem('refresh_token')).toBe('rt-old');
    } finally {
      vi.useRealTimers();
    }
  });
});

// ── races between refresh, logout and login (S2) ─────────────────────────────

describe('session races', () => {
  type Res = { ok: boolean; status: number; json: () => Promise<unknown> };
  const reply = (status: number, body: unknown = {}): Res => ({ ok: status < 300, status, json: async () => body });
  /** fetch mock whose answers are released by hand, per path. */
  function controlled() {
    const pending: Record<string, ((r: Res) => void)[]> = {};
    const calls: { path: string; body: string }[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname;
      calls.push({ path, body: String(init?.body ?? '') });
      return new Promise<Res>((resolve) => { (pending[path] ??= []).push(resolve); });
    }));
    return { calls, release: (path: string, r: Res, i = 0) => pending[path]?.[i]?.(r) };
  }
  const pair = (rt: string) => ({ data: { access_token: makeFakeJwt(), refresh_token: rt } });
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('logout during a pending refresh that then succeeds leaves everything signed out', async () => {
    localStorage.setItem('refresh_token', 'rt-a');
    useAuthStore.setState({ user: FAKE_USER, accessToken: makeFakeJwt() });
    const c = controlled();
    const p = useAuthStore.getState().refreshAccessToken();
    await flush();
    const out = useAuthStore.getState().logout();
    c.release('/auth/refresh', reply(200, pair('rt-a2')));
    await p;
    c.release('/auth/logout', reply(200));
    await out;
    const s = useAuthStore.getState();
    expect(s.user).toBeNull();
    expect(s.accessToken).toBeNull();
    expect(localStorage.getItem('refresh_token')).toBeNull();
  });

  it("another login while A's refresh is pending survives A's success and A's 401", async () => {
    for (const status of [200, 401]) {
      localStorage.setItem('refresh_token', 'rt-a');
      const c = controlled();
      const p = useAuthStore.getState().refreshAccessToken();
      await flush();
      // B logs in: its tokens replace A's.
      useAuthStore.getState()._setTokens(makeFakeJwt(), 'rt-b');
      useAuthStore.setState({ user: { ...FAKE_USER, id: 'b' } });
      c.release('/auth/refresh', status === 200 ? reply(200, pair('rt-a2')) : reply(401));
      await p;
      expect(localStorage.getItem('refresh_token')).toBe('rt-b');
      expect(useAuthStore.getState().accessToken).not.toBeNull();
      expect(useAuthStore.getState().user?.id).toBe('b');
    }
  });

  it("B's own refresh does not join A's pending flight", async () => {
    localStorage.setItem('refresh_token', 'rt-a');
    const c = controlled();
    const pa = useAuthStore.getState().refreshAccessToken();
    await flush();
    useAuthStore.getState()._setTokens(makeFakeJwt(), 'rt-b');
    const pb = useAuthStore.getState().refreshAccessToken();
    await flush();
    expect(c.calls.map((x) => JSON.parse(x.body).refresh_token)).toEqual(['rt-a', 'rt-b']);
    c.release('/auth/refresh', reply(200, pair('rt-b2')), 1);
    expect(await pb).toBeTruthy();
    c.release('/auth/refresh', reply(401), 0);
    await pa;
    expect(localStorage.getItem('refresh_token')).toBe('rt-b2');
  });

  it('accepts a response whose successor token is already stored (replay returns the same successor)', async () => {
    localStorage.setItem('refresh_token', 'rt-a');
    const c = controlled();
    const p = useAuthStore.getState().refreshAccessToken();
    await flush();
    localStorage.setItem('refresh_token', 'rt-a2'); // a sibling tab already stored the successor
    c.release('/auth/refresh', reply(200, pair('rt-a2')));
    expect(await p).toBeTruthy();
    expect(localStorage.getItem('refresh_token')).toBe('rt-a2');
    expect(useAuthStore.getState().accessToken).not.toBeNull();
  });

  it('logout during a pending /auth/me keeps the user null', async () => {
    localStorage.setItem('refresh_token', 'rt-a');
    const c = controlled();
    const p = useAuthStore.getState().loadFromStorage();
    await flush();
    c.release('/auth/refresh', reply(200, pair('rt-a2')));
    await flush();
    const out = useAuthStore.getState().logout();
    c.release('/auth/me', reply(200, { data: FAKE_USER }));
    c.release('/auth/logout', reply(200));
    await Promise.all([p, out]);
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().sessionReady).toBe(true);
    expect(localStorage.getItem('refresh_token')).toBeNull();
  });

  it('logout clears local state before the logout POST resolves', async () => {
    localStorage.setItem('refresh_token', 'rt-a');
    useAuthStore.setState({ user: FAKE_USER, accessToken: makeFakeJwt() });
    const c = controlled();
    const out = useAuthStore.getState().logout();
    await flush();
    expect(c.calls.map((x) => x.path)).toEqual(['/auth/logout']);
    expect(JSON.parse(c.calls[0].body).refresh_token).toBe('rt-a');
    expect(useAuthStore.getState().user).toBeNull();
    expect(localStorage.getItem('refresh_token')).toBeNull();
    c.release('/auth/logout', reply(200));
    await out;
  });
});

describe('retry after an unreachable /auth/me (T1, T2)', () => {
  it('keeps the unreachable state when the retry cannot refresh (no login despite a valid token)', async () => {
    localStorage.setItem('refresh_token', 'rt-a');
    const ok = (rt: string) => ({ ok: true, status: 200, json: async () => ({ data: { access_token: makeFakeJwt(), refresh_token: rt } }) });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/auth/refresh')) return ok('rt-b');
      return { ok: false, status: 500, json: async () => ({}) };
    }));
    await useAuthStore.getState().loadFromStorage();
    expect(useAuthStore.getState().sessionUnreachable).toBe(true);
    expect(useAuthStore.getState().accessToken).not.toBeNull();

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await useAuthStore.getState().loadFromStorage();
    const s = useAuthStore.getState();
    expect(s.user).toBeNull();
    expect(s.sessionUnreachable).toBe(true);
    expect(localStorage.getItem('refresh_token')).toBe('rt-b');
  });

  it('logout while the refresh body is still arriving leaves everything signed out', async () => {
    localStorage.setItem('refresh_token', 'rt-a');
    useAuthStore.setState({ user: FAKE_USER, accessToken: makeFakeJwt() });
    let releaseBody: (v: unknown) => void = () => {};
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/auth/refresh')) {
        return { ok: true, status: 200, json: () => new Promise((r) => { releaseBody = r; }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    }));
    const p = useAuthStore.getState().refreshAccessToken();
    await new Promise((r) => setTimeout(r, 0));
    await useAuthStore.getState().logout();
    releaseBody({ data: { access_token: makeFakeJwt(), refresh_token: 'rt-a2' } });
    expect(await p).toBeNull();
    const s = useAuthStore.getState();
    expect(s.user).toBeNull();
    expect(s.accessToken).toBeNull();
    expect(localStorage.getItem('refresh_token')).toBeNull();
  });
});
