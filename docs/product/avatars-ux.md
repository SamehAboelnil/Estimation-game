# Avatars, seat marks and waiting room: UX (owner: UX expert)

Rules and data: `docs/product/avatars.md` (PM). Phone first (375px). Sample sheet, drawn to prove the style at
128/64/40 px: `C:\Users\Sameh\AppData\Local\Temp\claude\s\890462265596\scratchpad\ux7\sheet-3.png` (source `sheet.html`
beside it; scratchpad only; it also has six seat mocks with score chip, King, Kouz). Ideas only from competitors, no art copied.

## 1. Today (375px)
Every seat, the waiting room and Profile show the same grey silhouette (`lib/avatars.ts`); Home and Profile show a
letter; the leaderboard shows a coloured circle with letters. Four identical figures at a table: you cannot tell
people from bots, or one bot from another. `PlayerAvatar.tsx` (provided, AD41) only takes `avatarUrl`, so a data-URI SVG
fits with no change to it. `AvatarShowcase.tsx` is a dev gallery, not a picker.

## 2. How others do it (links; what a player taps)
- World of Card Games: one Avatar link, a panel of ready-made pictures, tap one, tick. https://worldofcardgames.com/blog/2022/09/how-to-change-your-appearance
- Tarot (GameDuell): tap your picture, Edit, pick one of 33 presets, gold ring on the choice, OK. https://gameduell.helpshift.com/hc/en/21-tarot-classique-multijoueur/faq/1467-customize-your-game-choose-your-avatar-your-name-and-your-region
- Microsoft Teams avatars: start from a base, then Customize: body, face, hair, clothes, in tabs; many options, heavy. https://support.microsoft.com/office/customize-your-avatar-in-microsoft-teams-be6a9703-f03d-4eb5-9908-995fdc5c91a8
- Snapchat Bitmoji: skin tone, hairstyle, outfit, Done (about 5 steps, very many parts). https://www.capcut.com/resource/how-to-make-a-bitmoji-on-snapchat
- Ninja Party: tabs Avatar / Frame / Background, preview before confirm. https://nekki.helpshift.com/hc/en/23-ninja-party/faq/477-how-do-i-change-the-avatar-frame-background-of-my-game-profile
Lesson: presets are fastest (one tap, nothing to learn); builders feel personal but are long. Take the preset's speed,
keep a little builder feel through a few combinable parts. (I could not verify Jawaker, Trix or Kammelna pickers.)

## 3. Art approach: original layered SVG, drawn in code
Compared: (a) 24 hand-made preset files: more art to draw and ship, no recombination; (b) layers in code: 4 small
parts, all combinations free, ~3 KB of path data, no images, no licences, crisp at any size. **Pick (b).**
Parts (each one SVG group): **skin** 5 tones, **head** 8 (short hair, long hair, curly, bun, headscarf, ghutra with
agal, white skull cap, bald), **extra** 4 (none, glasses, moustache, beard), **background** 6 colours. 960 looks,
four choices to learn. Men, women and neutral are all there; the headscarf and ghutra are plain, respectful, never a
costume. Face stays simple (two dots, smile) so it reads at 40 px. The sheet shows 8 people: they stay distinct at 40 px.
Hair/scarf colours follow the background pairing automatically (no colour row of their own): fewer options.
**Settled with the PM's data shape:** stored value stays `{ face: 0-23, color: 0-11 }` (their validation, tiny).
`face` is a number that the renderer unpacks into skin x head x extra by arithmetic (5 x 8 x ... trimmed to 24 curated
faces), `color` = background. Engineers can widen later without touching the server logic. Offered grid = those 24.

## 4. Flow
**Create:** nothing to do. The server gives every account a face and colour from its id (PM 3.2). Sign-up has no avatar step.
**Customise** (Profile: tap your picture; also a pencil icon on it). One bottom sheet, nothing else on screen:
```
Your avatar                          [x]
        [ big live preview 128 ]
        [ Shuffle ]
 Face    (24 small faces, 6 per row, scroll if needed; gold ring on chosen)
 Colour  (o o o o o o o o)   8 round swatches, one row
[ Save ]
```
- Main action **Save** (disabled until something changes). **Shuffle** picks a random face and colour (same word as
  club names). Close with x or back: if changed, ask "Throw away your changes?" [Keep editing] [Discard].
- Wording: title "Your avatar"; buttons "Shuffle", "Save"; success toast "Avatar saved"; error "Could not save. Try
  again." with Retry; offline: "No connection. Your avatar is not saved."
- Loading: preview shows your current avatar, Save shows "Saving...". Colour is never the only cue: each swatch and face has
  an accessible name ("Face 3", "Blue background"); selected one has a gold ring and `aria-pressed`; tap targets 44 px (faces
  are 52 px at 375 with 6 per row, gaps 6). Preview has `alt` "Your avatar".
- Guests: the same sheet from the offline table's start screen, saved on the device (PM 3.4).

## 5. Bots
Bots must be told apart from people at a glance and from each other:
- People: a human head, warm skin, hair or headwear, on a coloured background.
- Bots: a square-headed robot, visor with two glowing eyes, antenna, grey metal body, background in a bot colour.
  Different glow and background per bot (cyan, pink, lime in the sheet). Never skin tones, never hair.
- **SamehTheBot:** the only gold one: black background, gold-edged head, gold antenna ball and a gold spade emblem on the forehead. No crown: a gold crown is the King mark (section 6) and must never appear in art.
- 8 bots total: same robot, varied glow, background and antenna (ball, dish, two ears), fixed by seat label (PM 4).
- Settled: no frame change (AD41). The robot shape plus the bot name separates bots at 32 px. Optional: a small "BOT" tag
  drawn inside the art, bottom right, only at 64 px and up.

## 6. Scores and the King / Kouz marks (375px)
Today the score is a green chip at the avatar's top-right, small, and green even when negative. Change only the chip, not the seat layout:
```
        (crown)
   [ avatar ]  [ 41 ]      <- score chip: 15px bold, white on green (>= 0) or red (< 0)
   1/4                      <- bid/won pill bottom-left (existing)
   Ann
```
- **King** = best total (tied leaders share it): a gold crown on a dark round badge with a gold ring, 24 px, overlapping the
  top-left corner. **Kouz** = lowest total (ties share): a white down-arrow on a red round badge with a white ring, 24 px, same
  corner. The ring and fill are what keep them readable over any avatar colour (checked in the sheet on light, dark and gold art).
- Shown from the first scored round; never when everyone is level; never on empty seats. Tap or long-press either to see
  "King: highest score" / "Kouz: lowest score". Each has an accessible name ("Leads", "Last").
- Priority when the corner is busy: AVOID and Dash badges keep their place above the avatar; dealer/turn ring stays as is;
  King/Kouz sit top-left, With/bid pills bottom-left, score top-right. One mark per seat at most.
- Names stay one line, truncated. `docs/decisions.md` has no King/Kouz entry yet: PM-QUESTION, the meaning, tie handling and tooltip
  words are theirs; this section follows "leader" and "last place" until then.

## 7. One waiting room (Quick Join and New Game)
Same screen for both; you are always seated first.
```
 Round 1                         59s
   (empty)       (empty)     (empty)        <- dashed empty seats, "Waiting"
        [ your avatar ] You
 Waiting for players (1 of 4)
 [ Start now with bots ]        <- main, host only
 [ Invite ]  -> Copy link | Share | WhatsApp
                                [ Leave ]
```
- Seats: you at the bottom, the other three dashed circles with "Open seat". When someone joins their avatar and name appear;
  the count "2 of 4" updates. Bots are not drawn before the game starts (no bots shown while waiting).
- Main action for the host: **Start now with bots**. Non-host: no start button, line "Waiting for the host." (after 5 s).
- **Invite**: one button opening a small sheet: "Copy link", "Share" (system share), "WhatsApp" (opens
  `https://wa.me/?text=` with "Join my card game: <link>"). Shown for private games and clubs; hidden for plain Quick Join
  (nobody to invite). Toast "Link copied". Errors: "Could not copy. Press and hold the link."
- **Leave**: one quiet button bottom-left. Host leaving a table others sit at: no confirm. Alone: none either. Confirm only
  after cards are dealt (existing).
- Countdown: "Bots join in 59s" under the seats (text, not just a ring). Loading: seats shimmer; error: "Lost connection.
  Reconnecting..." with Leave still tappable.

## 8. Differences with the PM, and open
- Settled for simpler: data shape theirs; picker is 24 faces + Shuffle (not four builder rows); 8 colours in the picker vs
  their 12 (they may keep 12 in validation); frame unchanged, no required BOT chip.
- Not settled: how a seat gets its avatar on the wire (PE), and the real King/Kouz tie rules (PM).
