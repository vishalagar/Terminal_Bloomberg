# Architecture — "Terminal" Personal Stock Desktop App

Reference doc. For task status/issues see [PROGRESS.md](./PROGRESS.md). Full planning history: `C:\Users\Vishal\.claude\plans\staged-snuggling-wand.md`.

Last updated: 2026-07-21 17:54 IST

## Goal

Personal, Bloomberg-Terminal-styled desktop app. Auto-starts at login on Windows + Mac, runs in the system tray, shows live US + India (NSE/BSE) stock prices (incl. pre/post-market) and news, and tracks a user-entered portfolio (ticker, quantity, avg price/amount invested) with live P&L. Free/public data sources only, no paid API keys.

## Stack

| Concern | Choice |
|---|---|
| Shell | Electron |
| Build | Vite + `electron-vite` |
| UI | React 18 + TypeScript |
| Styling | CSS Modules (Vite built-in, no extra deps) + a hand-rolled token system in `styles/tokens.css` |
| State | Zustand |
| HTTP | Node built-in `fetch`, main process only |
| RSS | `rss-parser` |
| Persistence | `electron-store` (JSON, `app.getPath('userData')`) |
| Auto-launch | `app.setLoginItemSettings` (+ `auto-launch` pkg fallback) |
| Packaging | `electron-builder` (NSIS Win, dmg Mac, ad-hoc signed) |
| Code formatting | Prettier (config in `.prettierrc.json`; `npm run format`) |

Electron chosen over Tauri/native because it's the only option covering cross-platform + auto-launch + tray + fully custom dense UI from one easy-to-read codebase.

**Rule:** all network I/O (quotes, news) happens in the main process only — avoids CORS, centralizes rate-limiting. Renderer talks to main via `contextBridge` IPC (`contextIsolation: true`, `nodeIntegration: false`).

## Project Structure

```
src/
├── main/
│   ├── index.ts            # lifecycle, window+tray+auto-launch bootstrap
│   ├── window.ts            # BrowserWindow, hide-on-close
│   ├── tray.ts               # tray menu
│   ├── autolaunch.ts         # setLoginItemSettings
│   ├── ipc.ts                 # ipcMain handlers
│   ├── services/
│   │   ├── quotesService.ts  # Yahoo fetch/normalize/backoff
│   │   ├── newsService.ts    # RSS fetch/parse/dedupe
│   │   ├── marketHours.ts    # US/IST session state
│   │   ├── scheduler.ts      # market-hours-aware polling + powerMonitor
│   │   └── cache.ts          # in-memory + last-good snapshot
│   └── store/portfolioStore.ts
├── preload/index.ts
├── renderer/
│   ├── App.tsx
│   ├── stores/                # quotes, news, portfolio, market
│   ├── components/            # layout, portfolio, watchlist, news, market, common
│   └── styles/                # design tokens (Phase D)
└── shared/types.ts            # Quote, NewsItem, Holding, MarketSession
```

## Auto-Launch

- `setLoginItemSettings({ openAtLogin: true, openAsHidden: true, args: ['--hidden'] })`.
- `--hidden` flag on startup → skip window, go straight to tray.
- `window.on('close')` → hide, not quit, unless tray "Quit" sets an `isQuitting` flag.
- **Apple Silicon:** unsigned apps often won't launch at all on M-series. `electron-builder` mac config needs ad-hoc signing (`identity: "-"`, `hardenedRuntime: false`); document `xattr -cr` / "Open Anyway" for first run.

## Data Layer

**Quotes** — Yahoo Finance unofficial endpoints (only free source with US + India pre/post-market coverage). `QuoteProvider` interface in `quotesService.ts` keeps all three swappable:
- Primary: `v8/finance/chart/{symbol}?interval=1m&range=1d&includePrePost=true`, per-symbol via `Promise.all`. Unauthenticated, stable. Its `meta` has no `marketState`/pre-post fields — `marketPhase` is computed independently by `marketHours.ts`, never trusted from upstream.
- Opportunistic secondary: batched `v7/finance/quote?symbols=...`, crumb-authenticated (`fc.yahoo.com` cookie → `v1/test/getcrumb`). This handshake worked in Phase B testing and enriches quotes with `marketState`/pre/post prices when it succeeds — still wrapped so any failure just skips enrichment.
- Fallback if Yahoo blocks entirely: Stooq CSV, behind the same interface. As of Phase B, Stooq's site is behind a JS proof-of-work anti-bot challenge and its real-time `/q/l/` path 404s outright — implemented per spec but effectively unreachable right now; only matters if Yahoo goes down entirely, and failures degrade to cached-stale gracefully. (NSE India's own API rejected as fallback — Akamai-protected, frequent 403s.)
- Tickers: US bare symbol, NSE `.NS`, BSE `.BO`. Undocumented API — personal/non-commercial use only.

**News** — RSS via `rss-parser`'s `parseString`, fed by our own `fetch` + browser UA (its `parseURL` got 403s from CDNs a manual UA sailed through):
- US: MarketWatch Top Stories, CNBC Finance (`cnbc.com/id/10000664/device/rss/rss.html` — the `search.cnbc.com` RSS URL TLS-fails).
- India: Economic Times Markets, Livemint Markets, Business Standard Markets. Moneycontrol dropped — every feed on their domain parses fine but is frozen at 23 Apr 2024 server-side (see PROGRESS.md).
- Normalize to `NewsItem { title, link, source, pubDate, region }`, dedupe by link, sort by date, cap 20/feed.

**Scheduler** — `marketHours.ts` computes session via `Intl.DateTimeFormat` (`America/New_York` / `Asia/Kolkata`):
- US: pre 04:00–09:30 ET, regular 09:30–16:00, post 16:00–20:00.
- India: pre-open 09:00–09:15 IST, regular 09:15–15:30 (no post session).
- Cadence: regular → 15–20s, pre/post → 30–60s, all closed → 5–15min. News every 5min.
- Cache last-good snapshot to disk; per-symbol failures don't poison the batch; UI shows stale indicator, never crashes.
- `powerMonitor` `suspend`/`resume` events → force refresh + re-arm timers after sleep/lid-close.

**IPC:** push `quotes:update` `news:update` `market:update` `portfolio:update`; invoke `portfolio:add/edit/remove/list` `watchlist:add/remove/list` `quotes:refreshNow` `autolaunch:get/set` `shell:openExternal` `symbols:search`. (`autolaunch:get/set` and `shell:openExternal` were added in Phase D — Phase A/B/C never needed to expose them to the renderer; `window.ts`'s existing `setWindowOpenHandler` only covers `window.open`/`target=_blank`, not the plain `<a>` tags News Feed uses. `symbols:search` was added post-launch, see PROGRESS.md.)

**Symbol search** (post-launch addition) — `symbolsService.ts` calls Yahoo's `v1/finance/search` endpoint so the Add Holding/Watchlist forms can offer a searchable dropdown (by symbol or company name) instead of requiring the user to guess the exact ticker convention. Filters to `quoteType === 'EQUITY'` and to the exchange codes this app supports (Yahoo's search response uses a different code space than the chart endpoint's `.NS`/`.BO` suffixes — `NSI`→NSE, `BSE`→BSE, a fixed set of US venue codes→US); everything else is dropped. `SymbolSearchInput.tsx` (renderer `common/`) debounces input, renders a keyboard-navigable dropdown, and fills both symbol and exchange on selection — the underlying exchange `<select>` is kept alongside for manual entry, since Yahoo's search won't have every obscure ticker.

**Trade Calls Engine** (Phase F post-launch, 2026-07-23) — advisory F&O signals for Indian instruments. Data source: Yahoo v8 `chart` endpoint daily OHLCV (`range=1d, interval=1d`), bounded concurrency (5 symbols in-flight), persisted via `electron-store` at `calls.json`. Pure-indicator modules (`src/main/calls/ta.ts`): SMA, EMA, RSI-Wilder, ATR-Wilder, ADX(14), Supertrend. Universe (`universe.ts`): NIFTY, BANKNIFTY, and ~32 popular F&O stocks (RELIANCE, HDFCBANK, ICICIBANK, TCS, INFY, SBIN, etc.). Three strategies:
  - **ORB-Daily** (`orb.ts`) — indices only. Prior-day range stands in for the opening range; a 10-day volume filter substitutes intraday volume (Yahoo daily OHLCV carries no usable intraday index volume). Every call is flagged `isProxy: true`.
  - **RSI2-Dip** (`rsi2.ts`) — stocks, long-only. RSI(2) < 10, Close > SMA(200), two consecutive down closes; stop 2.5×ATR; exit on close above SMA(5). Mean-reversion confirmation.
  - **EMA-Trend** (`emaTrend.ts`) — indices + stocks, two-sided. EMA(20)/EMA(50) cross confirmed by ADX ≥ 22; initial stop 2×ATR, trailing Supertrend(10,3) that never loosens.
  - Shared **regime engine** (`regime.ts`): VIX regime (LOW/NORMAL/HIGH/PANIC, from live quotes), NIFTY ADX(14) trend regime with hysteresis (TRENDING ≥ 25, revert < 20), FII bias hardcoded NEUTRAL. Gates: PANIC → ORB & RSI2 off; VIX < 12 → ORB off.

Entry price = the daily CLOSE of the session that met the condition (not a fabricated next-open); stop and target are frozen at signal time; live `currentPrice` streamed from the quotes pipeline; deterministic 0–10 confidence score (HIGH/MED/LOW); status WATCH/ACTIVE/TRIGGERED. Orchestrator: `src/main/services/callsService.ts` fetches daily histories (Yahoo via `src/main/calls/candles.ts`), computes regime, generates calls, and persists state. Market-hours-aware poll loop: 5min during active trading hours, 30min when all markets closed. ADX hysteresis state survives app restart via `calls.json`. **IPC:** push `calls:update`; invoke `calls:current`, `calls:refreshNow`.

## Portfolio Model

```
Holding { id, symbol, exchange: NSE|BSE|US, yahooSymbol,
  quantity, avgBuyPrice?, amountInvested?, purchaseDate?, note?, createdAt, updatedAt }
```
- Needs quantity + one of {avgBuyPrice, amountInvested}; derives the other.
- Live-derived: `positionValue`, `unrealizedPnL`, `pnlPercent`, `dayChange`.
- Persisted at `userData/portfolio.json`; add/remove updates scheduler's symbol subscriptions.
- Native currency per row (USD/INR) + per-currency subtotals; FX-normalized grand total is a later nice-to-have.
- Watchlist: same file, symbol-only list, no quantity, feeds same poller.
- **No duplicate symbol+exchange rows, ever**: `portfolioStore.add` looks up the existing holding by
  `yahooSymbol` first; if found, it folds the new quantity/cost into it (weighted-average `avgBuyPrice`)
  and returns `{ merged: true }` instead of creating a second row. Applies uniformly to the Add Holding
  form, screenshot import, and the Telegram bot's `/add`.

## UI Screens

No routing, three top-level views (DASHBOARD / PERFORMANCE / CALLS) switched via `MarketStatusBar`'s
tabs. Built in Phase D via the `frontend-design` skill, modernized 2026-07-23 (the "Clean Desk" revamp
— see `DESIGN_REVAMP.md`), then resized twice on 2026-07-28: a "spacious" pass that fixed genuinely
unclickable controls but overshot, and a corrective pass that settled on the current tier. Same
palette/accent system as Clean Desk throughout — both passes were about *size*, not color.

**Sizing (2026-07-28, second pass — current).** The Clean Desk revamp never touched control size:
`tokens.css`'s scales were defined but referenced nowhere, so every button/input/tab hardcoded 1–6px
padding and 9–12px fonts (worst offenders: `.rowButton` at `1px 6px`, `Modal`'s close button at
22×22px). The spacious pass overcorrected to a 44px/14px tier, which pushed a full dashboard past the
fold on a 1366×768 or 1440×900 laptop. The tier that shipped sits between the two:

| | CRT original | spacious (overshot) | current |
|---|---|---|---|
| `--text-base` | 12px | 14px | **13px** |
| `--control-h` | ~20px | 44px | **36px** |
| `--control-h-sm` | ~16px | 36px | **30px** |
| `--row-h` | ~28px | 56px | **40px** |
| `--head-h` | 44px | 60px | **48px** |
| `--gutter-app` | 12px | 24px | **16px** |

- **Every size in the app resolves through a token**, which is what makes the app *viewport-responsive*
  without a single per-component media query: two `@media` blocks at the bottom of `tokens.css`
  redefine the tier wholesale. `(max-height: 900px), (max-width: 1500px)` → controls 32px, rows 36px,
  bar 44px, gutter 12px; `(max-height: 800px)` → body 12px, controls 30px, rows 32px, bar 40px, gutter
  8px. The breakpoints are height-first (this is a vertically-stacked dashboard) and sit at 900/800px
  rather than 900/768px because ~85px of OS + window chrome comes off the panel's advertised height.
- Floor: nothing interactive renders below `--control-h-sm` (30px, 26px in the smallest tier) or
  `--text-sm`, with one documented exception (`ImportScreenshotModal`'s thumbnail-remove button, 32px,
  since it floats over a thumbnail rather than being a standalone control).
- Chart heights are tokens too (`--chart-h`, `--chart-h-lg`), passed as CSS strings to `LineChart`'s
  `height` prop rather than numbers — the SVG is `preserveAspectRatio="none"` over a fixed 640×240
  viewBox, so its rendered height is pure CSS and rescales with the viewport tier for free.
- New `styles/controls.module.css` — shared `.btn`/`.btnPrimary`/`.iconBtn`/`.input`/`.select`/`.pill`/
  `.card`/`.cardHeader` primitives, consumed via CSS-Modules `composes:` from every component's own
  `.module.css` (all `components/*` subfolders sit one level under `components/`, so the relative
  import path — `../../styles/controls.module.css` — is uniform everywhere). This is the other half of
  what makes a global retune a token-only edit.
- `AppShell` stopped dividing a fixed 100vh three ways (`.main` grid + `.left` grid) and became a
  **scrolling page** (`.scrollArea` → centered `.page`, `max-width: 1560px`) with intrinsically-sized
  cards — the structural reason everything used to be cramped. A hero KPI row (`StatTile`s off
  `portfolioStore`'s `totals`) sits above the portfolio/watchlist/news grid; News is `position: sticky`
  in its own column (300–360px) so it stays visible while the left column scrolls. Collapses to one
  column under 1080px.
- Modals take a `size?: 'sm'|'md'|'lg'` prop (`--modal-w-*` tokens) instead of each hardcoding its own
  min-width, and their body scrolls internally (header/footer stay pinned) rather than the whole panel
  growing past the viewport.
- Portfolio/Watchlist/Calls tables keep `<table>` (not card-rows) — deliberately: sortable multi-column
  numeric comparison is the point, and the density complaint was a row-height/control-size problem, not
  a layout-type problem.
- The scrolling `TickerTape` marquee from the original revamp was removed post-launch — the Portfolio
  Table's market filter (below) and the hero row cover the same "what am I holding" glance without a
  second animated element.

1. Market Status Bar — `--head-h` (48px, 40px on small laptops), US + NSE/BSE session badges, ET/IST clocks, live/stale indicator, refresh + settings (icon-only) entry points, and the three view tabs.
2. Portfolio Table — price, day change, value, P&L, sortable, per-currency (USD/INR) footer totals. ALL/US/INDIA pill filter (INDIA = NSE+BSE combined) narrows both the rows and the footer subtotals — filtering is client-side over the same `holdings` the store already has, no new IPC.
3. Watchlist Table — same price cells, no P&L, own inline add-symbol form.
4. News Feed — region filter (All/US/India) + a **★ MINE** toggle; headlines mentioning a held/watched ticker or company name are highlighted (amber rail + chip). Opens externally via `shell:openExternal`.
5. Add/Edit Stock modal — symbol+exchange (immutable once created), qty, avg price/amount toggle, optional date/note; only basic required-field checks client-side, main's `portfolioStore.ts` validation errors surface verbatim.
6. Import Screenshot modal — up to 10 portfolio screenshots at once (thumbnail grid, drag/click/paste all append), each parsed independently via `aiService.ts`'s OpenAI vision call (`Promise.allSettled` — one bad screenshot doesn't block the rest) into a single editable review table before bulk-adding. Rows that match an existing holding or an earlier row in the same batch (same symbol+exchange) show a live "will merge, not duplicate" notice, since `portfolioStore.add` folds duplicates together rather than creating a second row (see Portfolio Model above).
7. Settings modal — launch-at-login toggle, refresh-now, preferred-currency (local-only via `localStorage`, orders the footer totals — no FX conversion, per Portfolio Model above), OpenAI API key, Telegram bot config (see Telegram Bot section below).
8. Stock Detail modal — click any symbol (portfolio/watchlist) → `stock:detail` (`stockDetailService.ts`): price-history chart (1D/1M/6M, via the shared `common/LineChart` — see Portfolio Performance below) + day/52-week ranges/volume from the v8 chart endpoint (reliable), plus best-effort market cap / P/E / EPS / quarterly-earnings bars / next-earnings + dividend dates from the crumb-authed v10 `quoteSummary` (brittle — degrades to an "unavailable" note, chart still renders).
9. Performance View — top-level tab (see Portfolio Performance section below).
10. Calls View — top-level tab (toggle via `C` key or click MarketStatusBar tab). Dense 10-column table: Instrument, Strategy badge, Side, Status, Entry, Stop, Target, Current/Δ, R:R, Confidence. Click-to-expand rows show strategy rationale (entry condition, confirmation checks) and a CSS range visual (entry→stop→target as colored zones, live-price marker). Regime banner at top with ambient pulse-speed dot whose animation speed encodes VIX regime (PANIC→fast, NORMAL→slow). Pill filters (Strategy / Side / Instrument Type) for sorting. Always-visible "advisory only" disclaimer. Loading skeleton, empty state, and stale-data indicators.

Shared `common/PriceCell` (color, sign, PRE/POST badge, stale dimming) used in both tables, and
`common/LineChart` (hand-rolled SVG, hover tooltip, drag-to-select a sub-range with a delta label — no
charting library) used by both the Stock Detail modal and Performance View. Keyboard shortcuts: `N` opens
Add Holding, `R` refreshes now, `C` toggles CALLS, `P` toggles PERFORMANCE, `Escape` closes whichever
modal is open (ignored while typing in a field, a modal is already open, or a modifier key is held, so
OS/browser shortcuts stay intact).

## Portfolio Performance

`services/portfolioHistoryService.ts` (main process) + `PerformanceView.tsx` (renderer, `PERFORMANCE`
tab) chart total portfolio value over a user-picked date range with a stats panel. Request/response only
(`portfolio:history` IPC handle, no push channel) — unlike quotes/calls, a historical curve for a
user-chosen range has no live aspect beyond one optional trailing live point.

**This is an approximation, not a transaction ledger — surfaced as a disclaimer under the chart.** There
is no persisted daily portfolio-value snapshot anywhere in this app, and `Holding.purchaseDate` is an
unvalidated, often-blank optional field (screenshot-imported holdings don't even have it). So the series
reconstructs "what would this exact portfolio (current quantities) have been worth on each past date,"
counting a holding only from its `createdAt` onward (never `purchaseDate`) — not a true account of
quantity changes over time.

- **Data**: reuses `calls/candles.ts`'s `fetchAllDaily` (bounded-concurrency worker pool, already built
  for the Calls engine) rather than a new fetcher. Yahoo's chart endpoint only takes canned range
  strings, not explicit date bounds, so the service picks the smallest canned range covering the
  request and trims to the exact window after fetching (keeping one earlier bar per symbol to seed
  forward-fill). A 20h in-memory cache (keyed on range+symbol-set) avoids re-fetching on every preset
  click.
- **Currency**: USD and INR holdings are never combined into one series (same no-FX policy as the
  Portfolio Model) — up to two independent `PortfolioCurrencySeries`, each with its own date grid (US
  and India have different trading calendars).
- **Stats** (`shared/performanceMath.ts`, pure, shared by main and renderer): a Modified-Dietz-style
  flow adjustment nets out "money added" from "actual return" — adding a holding shows up in the naive
  "Value change" tile but does NOT spike the headline time-weighted `returnPercent`. Also: max drawdown
  (computed on the return index, not raw value, so a new holding can't manufacture a fake drawdown),
  best/worst day, annualized volatility, CAGR (≥180-day ranges only), and per-holding contributors.
  Deliberately excluded for lack of a data source: Sharpe/Sortino (no risk-free rate), beta (no
  benchmark), dividends, realized P&L.
- **Chart**: `common/LineChart.tsx`, generalized from the Stock Detail modal's original inline chart.
  Drag-selecting a sub-range recomputes every stat via the exact same `performanceMath` functions used
  for the full range, so the numbers can never drift between the two.

## Telegram Bot

`services/telegramService.ts` long-polls the Bot API (`getUpdates`/`sendMessage`, raw `fetch`,
no SDK — same convention as `aiService.ts`'s OpenAI call) from inside the main process. It only
runs while this app is running — no separate server, no webhook, no inbound port.

- **Alerts**: subscribes to `callsService.ts`'s `callsEvents`; on a genuinely new F&O call it
  sends a message with the full rationale. Dedup key is `strategy|yahooSymbol|side|entry`, **not**

## Telegram Bot

`services/telegramService.ts` long-polls the Bot API (`getUpdates`/`sendMessage`, raw `fetch`,
no SDK — same convention as `aiService.ts`'s OpenAI call) from inside the main process. It only
runs while this app is running — no separate server, no webhook, no inbound port.

- **Alerts**: subscribes to `callsService.ts`'s `callsEvents`; on a genuinely new F&O call it
  sends a message with the full rationale. Dedup key is `strategy|yahooSymbol|side|entry`, **not**
  `call.id` (`id` embeds the recompute timestamp and would churn every poll). A `bootstrapped` flag
  in `telegramStore.ts` absorbs the cached last-good snapshot `callsService` re-emits on launch
  without alerting, so restarting the app doesn't blast every existing call.
- **Commands**: `/portfolio`, `/calls [n]`, `/status`, `/add <SYMBOL> <NSE|BSE|US> <QTY> <AVG_PRICE>`,
  `/remove <id|SYMBOL>` — mutations call `portfolioStore.ts` directly (same functions the renderer's
  IPC handlers use) and emit `portfolio:changed`, which `ipc.ts` wires to the same
  `resyncScheduler()` + `broadcastPortfolio()` a renderer-driven mutation gets.
- **Access control**: locked to a single paired chat (`settingsStore.ts`'s `telegramChatId`),
  claimed via a one-time `/start <code>` pairing code (`telegramStore.ts`) rather than "first chat
  to message us wins". Any other chat is silently dropped — no reply, no error.
- **Settings**: bot token / enabled toggle live in `settingsStore.ts`'s `settings.json`, same
  plaintext-local trust model as `openaiApiKey`. Configured from the Settings modal (token, enable,
  live status, TEST, UNLINK).
- **Limitation (by design)**: alerts and commands only work while the app process is running —
  closing the app or sleeping the machine means no alerts and no bot responses until it's running
  again. See `tasks/plan-telegram-bot.md` for the full design and `tasks/telegram-bot-overview.md`
  for a plain-language explanation of this tradeoff.

## Packaging (Phase E)

`electron-builder.yml`: Windows NSIS (`win.icon: resources/icon.ico`), mac dmg with **ad-hoc signing**
(`identity: "-"`, `hardenedRuntime: false`, `gatekeeperAssess: false` — not `identity: null`, which
skips signing outright and leaves an Apple-Silicon build that won't launch at all per the Auto-Launch
section above), Linux AppImage. `resources/icon.png` (1024px master), `icon.ico` (multi-res 16-256),
and `tray-icon.png` (32px) are generated by `scripts/generate-placeholder-icons.js` — an amber "T"
glyph with a cyan baseline accent on the app's dark void background, hand-encoded PNG/ICO (no
canvas/sharp dependency), matching Phase A's zero-dependency approach. electron-builder auto-converts
`icon.png` to `.icns` for mac via its bundled `app-builder` tool — no separate `.icns` file needed.

**Known Windows-host quirk**: `electron-builder`'s NSIS build needs `rcedit-x64.exe` to embed the exe
icon, which ships inside the same `winCodeSign-2.6.0.7z` archive as mac codesigning tools (historical
packaging choice upstream) — that archive contains symlinks under `darwin/`, and extracting it fails
on Windows without Developer Mode or admin rights (`Cannot create symbolic link`). Fix: extract the
archive once with the `darwin/` subtree excluded (`7za x winCodeSign-2.6.0.7z -o<dir> -x!darwin`) into
`%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0\` — electron-builder then finds it
pre-extracted and skips the download/extract step entirely. Not a project-file change (lives in a
machine-local cache dir), so it's documented here and in PROGRESS.md rather than encoded in
`electron-builder.yml`.

## Phases

A: shell/tray/auto-launch → B: data layer → C: portfolio persistence → D: UI (`frontend-design` skill)
→ E: polish/packaging. All phases complete — see PROGRESS.md for verification detail on each.
