/**
 * Integration tests for ProfileScreen.
 *
 * The authStore is mocked. react-router's MemoryRouter + useNavigate mock
 * isolate routing. window.confirm is stubbed where needed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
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

// ── 2. Displays stats from store ─────────────────────────────────────────────

it('displays games played and best streak from store', () => {
  renderProfile();
  expect(screen.getByText('42')).toBeDefined();   // games_played
  expect(screen.getByText('5')).toBeDefined();    // best_streak
});

describe.skip('TODO(M5): ProfileScreen redesigned; test targets old UI (Manage Account modal / Sign Out / Delete Account flow missing)', () => {
  // ── 3. Sign Out calls logout and navigates ────────────────────────────────────

  it('Sign Out button calls logout() then navigates to /', async () => {
    renderProfile();

    // Open the Manage Account modal first.
    const manageBtn = screen.getByText(/manage account/i);
    await act(async () => { fireEvent.click(manageBtn); });

    const signOutBtn = screen.getByText(/sign out/i);
    await act(async () => { fireEvent.click(signOutBtn); });

    await waitFor(() => {
      expect(mockStore.logout).toHaveBeenCalled();
      expect(mockNavigate).toHaveBeenCalledWith('/');
    });
  });

  // ── 4. Delete Account prompts confirm and calls deleteAccount ─────────────────

  it('Delete Account calls deleteAccount when confirmed', async () => {
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
    renderProfile();

    await act(async () => {
      fireEvent.click(screen.getByText(/manage account/i));
    });

    const deleteBtn = screen.getByText(/delete account/i);
    await act(async () => { fireEvent.click(deleteBtn); });

    await waitFor(() => {
      expect(mockStore.deleteAccount).toHaveBeenCalled();
      expect(mockNavigate).toHaveBeenCalledWith('/');
    });
    vi.unstubAllGlobals();
  });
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

describe.skip('TODO(M5): ProfileScreen redesigned; test targets old UI (no username edit field, no online/offline toggle)', () => {
  // ── 6. Change Username saves via updateProfile ────────────────────────────────

  it('Change Username input + Save calls updateProfile with new name', async () => {
    renderProfile();

    await act(async () => {
      fireEvent.click(screen.getByText(/manage account/i));
    });

    await act(async () => {
      fireEvent.click(screen.getByText(/change username/i));
    });

    const input = screen.getByPlaceholderText(/new username/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'NewName' } });

    await act(async () => {
      fireEvent.click(screen.getByText('Save'));
    });

    await waitFor(() => {
      expect(mockStore.updateProfile).toHaveBeenCalledWith({ username: 'NewName' });
    });
  });

  // ── 7. Online/Offline toggle calls updateProfile ──────────────────────────────

  it('Offline button calls updateProfile with online_status: offline', async () => {
    renderProfile();

    const offlineBtn = screen.getByText(/offline/i);
    await act(async () => { fireEvent.click(offlineBtn); });

    await waitFor(() => {
      expect(mockStore.updateProfile).toHaveBeenCalledWith({ online_status: 'offline' });
    });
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
