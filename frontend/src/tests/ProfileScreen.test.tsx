/**
 * Integration tests for ProfileScreen.
 *
 * The authStore is mocked. react-router's MemoryRouter + useNavigate mock
 * isolate routing. window.confirm is stubbed where needed.
 */
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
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

vi.mock('../store/authStore', () => ({
  useAuthStore: (sel?: (s: typeof mockStore) => unknown) => selectorMock(mockStore)(sel),
}));

const mockNavigate = vi.fn();
vi.mock('react-router', async (importActual) => {
  const actual = await importActual<typeof import('react-router')>();
  return { ...actual, useNavigate: () => mockNavigate };
});

// ── helpers ───────────────────────────────────────────────────────────────────

function renderProfile(props = {}) {
  return render(
    <MemoryRouter>
      <ProfileScreen {...props} />
    </MemoryRouter>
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

it('shows the same letter avatar as Home, not a stock photo, when there is no picture', () => {
  renderProfile();
  const av = screen.getByTestId('profile-avatar');
  expect(av.textContent).toBe('T');
  expect(av.querySelector('img')).toBeNull();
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

// ── 4. Delete Account control is present in Manage Account ──────────────────

it('Manage Account shows a Delete Account button', async () => {
  renderProfile();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /manage account/i })); });
  expect(screen.getByRole('button', { name: /delete account/i })).toBeDefined();
});

// ── 5. Delete Account does nothing when confirm is cancelled ──────────────────

it('Delete Account does not call deleteAccount when confirm is cancelled', async () => {
  vi.stubGlobal('confirm', vi.fn().mockReturnValue(false));
  renderProfile();

  await act(async () => {
    fireEvent.click(screen.getByText(/manage account/i));
  });

  const deleteBtn = screen.getByText(/delete account/i);
  await act(async () => { fireEvent.click(deleteBtn); });

  expect(mockStore.deleteAccount).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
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
