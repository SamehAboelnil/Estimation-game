# CLAUDE.md — Estimation card game (codename Thirteen)

## READ FIRST — decision log and team workflow

- **`docs/decisions.md` overrides this file** wherever they conflict (rules, scoring,
  confirm/raise, Dash, Risk, seats, timeouts, brand). The rules sections below are
  historical and partly superseded. `docs/engineering-plan.md` is the build plan.
- The work is done by three agents in `.claude/agents/`:
  - `product-manager` (Sonnet) owns rules and product scope; logs `D*` decisions.
  - `principal-engineer` (Opus) owns architecture, the plan, milestone briefs
    (`docs/milestones/Mx.md`) and code review; logs `AD*` decisions.
  - `engineer` (Sonnet) implements one task at a time with tests and reports questions.
- The main session facilitates: PE brief → engineer builds → questions routed to the
  owner → PE review → facilitator verifies checks and commits. The user is consulted
  only for user-owned decisions (brand, money, store policy) or PM/PE deadlocks.

## Project overview

A cross-platform online multiplayer card game based on the Middle Eastern card game
**Estimation** (also known as Takhmin). Target platforms: iOS, Android, macOS, Windows,
Linux, and Web — all from a single codebase using Tauri v2 + React/TypeScript frontend
and a Rust backend.

Monetisation: in-app purchases (coins, skins, avatars), subscription tiers (Silver/Gold),
ad integration (AdMob), and a paid ad-removal option.

---

## Tech stack — never deviate from these without asking

| Layer | Technology | Reason |
|---|---|---|
| UI | React 18 + TypeScript + Vite | Single codebase, Tauri-compatible |
| Styling | Tailwind CSS v3 | Utility-first, fast iteration |
| Desktop/Mobile shell | Tauri v2 | Rust-native, iOS + Android + Desktop |
| Game logic | Rust (lib crate) | Performance, correctness, shared with server |
| API server | Rust + Axum | Async, type-safe, same language as game logic |
| Realtime | WebSockets via tokio-tungstenite | Low-latency multiplayer |
| Database | PostgreSQL 15 | Primary data store |
| Cache / game state | Redis 7 | Live game rooms, sessions |
| ORM | sqlx (compile-time checked queries) | No runtime surprises |
| Auth | JWT (jsonwebtoken crate) + refresh tokens | Stateless, mobile-friendly |
| IAP | RevenueCat SDK | Cross-platform subscriptions |
| Ads | Google AdMob | Industry standard |
| Push | Firebase Cloud Messaging | iOS + Android |
| Deployment | fly.io (server) + Cloudflare (CDN/DNS) | Simple, cheap to start |

---

## Repository structure — always maintain this layout

```
estimation-game/
├── CLAUDE.md                  ← this file, always read first
├── Cargo.toml                 ← workspace root
├── Cargo.lock
├── .env.example               ← env vars template, never commit .env
│
├── game-core/                 ← pure Rust game logic (no I/O, no networking)
│   ├── src/
│   │   ├── lib.rs
│   │   ├── card.rs            ← Card, Suit, Rank types
│   │   ├── deck.rs            ← Deck, shuffle, deal
│   │   ├── hand.rs            ← player Hand type
│   │   ├── bid.rs             ← BidState, bid validation, "with" mechanic
│   │   ├── trick.rs           ← Trick, trick resolution, trump logic
│   │   ├── round.rs           ← RoundState, round lifecycle
│   │   ├── game.rs            ← GameState, full game lifecycle
│   │   ├── scoring.rs         ← score calculation per player/team
│   │   ├── ai.rs              ← AI bot logic (single Expert level)
│   │   └── error.rs           ← GameError enum
│   └── tests/
│       ├── bid_tests.rs
│       ├── trick_tests.rs
│       └── scoring_tests.rs
│
├── server/                    ← Axum HTTP + WebSocket server
│   ├── src/
│   │   ├── main.rs
│   │   ├── config.rs          ← Config struct from env
│   │   ├── db/
│   │   │   ├── mod.rs
│   │   │   ├── users.rs
│   │   │   ├── games.rs
│   │   │   └── leaderboard.rs
│   │   ├── auth/
│   │   │   ├── mod.rs
│   │   │   ├── jwt.rs
│   │   │   └── handlers.rs    ← /auth/register, /auth/login, /auth/refresh
│   │   ├── ws/
│   │   │   ├── mod.rs
│   │   │   ├── room.rs        ← Room struct, player management
│   │   │   ├── handler.rs     ← WebSocket upgrade handler
│   │   │   └── messages.rs    ← WsMessage enum (shared with frontend via JSON)
│   │   ├── api/
│   │   │   ├── mod.rs
│   │   │   ├── users.rs       ← GET /users/:id, PATCH /users/:id
│   │   │   ├── leaderboard.rs ← GET /leaderboard
│   │   │   └── store.rs       ← GET /store/items, POST /store/purchase
│   │   └── error.rs           ← AppError, IntoResponse impl
│   └── migrations/            ← sqlx migration files, numbered sequentially
│
├── frontend/                  ← React + TypeScript + Vite app
│   ├── src/
│   │   ├── main.tsx
│   │   ├── App.tsx
│   │   ├── types/
│   │   │   ├── game.ts        ← mirrors Rust GameState, Card, BidState as TS types
│   │   │   ├── user.ts
│   │   │   └── ws.ts          ← mirrors WsMessage enum as TS discriminated union
│   │   ├── store/             ← Zustand state management
│   │   │   ├── gameStore.ts
│   │   │   ├── userStore.ts
│   │   │   └── wsStore.ts
│   │   ├── hooks/
│   │   │   ├── useWebSocket.ts
│   │   │   ├── useGame.ts
│   │   │   └── useAuth.ts
│   │   ├── components/
│   │   │   ├── game/
│   │   │   │   ├── CardTable.tsx
│   │   │   │   ├── PlayerHand.tsx
│   │   │   │   ├── BiddingPanel.tsx
│   │   │   │   ├── ScoreBoard.tsx
│   │   │   │   └── TrickArea.tsx
│   │   │   ├── lobby/
│   │   │   │   ├── RoomList.tsx
│   │   │   │   ├── CreateRoom.tsx
│   │   │   │   └── WaitingRoom.tsx
│   │   │   ├── profile/
│   │   │   │   ├── AvatarEditor.tsx
│   │   │   │   └── StatsPanel.tsx
│   │   │   └── ui/            ← reusable primitives (Button, Modal, etc.)
│   │   ├── pages/
│   │   │   ├── Home.tsx
│   │   │   ├── Game.tsx
│   │   │   ├── Lobby.tsx
│   │   │   ├── Profile.tsx
│   │   │   └── Store.tsx
│   │   └── lib/
│   │       ├── api.ts         ← typed fetch wrappers for REST endpoints
│   │       └── ws.ts          ← WebSocket client class
│   └── index.html
│
└── tauri-app/                 ← Tauri shell (thin wrapper)
    ├── src-tauri/
    │   ├── tauri.conf.json
    │   └── src/main.rs        ← minimal, just boots the webview
    └── package.json
```

---

## Shared data contracts — NEVER change these without updating both sides

These types must stay in sync between Rust (`server/src/ws/messages.rs`) and
TypeScript (`frontend/src/types/`). When you change one, always change the other
in the same session.

### Wire types

Wire types are generated from Rust with ts-rs (AD4, M3); hand-written mirrors are legacy.

### Core game types

```rust
// Rust — game-core/src/card.rs
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Suit { Spades, Hearts, Diamonds, Clubs }

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Rank { Two, Three, Four, Five, Six, Seven, Eight, Nine, Ten, Jack, Queen, King, Ace }

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Card { pub suit: Suit, pub rank: Rank }
```

```typescript
// TypeScript mirror — frontend/src/types/game.ts
export type Suit = 'Spades' | 'Hearts' | 'Diamonds' | 'Clubs'
export type Rank = 'Two'|'Three'|'Four'|'Five'|'Six'|'Seven'|'Eight'
                 | 'Nine'|'Ten'|'Jack'|'Queen'|'King'|'Ace'
export interface Card { suit: Suit; rank: Rank }
```

---

## Game rules

Game rules: see `docs/decisions.md` (canonical). Do not restate rules here.

---

### Card display rules

**Sorting:** Every player's hand is sorted immediately after dealing and kept
sorted at all times. Sort order: ♠ (black) → ♥ (red) → ♣ (black) → ♦ (red),
producing an alternating black/red/black/red colour pattern. Within each suit,
cards are ordered high → low (Ace first, Two last).

**Fan layout:** The local player's hand is displayed as a realistic hand-held
fan matching physical card play:
- Cards fan from bottom-left (≈ −30°) to top-right (≈ +15°)
- `transform-origin: 50% 150%` — pivot point below the card base
- Heavy overlap: only ~24px (top-left corner) visible per card
- Rightmost card shows in full (large centre suit symbol visible)
- Hover lifts card with gold glow; illegal cards shown at 45% opacity

**Pot layout — 4 fixed slots, never stacked:**
Played cards go into fixed directional slots — top (opponent across), right, bottom (local player), left. Each slot is always visible. Cards are never overlapped or rotated in the pot. Empty slots show a dashed placeholder. A drop-in animation plays when a card lands in its slot.
When a player cannot follow the led suit they must announce "Avoid".
- Show a pulsing red "AVOID" badge permanently beside that player's area — do NOT auto-hide after a timeout. The badge stays visible for the entire current trick until the trick is resolved and the pot is swept. Clear all Avoid badges only when the trick ends.
- For the local player: clicking an illegal card triggers the badge instead of playing
- For AI players: show automatically when they play off-suit
- Play a distinct triangle-wave tone when the badge appears
- This is a display-only indicator — the server enforces the actual rule

**Waiting indicator:**
Show "WAITING... / For Other Players" only during the bidding phase — specifically when it is another player's turn to bid in the auction. Do NOT show it during card-play (tricks), dash declaration, or any other phase. Hide immediately when it becomes the local player's turn to bid.

**Post-bidding trump indicator (top-right corner):**
After the auction ends, display a persistent badge in the top-right corner of the table showing:
- The trump suit symbol (☀️ for Open, ♠ ♥ ♦ ♣ for the chosen suit)
- A balance number showing distance from 13 with sign:
  - Total bids > 13 → +N in red  (N = totalBids − 13)  — Over round
  - Total bids < 13 → −N in blue (N = 13 − totalBids) — Under round
- Persists for the entire playing phase; cleared when the next round starts
- Example: trump ♥, total bids 16 → shows red "♥ +3"; total bids 10 → shows blue "♥ −3"

**App screens:**
1. **Splash screen** — black background, app logo (card icon), the `BRAND_NAME` codename text, loading bar. Shows for ~2 seconds on app launch.
2. **Home screen** — blue gradient background. Shows leaderboard winners, player profile with XP bar, promotional banner, and two main action buttons: "Online New Game" and "Online Quick Join". Quick Join is the functional button that starts the game. Right sidebar has icon navigation.
3. **Game table** — shown after Quick Join is pressed.


**Card preview before dash:**
After cards are dealt, all players see their full hand for 10 seconds before
the Dash Declaration screen appears. A visible countdown widget (not an overlay)
shows on the table during this time, turning red at ≤3 seconds with tick sounds.

**Sound system (Web Audio API — no external files):**

| Sound | Trigger | Synthesis |
|-------|---------|-----------|
| `deal` | Per card during deal (staggered 60ms) | Descending oscillator sweep |
| `play` | Every card played to pot | White noise burst (fast decay) |
| `trick` | Trick resolved | Ascending chime triad |
| `tick` | Each second at ≤3s countdown | Square wave tick |
| `avoid` | Avoid badge appears | Triangle tone (440Hz, 0.3s) |
| `win` | Scoreboard, player positive | Four-note fanfare |
| `fail` | Scoreboard, player negative | Descending sawtooth |

**Bot behaviour:** engineering plan M2.

---

## Component library — provided components (do not rebuild)

The following components are provided in `frontend/src/components/` and
must be used as-is. Do not rebuild or restyle them.

| File | Purpose |
|---|---|
| `PlayingCard.tsx` | Card rendering — pips, SVG face cards (J/Q/K), faceDown back |
| `PlayerAvatar.tsx` | Player avatar with bid/tricks/score badges |
| `HomeScreen.tsx` | Home screen |
| `GameSetup.tsx` | Create game screen |
| `GameTable.tsx` | Game table — wire to store, do not change layout |
| `ui/` | Full shadcn/ui component library — use for all modals and dialogs |

### Face card rendering
`PlayingCard.tsx` renders J/Q/K as inline SVG illustrations (`JackSVG`,
`QueenSVG`, `KingSVG`). This replaces any earlier reference to base64
photo images for face cards. The SVG approach is the current standard.

### Hand sort order
After dealing, sort each player's hand: ♠ → ♥ → ♣ → ♦
(black/red/black/red), high→low within each suit (A K Q J 10 … 2).
Implement in `frontend/src/lib/cardSort.ts` and call after every deal.
`PlayingCard.tsx` exports `Suit` and `Rank` — import from there.

### PlayerAvatar — required additional prop
Add `hasAvoid?: boolean` prop to `PlayerAvatar.tsx`.
When true, show a pulsing red "AVOID" badge above the avatar.
This badge stays visible for the entire current trick (not auto-hidden).
Clear it only when the trick resolves.

### GameTable — required additions (do not change existing layout)
Wire these into `GameTable.tsx` without modifying existing JSX structure:
- **Trump indicator** — top-right corner: trump suit symbol + balance vs 13
  (+N red if over, −N blue if under). Shown after auction ends.
- **Score widget** — top-left corner: Round N/18, OVER/UNDER pill, table
  of all 4 players with Bid / Won / Score columns.
- **Overlay constraint** — bid modal, dash modal, and any overlay must
  cover only the top 65% of the table. The bottom 35% (player hand area)
  must always remain visible and interactive.
- **Waiting indicator** — show "WAITING... / For Other Players" centred
  on the table only during the bidding phase when it is another player's
  turn. Never show during play phase or estimation phase.

### Data fetching rules (clarified)
- **Zustand stores** handle all WebSocket state and one-shot mutations
  (room creation, quick join, placing a bid, playing a card).
  Store actions call typed wrappers in `src/lib/api.ts` — never raw fetch.
- **react-query (TanStack Query)** is used for data that benefits from
  caching, background refresh, or loading/error states in components:
  leaderboard, player profile, store items.
- Do not use react-query for WebSocket-driven state or room actions.

### Frontend is a rendering layer — never game logic
The frontend never calculates scores, validates bids, resolves tricks,
determines auction winners, or enforces any game rule. All of that
lives in `game-core` (Rust). The frontend:
  1. Sends player intentions to the server via WebSocket
  2. Renders the GameState it receives back
If you find yourself writing bid validation or scoring in TypeScript,
stop and move it to `game-core` instead.

## API endpoints — REST

```
POST   /auth/register          body: { username, email, password }
POST   /auth/login             body: { email, password }
POST   /auth/refresh           body: { refresh_token }
GET    /users/:id              auth required
PATCH  /users/:id              auth required, body: { username?, avatar_config? }
GET    /leaderboard?limit=50
GET    /rooms                  list open rooms
POST   /rooms                  create room, body: { name, max_players, private }
GET    /store/items
POST   /store/purchase         body: { item_id, receipt } — validates RevenueCat receipt
WS     /ws?token=<jwt>         WebSocket upgrade
```

All REST responses follow:
```json
{ "data": <payload>, "error": null }
{ "data": null, "error": { "code": "INVALID_BID", "message": "..." } }
```

---

## Database schema — core tables

```sql
-- users
CREATE TABLE users (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username    TEXT UNIQUE NOT NULL,
  email       TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  xp          INTEGER NOT NULL DEFAULT 0,
  level       INTEGER NOT NULL DEFAULT 1,
  coins       INTEGER NOT NULL DEFAULT 500,
  avatar_config JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- games (completed games for history/leaderboard)
CREATE TABLE games (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  players     UUID[] NOT NULL,         -- array of user IDs
  scores      JSONB NOT NULL,          -- { "player_id": final_score }
  winner_id   UUID REFERENCES users(id),
  duration_seconds INTEGER,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- store_items
CREATE TABLE store_items (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  type        TEXT NOT NULL CHECK (type IN ('card_deck','background','avatar_item','coins')),
  price_coins INTEGER,
  price_usd   NUMERIC(6,2),
  metadata    JSONB NOT NULL DEFAULT '{}'
);

-- user_inventory
CREATE TABLE user_inventory (
  user_id     UUID REFERENCES users(id),
  item_id     UUID REFERENCES store_items(id),
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, item_id)
);
```

---

## Environment variables

```bash
# server/.env (never commit)
DATABASE_URL=postgres://user:pass@localhost/estimation
REDIS_URL=redis://localhost:6379
JWT_SECRET=<32-byte random hex>
JWT_EXPIRY_SECONDS=900
REFRESH_TOKEN_EXPIRY_DAYS=30
REVENUECAT_API_KEY=<from RevenueCat dashboard>
FCM_SERVER_KEY=<from Firebase console>
PORT=8080
```

---

## Coding standards

### Rust
- Use `thiserror` for all error types — no `unwrap()` in production paths
- All async functions use `tokio` runtime
- Serialization via `serde` with `serde_json`
- UUIDs via `uuid` crate with `v4` feature
- Every public function must have a doc comment
- Run `cargo clippy -- -D warnings` before considering any module done
- Run `cargo test` — all tests must pass

### TypeScript / React
- Strict TypeScript — no `any`, no `as unknown`
- Functional components only — no class components
- State management via Zustand (not Redux, not Context for global state)
- API calls go through `src/lib/api.ts` — never raw fetch in components
- WebSocket messages go through `src/lib/ws.ts` — never raw WebSocket in components
- Use `react-query` (TanStack Query) for all REST data fetching
- All components must handle loading and error states explicitly

### General
- Every module Claude writes must include unit tests
- No hardcoded strings — use constants files
- Mobile-first CSS — test at 375px width first
- All user-visible strings in English; Arabic support via i18next

---

## Build & run commands

```bash
# Install deps
cargo build                    # all Rust crates
cd frontend && npm install

# Dev mode
cargo run -p server            # start API + WS server on :8080
cd frontend && npm run dev     # Vite dev server on :5173

# Checks (per docs/engineering-plan.md)
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cd frontend && npx vitest run && npx tsc --noEmit && npm run lint

# Tauri dev (desktop)
cd tauri-app && npm run tauri dev

# Database
sqlx migrate run               # apply migrations
sqlx migrate add <name>        # create new migration
cargo sqlx prepare --workspace # re-run after any query change; commit .sqlx/
```

---

## Build order

Build order: `docs/engineering-plan.md`.

---

## What to ask before starting any new module

Before writing code for a new module, always state:
1. Which files you will create or modify
2. What types/interfaces cross the Rust↔TypeScript boundary
3. What tests you will write
4. Any assumptions about game rules or product behaviour — ask to confirm

Do not make product decisions silently. If something is ambiguous, stop and ask.

---

## Create New Game screen

When a logged-in user taps "Online New Game" from the home screen, show a Create Game screen before anything starts. The game does NOT start immediately.

### Screen layout (see create_game_mockup.html)
- Back button top-left → returns to home screen
- Title: "New Game"
- **Game Mode section** — display only, not selectable for now:
  - Shows "Full" + "Single" pills (both selected/highlighted)
  - Description: "18 Rounds (13 Normal + 5 Colors) · 4 players · all vs all"
- **Visibility section** — toggle between Public and Private:
  - Public (default): "Anyone can join via Quick Join"
  - Private: "Share the code to let friends join" + shows generated invite code (e.g. K7X-92M) with a copy button
  - Invite code is generated server-side when screen loads for private mode
- **Time per turn section** — left/right arrows, default 10s, options: 5 / 10 / 15 / 30
- **Start Game button** — green, full width

### On Start Game pressed
1. POST /rooms with { is_private, turn_seconds }
2. Server creates room, creator occupies slot 0, room status = Waiting
3. If public → room immediately appears in Quick Join pool
4. If private → room only joinable via invite code
5. Navigate to WaitingRoomScreen (same screen as Quick Join waiting)
6. Creator sees their own slot filled, 3 empty slots
7. If creator leaves waiting room → their slot becomes a bot, room stays open

### Room settings stored on server
- mode: 'full_single' (only option for now)
- is_private: bool
- invite_code: String (6-char, always generated, only used if private)
- turn_seconds: 5 | 10 | 15 | 30
- created_by: user_id

### Current bug to fix
Currently "Online New Game" on the home screen skips the Create Game screen and immediately starts a local game. This must be fixed — New Game must always go through the Create Game screen first.