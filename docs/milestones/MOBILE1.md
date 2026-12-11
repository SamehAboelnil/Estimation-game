# MOBILE1: phone readiness (browser, installable web app, Android, iOS)

Audit at 3acf2a6 (read-only). Nothing was installed or run on a phone. Percentages are estimates.
"Installable web app" (PWA) = the website, added to the phone's home screen, opening full screen.

## 1. Where we are

| Target | Today | After packages P1-P6 | What is then left |
|---|---|---|---|
| Browser (PC and phone) | 85% | 95% | Public https address; the two release blockers |
| Installable web app | 50% | 90% | Same address; a try on real phones; final icon |
| Android app | 35% | 60% | Java + Android SDK, device tests, sign-in, signing |
| iOS app | 30% | 50% | A Mac, Apple account, device tests, sign-in |

## 2. Ready
- One UI for all targets; screens fit 375 px. Phones on the same Wi-Fi can play now (`up.sh --lan`).
- Offline game with bots runs in the page (WASM in a Worker), no account needed (D30).
- Login is tokens in JSON, no cookies; CORS is open, so an app shell can call the API.
- WebSocket reconnects forever (AD48); the seat is kept and given back on return (D13, D26).
- Share button is feature-detected, with a copy fallback. Cinzel font is bundled.
- Tauri desktop crate compiles; Tauri v2 can target both phones.

## 3. Gaps

| # | Gap | Evidence | Package |
|---|---|---|---|
| 1 | Three server-address rules: api.ts same origin; authStore `localhost:8080`; WS `hostname:8080`. A public build without env vars cannot log in | `lib/api.ts:4`, `authStore.ts:3`, `roomStore.ts:102` | P1 |
| 2 | Invite links use the page's origin; in an app that is `tauri.localhost` | InviteTable:28, InviteSheet:22, ClubScreen:273 | P1 |
| 3 | No resume handling. After sleep the old socket can look open but be dead; a pending retry can wait 10 s. Away over 60 s hands over to the bot | `WsTransport.ts` | P2 |
| 4 | Rejoin id is in sessionStorage: gone if the phone kills the app | `roomStore.ts:122` | P2 |
| 5 | `resumeAudio()` has no caller, and `playSound` skips a suspended context: sound can stay silent | `lib/sounds.ts` | P2 |
| 6 | No notch margins, `viewport-fit` or `theme-color`; `100vh`/`h-screen` hides content under phone browser bars | index.html, App:91, TableShell:155 | P3 |
| 7 | Phone Back leaves the table without asking; landscape untested | App.tsx | P3 |
| 8 | No manifest, icons or service worker; `frontend/public` absent; Crimson Pro comes from Google (fails offline) | index.html | P4 |
| 9 | Tauri: no `lib.rs` mobile entry point, `[lib]`, PNG icons or capabilities; `csp: null`; `--prefix ../../frontend` looks wrong (npm runs in `tauri-app`) | tauri-app | P5 |
| 10 | Dockerfile cannot build: workspace members `game-wasm`, `soak`, `tauri-app` and `.sqlx` not copied. No static hosting for the page | Dockerfile | P6 |
| 11 | Google refuses sign-in inside a webview; Apple requires its own sign-in beside Google | oauthProviders.ts | L2 |
| 12 | Push sender calls FCM's retired API; nobody sends a device token | notifications.rs | L4 |

**User action, now:** `frontend/.env.local` holds `VITE_GOOGLE_CLIENT_SECRET`. The Vite dev server sends
every `VITE_*` value to the page, so `up.sh --lan` shows it to anyone on the Wi-Fi. Nothing uses it and
it is not in git or in the current `dist`. Remove the line; replace the secret in Google's console.

## 4. Do now (this PC, Sonnet engineers, no installs)

**P1. One address module (S).** New `src/config/server.ts`:
`apiBase(): string` (`VITE_SERVER_URL`, else `''`), `wsBase(): string` (same, http to ws; else page
protocol and `location.host`), `publicUrl(path: string): string` (`VITE_PUBLIC_URL`, else
`location.origin`). Use in api.ts, clubsApi.ts, authStore.ts, roomStore.ts and the three link sites;
drop `VITE_API_URL` (also `up.sh:77`) and the `:8080` default (dev uses the existing Vite proxy).
Type the vars in `vite-env.d.ts`. Tests: each function with and without env, https gives wss.

**P2. Resume, rejoin, sound (M).** `WsTransport.resume(hiddenMs: number): void`: if a retry is waiting,
try now; if hidden for 20 s or more, detach the old socket's handlers, close it and reconnect; no-op after
`close()` or `replaced`. One hook `useAppResume` on `visibilitychange`, `pageshow`, `online`. Also keep the
room as `{roomId, userId, at}` in localStorage, read only if sessionStorage has none, the user matches and
it is under 2 h old; it only shows "Back to your table". Clear it on Leave and NOT_IN_ROOM. Call
`resumeAudio()` on pointerdown/keydown and after resume, resuming any state but `running`. Tests: fake
socket/clock unit tests; e2e: go offline, come back, same seat.

**P3. Phone screen fit (M).** `viewport-fit=cover`, `theme-color`; `dvh` with `vh` fallback; safe-area
padding on the app root and the fixed top/bottom controls (additive, AD41). Back on a live table opens
the existing leave confirm (history guard; no router change). Tests: layout.spec at 375x667, 390x844 and
812x375; e2e Back. Start after the open play-feedback fixes: both edit the table.
PM-QUESTION: Back during a game? Default: ask first. Landscape on phones? Default: portrait only.

**P4. Installable web app (M).** `public/manifest.webmanifest` (name = `BRAND_NAME`, `standalone`), icons
192/512/maskable/apple-touch (placeholder, rendered from SVG with Playwright; final art is the user's);
system font instead of Google's. Small Vite build plugin that writes `sw.js` with the built file list: serve
hashed assets and wasm from cache, pages network-first falling back to `index.html`. Never touch `/api`,
`/ws`, `/metrics`, `/health` or non-GET; `/auth/callback` is a page, other `/auth/*` is not. Production
builds only, never inside Tauri; no new library. A new version waits until no game is open. Test: Playwright
on the built site: load, go offline, reload, play an offline trick.

**P5. Tauri prep (S).** `src/lib.rs` with `#[cfg_attr(mobile, tauri::mobile_entry_point)] pub fn run()`;
main.rs calls it; `[lib] name = "tauri_app_lib"`, `crate-type = ["staticlib","cdylib","rlib"]`; fix the
npm prefix; icons via the CLI already in `tauri-app/node_modules`; minimal capability file; CSP with
`script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self'`, `connect-src` = the API's https/wss (dev
localhost in `devCsp`). Test: workspace clippy, then the desktop window plays offline.
Identifier `com.estimation.game` is permanent after the first store upload: user confirms with the brand.

**P6. Hosting files (S).** Dockerfile: copy all workspace manifests and `.sqlx`, `SQLX_OFFLINE=true`,
toolchain matching ours, `-p server`; fly: no auto-stop (it would end live games); static hosting note with
SPA fallback. Docker is on this PC, but the release image is big: **build in CI, not here**.

Order: **P1, P2, P4, P3, P5, P6.** About 3-5 engineer days. P1 first (P2, P4, P5 build on it).

## 5. Later (needs the user, tools or a device)

| # | What | Size | Needs |
|---|---|---|---|
| L1 | First Android run: `tauri android init`, test Worker/WASM, sound, resume | M, 2-3 days | Java, Android SDK (about 10 GB), a phone |
| L2 | App sign-in: system browser, code flow with PKCE, links that open the app | M | https domain; OAuth signature check first |
| L3 | First iOS run: same list; custom-scheme Worker/WASM is the main risk | M, 3-5 days | Mac, Apple account |
| L4 | Push (current FCM API, tokens, "your turn") | M | Firebase account |
| L5 | Store release: signing, privacy forms, purchases, ads | L | Paid accounts; user's policy choices |
| L6 | Save an offline game when the app is killed; refresh token in secure storage | M | - |

Before any public address: verify OAuth ID tokens, rate-limit `/auth/register`, restrict CORS.

## 6. Answer to the user
1. Today: yes, web browsers only (PC, or a phone on your Wi-Fi). There is no phone app yet.
2. It is not a rewrite: the same screens and the same game become the app.
3. Most of the hard part is done: the game, online play, offline play and phone-sized screens.
4. Browser: about 85% ready. Android: about 35%. iPhone: about 30%.
5. The cheapest "app" is the website added to the home screen; it works on Android and iPhone.
6. We can do 3-5 days of work now on this PC; it gets the app code most of the way for both.
7. It covers: screen fit, coming back after a call, sound, icon, playing offline, the app shell.
8. Then Android needs about a week more, plus Java and the Android tools. Nothing is installed yet.
9. iPhone needs 1-2 weeks more, a Mac and a paid Apple account. Those are your choices.
10. First thing needed from you: a public web address, so phones outside your home can play.
