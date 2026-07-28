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

### Fixed (2026-07-28)
- **ETF search gap** — BATS/Cboe-listed ETFs (e.g. `WQTM`) never showed up in
  symbol search. Root cause: the US-exchange whitelist checked for a code
  `'BATS'` that Yahoo's search endpoint never actually returns — the real
  code is `'BTS'`. Fixed the whitelist (also added `'PNK'` for OTC).

### Features — Portfolio Performance (2026-07-28)
- **New PERFORMANCE tab** — a portfolio value-over-time chart (preset ranges
  1M–MAX, plus a custom "from a particular date" range) with a full stats
  panel: time-weighted return %, value change, P&L over range, best/worst
  day, max drawdown, annualized volatility, CAGR, and per-holding
  contributors. Drag-selecting a section of the chart recomputes every stat
  for just that sub-range.
- This is an **approximate reconstruction**, not a transaction ledger — there's
  no persisted daily portfolio-value history anywhere and no reliable
  purchase-date data, so it multiplies each holding's *current* quantity by
  historical closes, counting a holding only from the date it was added. A
  disclaimer under the chart says so. See `ARCHITECTURE.md`'s "Portfolio
  Performance" section for the full accuracy tradeoffs.
- Chart rendering is a new shared `common/LineChart` component, generalized
  from the Stock Detail modal's original inline chart (no new dependency —
  still hand-rolled SVG).

### UI — Size correction + responsive tiers (2026-07-28)
The spacious pass below overshot: 44px controls, 56px table rows and 24px
gutters meant a full dashboard no longer fit on a 1366×768 or 1440×900 laptop.
Retuned down to a middle tier, and made the app genuinely responsive.
- Sizes retuned: body font 14→13px, controls 44→36px, small controls 36→30px,
  table rows 56→40px, table headers 48→34px, top bar 60→48px, card headers
  64→52px, page gutters/card gaps 24→16px, hero KPI values 40→30px, news
  sidebar 420→300–360px, radii one step tighter. Still roughly double the
  original CRT sizes — the clickability fix stays, the bloat goes.
- **Responsive for the first time.** Everything sizes off tokens, so two media
  queries rescale the whole app with no per-component rules: `≤900px tall or
  ≤1500px wide` (e.g. 1440×900) drops to 32px controls / 36px rows / 44px bar,
  and `≤800px tall` (e.g. 1366×768) to 12px body / 30px controls / 32px rows /
  40px bar. Chart heights scale with it too.
- Tokenized the hardcoded values that had been bypassing the size tier and
  were most of the actual bloat: news items and Settings rows pinned at 76px
  min-height, the Calls regime banner at 80px, modal/card headers at 64px,
  96px empty-state padding, 20–24px table cell padding, and fixed 300/340px
  chart heights.

### UI — Spacious redesign (2026-07-28)
A second, more aggressive pass on top of the Clean Desk revamp — this one
targets control size and layout density rather than color/theme (buttons,
inputs, and tabs were still 1–6px padding / 9–12px font everywhere; the
worst offenders were the Portfolio/Watchlist row-action buttons at effectively
~16px tall, and Modal's 22×22px close button).
- New control-size tier: 44px default control height, 36px small (row
  actions, filter pills), 52px large (primary modal CTAs), 44×44px icon
  buttons. Nothing interactive renders smaller than that except one
  documented exception (the Import Screenshot thumbnail-remove button, which
  sits on a 120px thumbnail).
- Type scale retuned upward (14px default body/control font, was 12px);
  radii softened one step; new shared `styles/controls.module.css` primitives
  (`.btn`, `.input`, `.select`, `.pill`, `.card`, …) consumed via CSS-Modules
  `composes:` everywhere, replacing ~8 near-duplicate hand-rolled button styles.
- Dashboard is now a **scrolling page** instead of a fixed-100vh 3-way split
  — the actual reason everything used to be cramped. A new hero KPI row
  (total value, day change, P&L, position count) sits above the portfolio/
  watchlist/news grid; the News card is sticky so it stays visible while the
  left column scrolls.
- Modals gained a `size` (sm/md/lg) prop and scroll internally (header/footer
  pinned) instead of the whole panel growing past the viewport.
- Tables (Portfolio/Watchlist/Calls) deliberately kept as `<table>`, not
  card-rows — the density complaint was about control/row size, not layout
  type; row height went from ~28px to 56px (44px for compact lists).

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
