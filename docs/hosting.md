# Hosting (MOBILE1 P6). Config only; the owner deploys.

**Server**: `fly.toml` + `Dockerfile` (image checked by `.github/workflows/docker-image.yml`, no push). One public port 8080. The staff portal's `STAFF_PORT` is never set here; reach it only over a private network (ADMIN1).
Machines never auto-stop (it would end live games). Postgres and Redis are separate (Fly Postgres/Upstash or any host).

**Secrets** (`fly secrets set NAME=...`; names only): `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `GOOGLE_CLIENT_ID`, `METRICS_TOKEN` (optional), `REVENUECAT_API_KEY` (optional), `FCM_SERVER_KEY` (optional). `TRUSTED_IP_HEADER=Fly-Client-IP` is set in `fly.toml`.

**Web page**: build `frontend` in CI with `VITE_SERVER_URL=https://<api host>` and `VITE_PUBLIC_URL=<page address>`, publish `dist/` to static hosting (for example Cloudflare Pages) with an SPA fallback (every unknown path serves `index.html`; keep `sw.js` and `manifest.webmanifest` uncached or short-cached). The server does not serve the page.

**Tauri CSP**: `tauri-app/src-tauri/tauri.conf.json` allows API calls only to `https://estimation-game.fly.dev` / `wss://` of it. If the API lives elsewhere, change both `connect-src` entries. Google sign-in is a full-page redirect to accounts.google.com (not a fetch), so it needs no `connect-src`; inside the app Google refuses webviews (L2).
