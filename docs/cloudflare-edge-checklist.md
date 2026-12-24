# Cloudflare Edge Security Checklist — FPL Touchline Proxy

Target host: `fpl-squad-sync-v9r2.pages.dev` (serving `cloudflare_pages_proxy/_worker.js` and `cloudflare_pages_proxy/robots.txt`)
Authorized frontend origin: `https://omarabdelrahman19.github.io`

## 1. Deployment Mode (No CI Tokens)

- Deploy `cloudflare_pages_proxy/` via **manual Cloudflare Pages Direct Upload** containing only:
  - `_worker.js`
  - `robots.txt` (`User-agent: *` / `Disallow: /`)
- Keep Cloudflare API tokens, secrets, KV/R2 bindings, and custom `wrangler.toml` credentials **out of Git and GitHub Actions**.

## 2. Distributed Rate Limiting Rule (WAF -> Rate limiting rules)

The isolate-local `rateBuckets` map inside `_worker.js` (`15 req / 60s`) is a fallback only and does not coordinate across Cloudflare PoPs or cold starts. Add a Cloudflare Edge Rate Limiting rule:

- **Expression:**
  ```text
  (http.host eq "fpl-squad-sync-v9r2.pages.dev" and http.request.uri.path eq "/api/squad")
  ```
- **Characteristics:** Client IP (IPv6 `/64` subnet where supported by your plan).
- **Rate / Period:** `15 requests` per `60 seconds` (adjust gently if multiple users share a NAT).
- **Action:** `Block` (`HTTP 429`) for `60 seconds`.

## 3. Custom WAF Firewall Rule (Edge Method & Origin Gate)

Block unauthorized methods, unknown paths, and direct non-CORS scraping at the edge before invoking the Worker:

- **Expression:**
  ```text
  (http.host eq "fpl-squad-sync-v9r2.pages.dev" and http.request.uri.path ne "/robots.txt" and (http.request.method ne "GET" or http.request.uri.path ne "/api/squad" or not (any(http.request.headers["origin"][*] eq "https://omarabdelrahman19.github.io") and any(http.request.headers["sec-fetch-mode"][*] eq "cors"))))
  ```
- **Action:** `Block` (`HTTP 403`).

## 4. Bot Mitigation & DDoS Protection

- Enable **Bot Fight Mode** (or **Super Bot Fight Mode** on paid plans).
- Confirm the **Cloudflare Managed DDoS L7 ruleset** is enabled at default or high sensitivity for the Pages project/zone.

## 5. Cache Rules Guard (No Cross-User / Shared Caching)

- Confirm **no** Cache Rule or Page Rule overrides `Cache-Control: private, no-store` on `/api/squad`.
- Confirm `_worker.js` returns:
  - `Cache-Control: private, no-store`
  - `Vary: Origin, Sec-Fetch-Mode`
- This ensures user squad responses and private mini-league names (`league_type: "x"`) are never stored in shared or intermediate caches.

## 6. Framing & Security Response Headers

- **Proxy (`fpl-squad-sync-v9r2.pages.dev`):** `_worker.js` already emits:
  - `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: no-referrer`
- **Static Frontend (`omarabdelrahman19.github.io/football-twin/`):** GitHub Pages does not let static repos set custom HTTP response headers, and browsers ignore `frame-ancestors` inside `<meta>` CSP tags. If you ever place the frontend behind a custom domain on Cloudflare Pages / Transform Rules, attach these HTTP response headers:
  - `Content-Security-Policy: frame-ancestors 'none'`
  - `X-Frame-Options: DENY`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: no-referrer`

## 7. Post-Deploy Smoke Checks

Verify against the live deployed proxy:

1. `GET /robots.txt` returns `User-agent: *` and `Disallow: /`.
2. `GET /api/squad?id=1&gw=1` **without** `Origin` / `Sec-Fetch-Mode: cors` returns `403`.
3. `POST /api/squad?id=1&gw=1` returns `405` (or WAF `403`).
4. `GET /api/squad?id=abc&gw=1` with valid `Origin` + `Sec-Fetch-Mode: cors` returns `400`.
5. `GET /api/squad?id=<valid_id>&gw=<valid_gw>` with `Origin: https://omarabdelrahman19.github.io` and `Sec-Fetch-Mode: cors` returns `200` with `Cache-Control: private, no-store`, `Vary: Origin, Sec-Fetch-Mode`, no manager/team PII, and optional integer `bank` (`0..500` or `null`).
