/**
 * Integration tests for ProfileScreen.
 *
 * The authStore is mocked. react-router's MemoryRouter + useNavigate mock
 * isolate routing. window.confirm is stubbed where needed.
 */
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProfileScreen } from '../components/screens/ProfileScreen';
import { selectorMock } from './mockStore';
import type { AuthUser } from '../store/authStore';

// ── mock state ────────────────────────────────────────────────────────────────

const mockUser: AuthUser = {
  id: 'user-123',
  username: 'TestPlayer',
  email: 'test@example.com',
  avatar_url: null,
  tier: 'free',
  online_status: 'online',
  xp: 1200,
  level: 3,
  coins: 500,
  games_played: 42,
  win_lose_ratio: 1.75,
  best_streak: 5,
  linked_providers: [],
};

const mockStore = {
  user: mockUser as AuthUser | null,
  logout: vi.fn(),
  deleteAccount: vi.fn(),
  updateProfile: vi.fn(),
  linkProvider: vi.fn(),
  unlinkProvider: vi.fn(),
};

const mockUpdate = vi.fn();
vi.mock('../lib/api', () => ({ api: { users: { update: (...a: unknown[]) => mockUpdate(...a) } } }));

vi.mock('../store/authStore', () => ({
  useAuthStore: Object.assign(
    (sel?: (s: typeof mockStore) => unknown) => selectorMock(mockStore)(sel),
    {
      getState: () => ({ getFreshAccessToken: async () => 'tok', user: mockStore.user }),
      setState: (patch: { user: AuthUser }) => { mockStore.user = patch.user; },
    },
  ),
}));

const mockNavigate = vi.fn();
vi.mock('react-router', async (importActual) => {
  const actual = await importActual<typeof import('react-router')>();
  return { ...actual, useNavigate: () => mockNavigate };
});

// ── helpers ───────────────────────────────────────────────────────────────────

function renderProfile(props = {}) {
  return render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <ProfileScreen {...props} />
    </MemoryRouter></QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockStore.user = { ...mockUser };
  mockStore.logout.mockResolvedValue(undefined);
  mockStore.deleteAccount.mockResolvedValue(undefined);
  mockStore.updateProfile.mockResolvedValue(undefined);
  mockStore.linkProvider.mockResolvedValue(undefined);
  mockStore.unlinkProvider.mockResolvedValue(undefined);
});

// ── 1. Displays username from store ──────────────────────────────────────────

it('displays username from store user', () => {
  renderProfile();
  expect(screen.getByText('TestPlayer')).toBeDefined();
});

it('shows a drawn avatar (never a letter, never a Google photo), the default from the account id', () => {
  mockStore.user = { ...mockUser, avatar_url: 'https://example.com/google.jpg' };
  renderProfile();
  const img = screen.getByTestId('profile-avatar').querySelector('img');
  expect(img?.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
  expect(screen.getByTestId('profile-avatar').textContent).toBe('');
});

it('tapping the avatar opens the sheet; Save sends only {face,color} and shows "Avatar saved"', async () => {
  mockUpdate.mockResolvedValue({});
  mockStore.user = { ...mockUser, avatar: { face: 1, color: 1 } };
  renderProfile();
  fireEvent.click(screen.getByTestId('profile-avatar-edit'));
  fireEvent.click(screen.getByTestId('avatar-face-5'));
  fireEvent.click(screen.getByTestId('avatar-color-3'));
  fireEvent.click(screen.getByTestId('avatar-save'));
  await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
  expect(mockUpdate).toHaveBeenCalledWith('user-123', { avatar_config: { face: 5, color: 3 } }, 'tok');
  await waitFor(() => expect(screen.queryByTestId('avatar-sheet')).toBeNull());
  expect(screen.getByTestId('avatar-saved').textContent).toBe('Avatar saved');
});

it('a failed Save keeps the sheet open with the error', async () => {
  mockUpdate.mockRejectedValue(new Error('boom'));
  renderProfile();
  fireEvent.click(screen.getByTestId('profile-avatar-edit'));
  fireEvent.click(screen.getByTestId('avatar-face-7'));
  fireEvent.click(screen.getByTestId('avatar-save'));
  await waitFor(() => expect(screen.getByTestId('avatar-error').textContent).toContain('Could not save'));
  expect(screen.getByTestId('avatar-sheet')).toBeDefined();
});

// ── 2. Displays stats from store ─────────────────────────────────────────────

it('displays games played and best streak from store', () => {
  renderProfile();
  expect(screen.getByText('42')).toBeDefined();   // games_played
  expect(screen.getByText('5')).toBeDefined();    // best_streak
});

// ── 3. Sign Out calls logout and navigates ──────────────────────────────────

it('Sign Out button calls logout() then navigates to /auth', async () => {
  renderProfile();
  // Sign out is on the page itself, near the top, not hidden in Manage Account.
  await act(async () => { fireEvent.click(screen.getByTestId('profile-signout')); });
  await waitFor(() => {
    expect(mockStore.logout).toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith('/auth');
  });
});


// ── Provider linking is disabled until the real OAuth link flow exists (AD16) ──

it('unlinked providers show a disabled "Coming soon" button and never call linkProvider', () => {
  renderProfile();
  fireEvent.click(screen.getByRole('button', { name: /manage account/i }));
  for (const p of ['apple', 'google']) {
    const btn = screen.getByRole('button', { name: `Link ${p} (coming soon)` }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
  }
  expect(mockStore.linkProvider).not.toHaveBeenCalled();
});

it('a linked provider can still be unlinked', async () => {
  mockStore.user = { ...mockUser, linked_providers: ['google'] };
  renderProfile();
  fireEvent.click(screen.getByRole('button', { name: /manage account/i }));
  fireEvent.click(screen.getByRole('button', { name: /linked/i }));
  await waitFor(() => {
    expect(mockStore.unlinkProvider).toHaveBeenCalledWith('google');
  });
});

it('shows the real level in the rank mark and draws no dead controls (#17)', () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ProfileScreen /></MemoryRouter></QueryClientProvider>);
  expect(screen.getByTestId('profile-level-mark').textContent).toBe('3');
  expect(screen.queryByText('II')).toBeNull();
  expect(screen.queryByText(/Not Subscribed/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Online' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Offline' })).toBeNull();
});

it('Manage Account has no dead buttons (#17)', async () => {
  renderProfile();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /manage account/i })); });
  for (const t of [/set password/i, /change username/i, /subscribe/i, /booster/i]) {
    expect(screen.queryByText(t)).toBeNull();
  }
});

// ── Delete Account: two steps inside the app, error shown, sign-out after ──

async function openDeleteConfirm() {
  renderProfile();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /manage account/i })); });
  await act(async () => { fireEvent.click(screen.getByTestId('delete-account')); });
}

it('Delete Account needs a second confirm: the first tap deletes nothing, Keep cancels', async () => {
  await openDeleteConfirm();
  expect(mockStore.deleteAccount).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(screen.getByTestId('delete-cancel')); });
  expect(screen.queryByTestId('delete-confirm')).toBeNull();
  expect(mockStore.deleteAccount).not.toHaveBeenCalled();
});

it('confirming deletes the account and goes to /auth', async () => {
  await openDeleteConfirm();
  await act(async () => { fireEvent.click(screen.getByTestId('delete-confirm-yes')); });
  await waitFor(() => {
    expect(mockStore.deleteAccount).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('/auth');
  });
});

it('a failed delete shows an error, stays signed in and can be retried', async () => {
  mockStore.deleteAccount.mockRejectedValueOnce(new Error('offline'));
  await openDeleteConfirm();
  await act(async () => { fireEvent.click(screen.getByTestId('delete-confirm-yes')); });
  await waitFor(() => expect(screen.getByTestId('delete-error')).toBeDefined());
  expect(mockNavigate).not.toHaveBeenCalledWith('/auth');
  await act(async () => { fireEvent.click(screen.getByTestId('delete-confirm-yes')); });
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/auth'));
});

it('an expired session on delete goes to /auth without "delete failed"', async () => {
  mockStore.deleteAccount.mockImplementationOnce(async () => { mockStore.user = null; throw new Error('expired'); });
  await openDeleteConfirm();
  await act(async () => { fireEvent.click(screen.getByTestId('delete-confirm-yes')); });
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/auth'));
  expect(screen.queryByTestId('delete-error')).toBeNull();
});
