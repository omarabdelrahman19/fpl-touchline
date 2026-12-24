# FPL Touchline

> **Squads, L5 & budget moves**
> **Live Site:** (https://omarabdelrahman19.github.io/fpl-touchline/)

Zero-framework Fantasy Premier League decision workbench built with pure Vanilla HTML5, CSS3, and ES6 JavaScript, powered by an offline Python pipeline consuming official FPL API endpoints and a hardened Cloudflare Pages read-only squad proxy.

## Views & Capabilities

- **Overview:** Editorial player spotlight with club-keyed ambient halo, L5 minutes strip, set-piece duties, next-5 fixture difficulty ribbon, opponent defensive vulnerability profile, and recalibrated `Transfer Replacements` (`Similar` / `Cheaper`).
- **Captains:** Projected xP rankings, differential picks (`<15%` TSB), positional `Fixture Targets`, and `5-GW Outlook` rotation pairs.
- **Market:** Live transfer momentum (`Price Change Watch` risers/fallers), watchlist/squad price alerts, and a 20-club 6-GW `Fixture Difficulty Ticker` with DGW/BGW flags.
- **Compare:** Side-by-side head-to-head radar overlay, metric tug-of-war bars, and quick comparison presets.
- **Players:** Full sortable player database, Per-90 percentile telemetry bars, attribute radar, and interactive 2D/isometric UMAP/PCA position map (`web/viz.js`).
- **My Squad & EO:** Read-only FPL Team ID import (`Load Squad`), real-grass tactical pitch + `B1–B4` bench strip, auto-sub evaluation, **Best XI** independent `40/35/25` optimizer (`40%` L5 & Minutes / `35%` Fixture Ease / `25%` Projection), **Budget Transfers** (`1 FT` / `2 FTs`, integer-tenths budget math, 3-per-club cap), **My Leagues** classic standings, `Top 5 Threats` (unowned players only), `Chip Window Advisor`, `What-If Simulator`, and `GW Match Center`.
- **Press Room:** Offline TF-IDF + Logistic Regression NLP claim classifier paired with neutral Bayesian Beta-Binomial Brier Score calibration across all live clubs (`pipeline/press_model.py`).

## Architecture

- **`web/`** — Static frontend (`index.html`, `styles.css`, `app.js`, `viz.js`, `fpl_search.js`) with **Editorial Light / Dark** modes, FLIP pitch animations, rolling scoreboard odometers, sliding nav indicator, and `prefers-reduced-motion` support.
- **`web/data/`** — Prebuilt static snapshots (`fpl_live.json` and bounded `press_history.json` capped at `512 KB` / `400` records).
- **`pipeline/`** — Offline data builder (`build_fpl_data.py`) and Press Room ML engine (`press_model.py`), fetching strictly from official `fantasy.premierleague.com` HTTPS JSON endpoints via stdlib `urllib` and writing atomically (`os.replace`).
- **`cloudflare_pages_proxy/`** — Read-only Cloudflare Pages `_worker.js` proxy for `/api/squad` with strict `ALLOWED_ORIGINS`, `Sec-Fetch-Mode: cors`, integer `id`/`gw` validation, `redirect: "error"`, exact `application/json` MIME check, `ReadableStream` byte caps, `private, no-store` cache headers, and full PII stripping.
- **`.github/workflows/`** — SHA-pinned GitHub Actions for Pages deployment (`pages.yml`) and 6-hourly data refreshes (`update-data.yml`) that chain a Pages redeploy when `web/data/` changes.

## Local Preview & Data Refresh

Serve the static `web/` directory locally:

```bash
python -m http.server 8001 --bind 127.0.0.1 --directory web
```

Regenerate `web/data/fpl_live.json` and migrate/update `web/data/press_history.json`:

```bash
pip install -r requirements.txt
python pipeline/build_fpl_data.py
```

## Security & Privacy Guarantees

- **Zero External Front-End Dependencies:** No Node.js, npm, CDN scripts, or external fonts; local CSS3 only with zero `backdrop-filter`, zero `data:` URIs, and zero infinite animations.
- **Strict Browser Hardening:** Enforced `<meta http-equiv="Content-Security-Policy">` (`default-src 'none'`, `script-src 'self'`, `style-src 'self'`, `connect-src 'self' https://fpl-squad-sync-v9r2.pages.dev`, `img-src 'self' https://resources.premierleague.com`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`) and `<meta name="referrer" content="no-referrer">`.
- **Zero-Trust DOM Rendering:** All dynamic strings render strictly via `document.createElement`, `createElementNS`, and `textContent` (zero `innerHTML`/`eval`/inline `style="..."`).
- **Edge Boundary Note:** Client-side guards protect the browser tab; distributed rate limiting, volumetric DDoS mitigation, and WAF rules must be configured in the Cloudflare Dashboard for the deployed proxy.

## Release & Pre-Push Checklist

1. **Refresh static snapshots locally:** Run `python pipeline/build_fpl_data.py` before committing so `web/data/fpl_live.json` (`meta.app: "FPL Touchline"`) and `web/data/press_history.json` drop any pre-refactor `"manager"` keys.
2. **Verify Git hygiene:** Run `git status --short` and check that `.env`, `.env.*`, `.dev.vars`, `.wrangler/`, and `*.pem`/`*.key` are untracked and absent from commit history.
3. **Deploy proxy manually:** Upload `cloudflare_pages_proxy/_worker.js` and `cloudflare_pages_proxy/robots.txt` to Cloudflare Pages (`fpl-squad-sync-v9r2.pages.dev`) via Direct Upload (zero CI tokens).
4. **Apply Cloudflare Edge rules:** Follow [docs/cloudflare-edge-checklist.md](docs/cloudflare-edge-checklist.md) for distributed Rate Limiting, WAF origin/method rules, Bot Fight Mode, `private, no-store` cache guard, and optional frontend framing headers.
5. **Verify live assets:** After pushing to `main` and deploying GitHub Pages, hard-refresh (`Ctrl + Shift + R`) to verify `?v=15` assets, Dark/Light bench badge contrast, `Best XI` (`40/35/25`), and `Load Squad`.
