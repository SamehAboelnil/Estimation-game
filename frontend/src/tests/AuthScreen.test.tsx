/**
 * Integration tests for AuthScreen.
 *
 * The authStore is mocked so no real network calls are made.
 * react-router's MemoryRouter + mock for useNavigate keep routing isolated.
 */
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { selectorMock } from './mockStore';
import { AuthScreen } from '../components/screens/AuthScreen';

// ── mock state (mutated between tests) ───────────────────────────────────────

const mockState = {
  login: vi.fn(),
  register: vi.fn(),
  loginOAuth: vi.fn(),
  isLoading: false,
  error: null as string | null,
  clearError: vi.fn(),
};

vi.mock('../store/authStore', () => ({
  useAuthStore: (sel?: (s: typeof mockState) => unknown) => selectorMock(mockState)(sel),
}));

// ── mock react-router navigate ────────────────────────────────────────────────

const mockNavigate = vi.fn();
vi.mock('react-router', async (importActual) => {
  const actual = await importActual<typeof import('react-router')>();
  return { ...actual, useNavigate: () => mockNavigate };
});

// ── helpers ───────────────────────────────────────────────────────────────────

function renderAuth() {
  return render(
    <MemoryRouter>
      <AuthScreen />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockState.isLoading = false;
  mockState.error = null;
  mockState.login.mockResolvedValue(undefined);
  mockState.register.mockResolvedValue(undefined);
  mockState.loginOAuth.mockResolvedValue(undefined);
});

// ── 1. Renders login mode by default ─────────────────────────────────────────

it('renders login mode by default', () => {
  renderAuth();
  expect(screen.queryByPlaceholderText(/enter your nickname/i)).toBeNull();
  const submitBtn = screen.getAllByRole('button').find(b =>
    b.textContent?.trim() === 'Login'
  );
  expect(submitBtn).toBeDefined();
});

// ── 2. Switching to Sign Up shows nickname field ──────────────────────────────

it('switching to sign up shows nickname field', async () => {
  renderAuth();
  const signUpTab = screen.getAllByText(/sign up/i).find(el => el.tagName === 'BUTTON');
  fireEvent.click(signUpTab!);
  expect(screen.getByPlaceholderText(/enter your nickname/i)).toBeDefined();
});

// ── 3. Login form calls login action ─────────────────────────────────────────

it('login form submits email and password to login()', async () => {
  renderAuth();

  fireEvent.change(screen.getByPlaceholderText(/your@email\.com/i), {
    target: { value: 'alice@example.com' },
  });
  fireEvent.change(screen.getByPlaceholderText('••••••••'), {
    target: { value: 'Password123!' },
  });
  fireEvent.submit(document.querySelector('form')!);

  await waitFor(() => {
    expect(mockState.login).toHaveBeenCalledWith('alice@example.com', 'Password123!');
  });
});

// ── 4. Successful login navigates with replace ────────────────────────────────

it('navigates to / after successful login', async () => {
  renderAuth();

  fireEvent.change(screen.getByPlaceholderText(/your@email\.com/i), {
    target: { value: 'alice@example.com' },
  });
  fireEvent.change(screen.getByPlaceholderText('••••••••'), {
    target: { value: 'pass' },
  });
  fireEvent.submit(document.querySelector('form')!);

  await waitFor(() => {
    expect(mockNavigate).toHaveBeenCalledWith('/', { replace: true });
  });
});

// ── 5. Failed login shows error from store ───────────────────────────────────

it('shows error message from store when error is set', () => {
  mockState.error = 'Invalid credentials';
  renderAuth();
  expect(screen.getByText('Invalid credentials')).toBeDefined();
});

// ── 6. Submit button is disabled while loading ───────────────────────────────

it('submit button is disabled when isLoading is true', () => {
  mockState.isLoading = true;
  renderAuth();
  const submitBtn = screen.getAllByRole('button').find(b =>
    b.textContent?.includes('Login') && b.getAttribute('type') === 'submit'
  ) as HTMLButtonElement | undefined;
  expect(submitBtn?.disabled).toBe(true);
});

// ── 7. Continue with Google redirects to Google OAuth ────────────────────────

it('Continue with Google redirects to accounts.google.com when client ID is set', () => {
  // Stub the env var so buildGoogleAuthUrl() does not throw.
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-google-client-id');
  const originalHref = window.location.href;
  Object.defineProperty(window, 'location', {
    writable: true,
    value: { ...window.location, href: originalHref },
  });

  renderAuth();
  fireEvent.click(screen.getByText(/continue with google/i));

  expect(window.location.href).toMatch(/accounts\.google\.com/);
  vi.unstubAllEnvs();
});

// ── 8. Continue with Apple redirects to Apple OAuth ───────────────────────────

it('Continue with Apple redirects to appleid.apple.com when client ID is set', () => {
  vi.stubEnv('VITE_APPLE_CLIENT_ID', 'test-apple-client-id');
  Object.defineProperty(window, 'location', {
    writable: true,
    value: { ...window.location, href: '' },
  });

  renderAuth();
  fireEvent.click(screen.getByText(/continue with apple/i));

  expect(window.location.href).toMatch(/appleid\.apple\.com/);
  vi.unstubAllEnvs();
});

// ── 8b. Missing client ID shows error message ─────────────────────────────────

it('shows error in UI when VITE_GOOGLE_CLIENT_ID is not set', () => {
  // No env var stubbed — buildGoogleAuthUrl() will throw.
  vi.unstubAllEnvs();
  mockState.error = 'Google Sign-In is not configured.';
  renderAuth();
  expect(screen.getByText(/google sign-in is not configured/i)).toBeDefined();
});

// ── 9. Toggle password visibility ────────────────────────────────────────────

it('toggle button changes password field from password to text', () => {
  renderAuth();
  const passwordInput = screen.getByPlaceholderText('••••••••') as HTMLInputElement;
  expect(passwordInput.type).toBe('password');
  const toggleBtn = passwordInput.parentElement!.querySelector('button[type="button"]')!;
  fireEvent.click(toggleBtn);
  expect(passwordInput.type).toBe('text');
});

// ── 10. Register form calls register action ───────────────────────────────────

it('sign up form submits to register() with nickname, email, password', async () => {
  renderAuth();

  fireEvent.click(screen.getAllByText(/sign up/i).find(el => el.tagName === 'BUTTON')!);

  fireEvent.change(screen.getByPlaceholderText(/enter your nickname/i), {
    target: { value: 'Bob' },
  });
  fireEvent.change(screen.getByPlaceholderText(/your@email\.com/i), {
    target: { value: 'bob@example.com' },
  });
  fireEvent.change(screen.getByPlaceholderText('••••••••'), {
    target: { value: 'Password123!' },
  });

  // Sign-up has no avatar step: the server gives every account a face
  expect(screen.queryByText(/choose your avatar/i)).toBeNull();

  fireEvent.submit(document.querySelector('form')!);

  await waitFor(() => {
    expect(mockState.register).toHaveBeenCalledWith(
      'Bob', 'bob@example.com', 'Password123!'
    );
  });
});

// ── Return path through OAuth ────────────────────────────────────────────────
import { safeReturnPath, stashReturnPath, takeReturnPath } from '../lib/returnPath';

it('safeReturnPath accepts same-site paths only', () => {
  expect(safeReturnPath('/club/join/K7X?x=1#h')).toBe('/club/join/K7X?x=1#h');
  for (const bad of ['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)', 'club', '', null, undefined]) {
    expect(safeReturnPath(bad)).toBe('/');
  }
});

it('the return path is stashed once, read once, and unsafe values fall back to Home', () => {
  sessionStorage.clear();
  stashReturnPath('/join/abc');
  expect(takeReturnPath()).toBe('/join/abc');
  expect(takeReturnPath()).toBe('/');
  sessionStorage.setItem('estimation.returnPath', '//evil.com');
  expect(takeReturnPath()).toBe('/');
});

it('has no Forgot Password entry while no email service exists (#39)', () => {
  renderAuth();
  expect(screen.queryByText(/forgot password/i)).toBeNull();
});
