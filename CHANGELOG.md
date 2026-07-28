# Changelog

Everything shipped in **Terminal**, newest first. This is the human-readable
summary; `PROGRESS.md` has the detailed build/verification log and
`ARCHITECTURE.md` the system design.

Versioning is informal (personal project). Dates are the day the work landed.

---

## [0.2.0] - 2026-07-23

### Added
- **Trade Calls (advisory F&O signals)** — algorithmic advisory trade signals
  for Indian F&O instruments (NIFTY, BANKNIFTY, ~32 single stocks). Three
  strategies run on daily Yahoo data: ORB-Daily (indices, daily-range proxy
  with 10-day volume filter), RSI2-Dip (stocks, long-only mean-reversion when
  RSI < 10), and EMA-Trend (two-sided, combining EMA cross + ADX confirmation).
  Shared regime engine gates strategy execution (VIX/ADX-based with hysteresis).
  Each call displays entry (session close), frozen stop/target, live current
  price, confidence (HIGH/MED/LOW), and status (WATCH/ACTIVE/TRIGGERED).
  Top-level CALLS view with 10-column dense table, click-to-expand rationale,
  regime banner (ambient pulse-speed dot encodes VIX), pill filters, and
  "advisory only" disclaimer. Keyboard shortcut `C` to toggle DASHBOARD/CALLS.
  Persistence: hysteresis state survives restart via `electron-store`. Poll
  cadence: 5min during market hours, 30min when closed.

### Changed
- **Code formatting** — Added Prettier configuration (`.prettierrc.json`: single quotes,
  no semicolons, trailing-comma none, print width 120). Added `npm run format` script
  and `.prettierignore`. Prettier installed as devDependency for consistent code style.

---

## Unreleased — branch `fix/dev-mode-blank-and-stock-detail`

Three commits on top of the initial launch (`ea0ef67`), not yet merged to
`main` or version-bumped.

### Features (2026-07-28)
- **Telegram bot** — long-polls the Telegram Bot API from inside the main
  process (no separate server, only runs while the app runs). Pushes an alert
  with the full rationale the moment a genuinely new F&O call appears (deduped
  by strategy+symbol+side+entry, not the recompute-timestamped call id — see
  `ARCHITECTURE.md`). Slash commands: `/portfolio`, `/calls [n]`, `/status`,
  `/add <SYMBOL> <NSE|BSE|US> <QTY> <AVG_PRICE>`, `/remove <id|SYMBOL>`.
  Locked to a single paired chat via a one-time `/start <code>` pairing code;
  any other chat is silently ignored. Configured from the Settings modal (bot
  token, enable toggle, live status, TEST, UNLINK).
- **Multi-screenshot portfolio import** — Import Screenshot modal now takes up
  to 10 screenshots in one go (thumbnail grid; click/drag/paste all append),
  each parsed independently so one unreadable screenshot doesn't block the
  rest, merged into a single review table before bulk-adding.
- **No duplicate holdings** — adding a symbol+exchange that's already in the
  portfolio no longer creates a second row; it merges the new quantity/cost
  into the existing holding (weighted-average price) instead. Applies to the
  Add Holding form, screenshot import (rows show a live "will merge" notice
  when they match an existing holding or an earlier row in the same batch),
  and the Telegram bot's `/add`.
- **Portfolio market filter** — ALL / US / INDIA pill filter on the Portfolio
  Table (INDIA = NSE+BSE combined); the per-currency footer totals narrow
  along with it.

### Removed (2026-07-28)
- **TickerTape** — the scrolling top marquee of every tracked symbol. The
  Portfolio Table's new market filter covers the same at-a-glance role
  without a second animated element competing with it.

### UI — "Clean Desk" redesign (2026-07-23)
Modernized the whole look away from the retro phosphor-CRT terminal feel.
CSS/tokens only — no behavior change.
- Cool neutral layered-dark surfaces (`--bg-void` `#0a0c10`); panels are now
  floating rounded cards (10–16px radius + shadow) with real 12px spacing,
  replacing the old 1px hairline-divider grid.
- One azure accent (`--accent` `#3d8bff`) for everything interactive/brand;
  amber demoted to a narrow warning-gold (`--warning` `#e8a33d`) reserved for
  caution/off-hours (pre-market, stale data, the "you hold this" news tag).
- Section headers de-colored to plain bold neutral text; fonts unified on
  Segoe UI Variable (Cascadia Mono kept for numeric data); dropped Bahnschrift.
- Elevation / radius / spacing / type-scale token systems; solid-fill primary
  CTAs; modal backdrop blur on an elevated surface; focus-glow ring; pill
  scrollbar. Dormant light-theme token set included (toggle not yet wired).
- Design spec by `fable` in `DESIGN_REVAMP.md`; implemented per its migration
  map. Verified via screenshots (dashboard + both modals).

### Features (2026-07-23)
- **News highlight** — headlines mentioning a held/watched ticker or company
  name get a gold left-rail + ticker chip; new **★ MINE** toggle filters the
  feed to only those.
- **Stock detail panel** — click any symbol (portfolio / watchlist / ticker
  tape) to open a modal with a price-history line chart (1D/1M/6M, inline SVG),
  day/52-week ranges, volume, and best-effort market cap / P/E / EPS /
  quarterly-earnings bars / next-earnings + dividend dates. Chart is the
  reliable core (unauthenticated Yahoo v8 chart); the extended fundamentals
  come from the brittle crumb-authed quoteSummary endpoint and degrade to an
  "unavailable" note when it's down.

### Fixes (2026-07-23)
Dev-mode (`npm run dev`) was showing a blank window with no prices/news — all
three causes were masked by production React in the packaged build, so earlier
packaged-app testing missed them:
- **Blank window:** the strict production CSP (`script-src 'self'`) blocked
  Vite's inline React-Refresh preamble, so React never mounted. A dev-only
  `transformIndexHtml` plugin relaxes `script-src` for the dev server; the
  packaged build keeps the strict policy.
- **No live data:** React 18 StrictMode's mount→cleanup→remount tripped a
  never-reset `initialized` latch in every store, dropping all IPC listeners.
  Cleanup now resets the latch so remount re-subscribes.
- **News never appeared:** stores only listened for pushes, but news re-polls
  every 5 min and the first push fires before the renderer subscribes. Added
  `quotes:current` / `news:current` / `market:current` snapshot getters; stores
  now pull current cache on init (also renders instantly from cache on launch).
- **Perpetual STALE badge:** `resyncScheduler` now diffs against the persisted
  cache too, purging orphaned quotes left by a previous run that were stuck
  `stale: true` and falsely tripping the global STALE indicator.

### Earlier post-launch (2026-07-21, commit `ea0ef67`)
- **Symbol search / autocomplete** — a `symbols:search` IPC backed by Yahoo's
  search endpoint; debounced dropdown searchable by ticker or company name,
  showing name + exchange, wired into the Add Holding and Watchlist forms.
- **Fix:** `addToWatchlist` now throws a clear "already in watchlist" error
  instead of silently no-op'ing (the root cause of a reported "can't add"
  symptom).
- Added `README.md`.

---

## 0.1.0 — Initial build (2026-07-21, commit `d109d44`)

First feature-complete build, developed in phases A–E (see `PROGRESS.md`).

- **Phase A** — Electron + Vite + React + TypeScript scaffold; system tray;
  hide-on-close (minimize to tray); auto-launch at login with a `--hidden`
  start; context-isolated preload bridge.
- **Phase B** — data layer: quotes (Yahoo v8 chart primary, v7 crumb secondary
  for pre/post enrichment, Stooq CSV fallback), news (5 verified RSS feeds via
  `rss-parser`), market-hours state machine, a market-hours-aware polling
  scheduler with `powerMonitor` sleep/resume handling, and a disk-backed cache.
- **Phase C** — portfolio & watchlist CRUD with validation/derivation (avg
  price ↔ amount invested), live P&L, per-currency (USD/INR) totals, and
  dynamic scheduler subscription to the tracked symbol set.
- **Phase D** — the full dashboard UI (ticker tape, market status bar,
  portfolio/watchlist tables, news feed, add/edit + settings modals, price
  cells) and four Zustand stores mirroring the main-process push channels.
- **Phase E** — packaging (`electron-builder`, Windows NSIS + ad-hoc-signed
  macOS dmg config), branded icons, keyboard shortcuts (`N`/`R`/`Esc`), and
  stale/empty-state polish. Produces `dist/Terminal Setup 0.1.0.exe`.

---

## Known limitations & possible next steps

See `PROGRESS.md` for the full list. Not yet done / open ideas:
- Light-theme toggle (tokens exist, no UI switch wired).
- Per-row sparklines, price alerts (→ tray notification), FX-combined grand
  total, portfolio sort/group by sector, news keyword search, CSV export,
  command palette (⌘K), a 52-week-position bar per row.
- Quotes come from Yahoo's unofficial endpoints; may need renewed workarounds
  if Yahoo changes behavior. macOS packaging is configured but not
  build-verified (Windows-only dev machine).
