# CLAUDE.md — Estimation Card Game (Pocket Estimation Clone)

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
│   │   ├── ai.rs              ← AI bot logic (difficulty levels)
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

### WebSocket message envelope

```rust
// Rust — server/src/ws/messages.rs
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "type", content = "payload")]
pub enum WsMessage {
    // Server → Client
    GameState(GameStatePayload),
    PlayerJoined(PlayerPayload),
    PlayerLeft { player_id: Uuid },
    BidPlaced(BidPayload),
    CardPlayed(CardPlayedPayload),
    TrickWon(TrickWonPayload),
    RoundEnd(RoundEndPayload),
    GameEnd(GameEndPayload),
    Error(ErrorPayload),
    // Client → Server
    PlaceBid { amount: i32, with: bool },
    PlayCard { card: Card },
    LeaveRoom,
    Ping,
}
```

```typescript
// TypeScript mirror — frontend/src/types/ws.ts
export type WsMessage =
  | { type: 'GameState'; payload: GameStatePayload }
  | { type: 'PlayerJoined'; payload: PlayerPayload }
  | { type: 'PlayerLeft'; payload: { player_id: string } }
  | { type: 'BidPlaced'; payload: BidPayload }
  | { type: 'CardPlayed'; payload: CardPlayedPayload }
  | { type: 'TrickWon'; payload: TrickWonPayload }
  | { type: 'RoundEnd'; payload: RoundEndPayload }
  | { type: 'GameEnd'; payload: GameEndPayload }
  | { type: 'Error'; payload: ErrorPayload }
  | { type: 'PlaceBid'; payload: { amount: number; with: boolean } }
  | { type: 'PlayCard'; payload: { card: Card } }
  | { type: 'LeaveRoom' }
  | { type: 'Ping' }
```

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

## Estimation game rules — implement exactly as specified
## Source: https://blog.jawaker.com/en/estimation-rules-en/

### Setup
- 4 players, standard 52-card deck
- Deal 13 cards to each player **before** any decision is made
- Players must see their full hand before the dash declaration screen appears
- Card ranking low → high: 2 3 4 5 6 7 8 9 10 J Q K A
- Gameplay proceeds **counterclockwise**
- The game lasts **18 rounds** total:
  - Rounds 1–13: Regular bidding (players choose the suit freely)
  - Rounds 14–18: Quick bidding / "Color" (suit is predetermined, cannot change)
- The player who won the bid in the previous round starts bidding in the next round

---

### Phase 1 — Dash declaration (after cards are dealt, before bidding)

**Cards are dealt first. Players see their full hand. Then the dash decision appears.**

- Any player may request a **Dash Call** — committing to win zero tricks this round
- **Maximum 2 players** can declare Dash in a single round
- If a third player tries to declare Dash, it is rejected — they must bid
- A Dash declarer does NOT participate in the bidding auction
- Dash declarers still play cards each trick but must avoid winning any

---

### Phase 2 — Bidding auction

After Dash declarations, remaining players enter the bidding auction.

**Each bid has two parts: a number AND a suit (trump declaration):**

| Symbol | Name | Strength rank | Meaning |
|--------|------|--------------|---------|
| ☀️ | Open | 1 (strongest) | No trump — highest of led suit always wins |
| ♠ | Spades | 2 | Spades are trump |
| ♥ | Hearts | 3 | Hearts are trump |
| ♦ | Diamonds | 4 | Diamonds are trump |
| ♣ | Clubs | 5 (weakest) | Clubs are trump |

**What counts as a higher bid:**
A bid is higher than the current bid if:
1. The number is higher, OR
2. The number is the same AND the suit is stronger (lower rank number above)

Example: 4♠ beats 4♥ because Spades (rank 2) > Hearts (rank 3).
Example: 5♣ beats 4☀️ because 5 > 4 regardless of suit.

**Auction flow:**
- First non-Dash player opens with any bid
- Each subsequent player (counterclockwise) can:
  - **Raise** — bid higher (bigger number OR same number + stronger suit)
  - **With** — match the current highest bid exactly → becomes partner of current leader
  - **Pass** — drop out of the auction for this round
- The auction keeps going in rounds until all players except the current leader have passed
- The last player standing with the highest bid **wins the contract**
- That player's declared suit becomes **trump for the entire round**
- **The contract winner leads the first trick**

**Constraints:**
- Total of all bids (including With bidders) **cannot equal 13**
- If it would equal 13, the last bidder must adjust up or down by 1
- Last bidder may also call **Risk**, **Double Risk**, or **Triple Risk**:
  - Risk depends on the difference between total bids and 13

**After the auction — remaining players estimate:**
- Players who passed now bid how many tricks they expect to win
- Their estimate is capped at the contract winner's bid number
- Trump suit is fixed — they cannot change it

---

### Phase 3 — Play

- **Contract winner leads the first trick**
- Players must follow the led suit if they have it
- If they cannot follow suit, they may play any card including trump
- Trump beats all non-trump cards
- Highest trump wins if multiple trumps played
- Highest card of led suit wins if no trump played
- In **Open** (☀️) rounds: no trump exists — highest of led suit always wins
- Trick winner leads the next trick
- Round ends when all 13 tricks are played

**If a player lacks a suit they must announce "Avoid"** to inform other players

---

### Phase 4 — Scoring

Scoring applies to every player at round end.

#### Win condition (tricks won = bid exactly)

Base points for exact bid:
```
+ (10 + tricks_won)               always
+ 10                              if player bid "Call" or "With"
+ 10                              if player is the sole winner this round
+ 10                              if player bid "Risk"
```

Dash Call success points:
```
+ 25    if the round is "Over" (total bids > 13)
+ 33    if the round is "Under" (total bids < 13)
```

#### Loss condition (tricks won ≠ bid)

Deductions for failing bid:
```
− (excess or missing tricks)       i.e. |tricks_won − bid|
− 10                               if player bid "Call" or "With"
− 10                               if player is the sole loser this round
− 10                               if player bid "Risk"
```

Dash Call failure deductions:
```
− 25    if the round is "Over" (total bids > 13)
− 33    if the round is "Under" (total bids < 13)
```

#### Round states — Over and Under

After all bids are placed:
- **Over**: total of all bids > 13 — harder to make, higher dash rewards
- **Under**: total of all bids < 13 — easier to make, higher dash rewards

#### Special round: Sa'aydeh (doubling)

- If ALL players fail to win their estimated tricks in a round:
  no points scored for that round, and points for the **next round are doubled**
- If the same happens again in the doubled round:
  that round is cancelled, and the **following round is quadrupled**

#### Game end
- The game ends after exactly **18 rounds**
- Player with the highest total score wins
- No mid-game elimination

---

### Edge cases — implement all of these

1. **Max 2 Dash declarers**: third request is rejected, player must bid
2. **Total bids = 13**: last bidder must adjust, or choose Risk
3. **All players pass auction**: not possible — at least one must hold the contract
4. **"Avoid" announcement**: player must declare when they cannot follow suit
5. **Sa'aydeh trigger**: track if ALL players failed — trigger doubled next round
6. **Quick bidding rounds 14–18**: suit is predetermined, Super Call (8+ tricks)
   can change the suit — implement as a special bid option in these rounds
7. **Disconnection mid-round**: auto-play using safe card logic (lowest legal card);
   score calculated normally at round end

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

**Minimum hand size to Call/With:**
A player may not place a Call or With bid unless they hold at least 4 cards in their hand. If fewer than 4 cards remain, CALL and WITH buttons must be disabled and greyed out. PASS is always allowed regardless of hand size.

**Post-bidding trump indicator (top-right corner):**
After the auction ends, display a persistent badge in the top-right corner of the table showing:
- The trump suit symbol (☀️ for Open, ♠ ♥ ♦ ♣ for the chosen suit)
- A balance number showing distance from 13 with sign:
  - Total bids > 13 → +N in red  (N = totalBids − 13)  — Over round
  - Total bids < 13 → −N in blue (N = 13 − totalBids) — Under round
  - Total bids = 13 → = in white — Balanced round
- Persists for the entire playing phase; cleared when the next round starts
- Example: trump ♥, total bids 16 → shows red "♥ +3"; total bids 10 → shows blue "♥ −3"
- Example: trump ♥, total bids 16 → shows red "♥ +3"; total bids 10 → shows blue "♥ −3"

**Winner bid raise (confirmation mode):**
After all other players pass and a winner is determined, the auction does NOT end immediately. The winning player gets a final turn to confirm their bid or raise it:
- Show the bid panel with title "You won! Confirm or raise?"
- PASS and WITH buttons are hidden
- Two action buttons shown: **✓ CONFIRM** and **↑ RAISE**
- The number grid only allows selecting the current winning number or higher — lower numbers are disabled
- The winning suit is locked — other suit buttons are disabled
- **✓ CONFIRM** is always enabled — player confirms their current bid, auction ends, they lead
- **↑ RAISE** is only enabled when the player selects a number strictly higher than their current bid
- If the player raises: their bid updates, `auctionPassed` resets for all players, and every other active player gets another chance to respond (the auction loop continues)
- If all others pass again after a raise, winner gets another confirm/raise opportunity — this repeats until winner confirms
- If timer expires, auto-confirm at the current winning number
- AI winners: 20% chance to raise by 1 (which resets others' passed state so they can respond); 80% chance to confirm immediately

**Bidding auction — PASS / WITH / CALL rules:**
The bid modal shows three actions depending on context:

- **PASS** — always available. Removes you from the auction.
- **WITH** — only available when there is an existing highest bid. Means you agree to play at exactly the same number and suit as the current leader. WITH is disabled if no one has bid yet, or if you select a different number/suit from the current bid.
- **CALL** — available when you select a number greater than the current highest bid, OR the same number but with a stronger suit. Selecting a number equal to the current with the same suit is a WITH, not a CALL. Minimum call is 4.

The number 0, 1, 2, 3 are always greyed out — minimum call is 4.

There is NO final winner-confirmation step. Once all other players pass, the auction ends immediately and the winner leads the first trick.

**App screens:**
1. **Splash screen** — black background, app logo (card icon), "POCKET ESTIMATION" text, loading bar. Shows for ~2 seconds on app launch.
2. **Home screen** — blue gradient background matching Pocket Estimation style. Shows leaderboard winners, player profile with XP bar, promotional banner, and two main action buttons: "Online New Game" and "Online Quick Join". Quick Join is the functional button that starts the game. Right sidebar has icon navigation.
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
**AI bot — Expert level only (single difficulty)**

There is only one bot difficulty level: Expert.
Do NOT create an AiDifficulty enum — all bots are Expert.
Bot slot: `Bot { name: String }` where name is always "Bot".

Expert bot behaviour:
- **Bidding:** Evaluates full hand strength (Aces, Kings, void suits,
  trump count). Opens only at 4+. Adjusts to avoid total=13.
  Dashes with genuinely weak hands (no Aces/Kings, <3 trumps).
  Never dashes if another player bid 8+ (trumps are distributed).
- **Estimation:** Accurate hand evaluation with known trump.
  Capped at winner's bid. Avoids total=13 by adjusting ±1.
  Takes Risk (estimates same as winner) when hand strongly supports
  it (trick_potential >= winner_bid+1 as buffer).
  Takes Double Risk when gap from 13 is ≥4 and confidence is high.
  Plays aggressively (always takes Risk) on the final round when losing.
  Never risks when trick_potential < winner_bid.
- **Card play:** Tracks all played cards each round to know remaining
  cards. Leads master trump when needing tricks. Leads low to duck
  when at target. Follows suit with cheapest winner. Trumps in with
  lowest winning trump. Dashes by never playing trump off-suit and
  playing highest non-winning card to dump dangerous cards.
  Coordinates with other dashers — does not steal their ducked tricks.
- **Seeded RNG:** All randomness uses a seeded RNG passed into
  functions so AI decisions are deterministic and testable.

---


---

## Corrected Jawaker Estimation rules (source: blog.jawaker.com/en/estimation-rules-en)

### Game structure
- 4 players, 52-card deck, 18 rounds total
- Gameplay counterclockwise
- Card rank low→high: 2 3 4 5 6 7 8 9 10 J Q K A
- Suit strength high→low: No Trump (Open ☀️) > ♠ > ♥ > ♦ > ♣

### Rounds 1–13: Normal bidding + estimation
**Phase 1 — Dash declaration**
After cards are dealt, any player may declare a Dash Call (zero tricks, no trump).
Maximum 2 Dash declarations per round. Happens before bidding.

**Phase 2 — Auction (bidding)**
- Players bid counterclockwise starting from the game creator
- Each bid must be higher than the previous (higher number OR same number with stronger suit)
- Minimum call is 4 — bids of 0, 1, 2, 3 are disabled
- The winner is the highest bidder; they choose the trump suit
- After all others pass, the winner gets one chance to confirm or raise their bid
- If winner raises, all others get another chance to respond; loop repeats until winner confirms

**Phase 3 — Estimation**
After the auction winner is confirmed:
- Remaining players (non-bidders who didn't Dash) each declare how many tricks they estimate
- Maximum any player can estimate = winner's number
- A player who estimates the same number as the winner = "With"
- Total of ALL bids (winner + estimators) CANNOT equal 13 — last player must adjust up or down
- Over round: total > 13 | Under round: total < 13 | Balanced: total = 13 (forbidden)

### Rounds 14–18: Fast bidding (no auction)
Trump suits are predetermined — players skip the auction and go straight to estimation:
- Round 14: No Trump (Open ☀️)
- Round 15: Spades ♠
- Round 16: Hearts ♥
- Round 17: Diamonds ♦
- Round 18: Clubs ♣

All 4 players estimate directly. No bidding winner. Total still cannot equal 13.

### Play phase
- Winner of the auction leads the first trick
- Players must follow the led suit if they can
- If they cannot follow suit → they may play a trump card (announce "Avoid")
- Highest trump wins if any trump played; otherwise highest card of led suit wins
- Winner of each trick leads the next

### Scoring (per round, applied after all 13 tricks)
**Bidding multiplier Z:** 1 if bid ≤ 7 tricks; 2 if bid ≥ 8 tricks

If player won exactly their estimated number:
- Score = (10 + tricks_won) × Z
- Sole winner bonus: +10 × Z
- Risk bonus: +10 × Z (if risk declared)

If player did NOT win their estimated number:
- Score = −(|diff| + 10) × Z
- Sole loser penalty: −10 × Z
- Risk penalty: −10 × Z

**Dash scoring:**
- Successful Dash (0 tricks won) = +23 points (flat, no multiplier)
- Failed Dash = −23 points

**With scoring:** same formula as normal bidder using winner's number

**Sa'aydeh:** if ALL non-Dash players fail → no points scored, next round multiplied by 2 (then 4)

**Post-bidding trump indicator (UI):**
After auction, show in top-right corner: trump suit symbol + balance vs 13:
- Total > 13 → red `+N` where N = total − 13
- Total < 13 → blue `−N` where N = 13 − total
- Total = 13 → impossible (forbidden by rules)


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
determines auction winners, or enforces any Jawaker rule. All of that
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

# Run tests
cargo test --workspace
cd frontend && npm run test

# Tauri dev (desktop)
cd tauri-app && npm run tauri dev

# Database
sqlx migrate run               # apply migrations
sqlx migrate add <name>        # create new migration

# Lint
cargo clippy -- -D warnings
cd frontend && npm run lint
```

---

## Phase plan — build in this order, do not skip phases

### Phase 1 — offline MVP (build this first)
1. `game-core` crate — all game logic, fully tested
2. `frontend` — basic card table UI, local single-player vs AI bot
3. Tauri shell — wrap frontend, run on desktop

### Phase 2 — multiplayer
4. `server` — auth endpoints, WebSocket rooms, game state sync
5. PostgreSQL migrations and sqlx queries
6. Redis for live game state
7. Frontend WebSocket client + lobby UI

### Phase 3 — accounts & profiles
8. User profiles, XP, levelling
9. Avatar system (JSON config stored in DB)
10. Leaderboard

### Phase 4 — monetisation
11. Store items in DB + purchase endpoint
12. RevenueCat SDK integration (frontend + server receipt validation)
13. AdMob integration in Tauri/mobile
14. Ad-removal subscription tier

### Phase 5 — polish & launch
15. Sound effects + haptics
16. Animations (card dealing, trick win)
17. Push notifications (game invites)
18. App Store + Google Play submission
19. fly.io deployment + Cloudflare setup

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