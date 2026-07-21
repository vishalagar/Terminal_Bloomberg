# Progress — "Terminal" Personal Stock Desktop App

System design reference: [ARCHITECTURE.md](./ARCHITECTURE.md).

Created: 2026-07-21 15:55 IST · Last updated: 2026-07-21 17:54 IST

## Status

**All phases (A–E) complete and verified.** The app is feature-complete: live US/India quotes + news,
persisted portfolio with live P&L, a fully designed dark trading-terminal UI, and a real Windows
installer build. See the Log below for how each phase was verified. To run: `npm run dev` (dev) or
`npm run dist:win` (produces `dist\Terminal Setup 0.1.0.exe`; see Packaging note in ARCHITECTURE.md
for a one-time machine-cache workaround this Windows host needed).

## Tasks

### Done
- [x] 2026-07-21 — Requirements gathered (cross-platform incl. Mac, free data sources only).
- [x] 2026-07-21 — Architecture planned (Opus) and verified (Fable); see ARCHITECTURE.md.
- [x] 2026-07-21 — **Phase A** — Electron+Vite+React+TS scaffold; tray; hide-on-close window; `setLoginItemSettings` + `--hidden` start; preload skeleton.
- [x] 2026-07-21 — **Phase B** — `quotesService` (Yahoo chart primary + v7 crumb secondary + Stooq fallback), `newsService` (5 verified RSS feeds), `marketHours`, `scheduler` (cadence + `powerMonitor`), `cache`, `ipc.ts`. Verified against real network calls.
- [x] 2026-07-21 — **Phase C** — `portfolioStore` CRUD (holdings + watchlist), validation + derivation, live P&L, dynamic scheduler subscription, portfolio/watchlist IPC. Verified against real IPC + a real app restart.
- [x] 2026-07-21 — **Phase D** — `frontend-design` tokens/palette/layout, `AppShell`, `MarketStatusBar`, `TickerTape`, `PortfolioTable`, `WatchlistTable`, `NewsFeed`, `AddStockModal`, `SettingsPanel`, `PriceCell`, 4 Zustand stores. Verified against the real running app with screenshots.
- [x] 2026-07-21 — **Phase E** — Packaging (`electron-builder`, ad-hoc mac signing, real branded icons), polish (keyboard shortcuts, verified stale/empty states), real Windows installer build. See Log below.

## Issues

### Identified during planning (resolved in design, before code)
| # | Issue | Fix decided |
|---|---|---|
| 1 | Yahoo `v7/finance/quote` crumb auth is brittle | Use `v8/finance/chart` as primary instead |
| 2 | NSE India's own API is Akamai-protected, frequent 403s | Dropped as fallback; use Stooq CSV instead |
| 3 | Yahoo Finance RSS feeds mostly dead | Use MarketWatch/CNBC (US), ET/Livemint/Business Standard (India) |
| 4 | Unsigned Electron app often won't launch on Apple Silicon | Ad-hoc code signing in `electron-builder` mac config |
| 5 | Laptop sleep/lid-close can leave quotes stale | `powerMonitor` suspend/resume handling |
| 6 | Yahoo v8 chart `meta` has no `marketState`/pre-post fields | `marketPhase` computed independently; v7 crumb opportunistically enriches |
| 7 | Stooq CSV is behind a JS anti-bot challenge, `/q/l/` 404s | Implemented behind `QuoteProvider` anyway; harmless if unused |
| 8 | Every `moneycontrol.com` RSS feed frozen at 23 Apr 2024 server-side | Dropped Moneycontrol; Business Standard used instead |
| 9 | CNBC's `search.cnbc.com` RSS URL TLS-handshake-fails | Swapped to `cnbc.com/id/10000664/device/rss/rss.html` |

### Known limitations (personal tool — acceptable, revisit only if it starts to matter)
- Yahoo/Stooq are unofficial endpoints; may need renewed workarounds if either changes behavior.
- FX-normalized portfolio grand total (USD+INR combined) deferred — each currency subtotals independently, by design (ARCHITECTURE.md Portfolio Model).
- Base currency preference (Settings) is local-only (`localStorage`), reorders footer totals only, no FX conversion.
- Display font (`Bahnschrift`) is a Windows system font — degrades to `Arial Narrow`/`Segoe UI` on Mac/Linux; not visually verified there since this dev machine is Windows-only.
- Watchlist has no live-P&L push channel (by design, carries no P&L) — a watchlist add only appears once the store's own action re-fetches the list, unlike `portfolio:update`'s push-on-every-mutation.
- **Mac packaging** (dmg, ad-hoc signing, `.icns` generation) is configured and reviewed but not build-verified — this dev machine is Windows, and dmg targets require a macOS host. `identity: "-"` + `hardenedRuntime: false` are set per ARCHITECTURE.md's Apple Silicon requirement; first real verification will be the first actual mac build.
- **Auto-launch → packaged exe path**: `setLoginItemSettings` with no explicit `path` uses `process.execPath`, which is correct once packaged (confirmed by code review), but this wasn't verified by actually installing the NSIS build and toggling launch-at-login — deliberately not done, to avoid making persistent registry/Start Menu changes on the user's real machine during an automated pass. Recommended: toggle Settings → "Launch at login" once after a manual install to confirm it points at the installed `Terminal.exe`, not a dev binary.
- **Windows packaging host quirk**: building the NSIS installer on this machine needed a one-time manual cache workaround for `electron-builder`'s `winCodeSign` dependency (symlink-extraction fails without Developer Mode/admin, which this machine has neither). Fully documented, with the exact fix, in ARCHITECTURE.md's Packaging section. Not needed on a machine with Developer Mode on or CI runners (which typically have it).
- GUI interaction (tray icon clicks, tray menu items) verified by code review only, not scripted — Playwright can't easily drive the native tray icon.

## Post-launch fixes
- 2026-07-21 18:25 IST — **User report: "unable to add E2E stock in holdings or watchlist" + "news is also not fetching."** Investigation: (1) leftover test data from an earlier verification pass was cluttering the persisted portfolio, unrelated to this fix; (2) news was fetching fine in a clean retest; (3) real bug — `watchlist:add` silently deduped and returned the existing entry with zero feedback, so re-adding an already-watched symbol looked like a no-op; (4) no way to know if a typed symbol matched Yahoo's exact ticker convention before submitting. User explicitly asked for a searchable dropdown by symbol or company name.
  - **Built** `src/main/services/symbolsService.ts` — calls Yahoo's public search endpoint (`v1/finance/search`), filters to `quoteType === 'EQUITY'` and to exchange codes this app supports (`NSI`→NSE, `BSE`→BSE, `NMS`/`NYQ`/`NGM`/`NCM`/`ASE`/`PCX`/`BATS`→US), strips the `.NS`/`.BO` suffix via `quotesService.ts`'s (newly exported) `symbolFor`. Never throws — a failed lookup just yields no results.
  - Added `symbols:search` IPC handler (`ipc.ts`), `window.api.symbols.search` (`preload/index.ts`), `SymbolSearchResult` type (`shared/types.ts`).
  - Built `src/renderer/components/common/SymbolSearchInput.tsx` — 275ms-debounced autocomplete, arrow-key/Enter/Escape navigable dropdown, click-to-select, shows symbol + company name + exchange tag. Selecting a result fills both symbol and exchange. Wired into `AddStockModal.tsx` and `WatchlistTable.tsx`'s inline add form, replacing the plain symbol `<input>`; the exchange `<select>` stays alongside for manual entry (Yahoo's search won't have every obscure ticker).
  - Fixed the silent dedupe: `portfolioStore.ts`'s `addToWatchlist` now throws `"{SYMBOL} is already in your watchlist"` instead of quietly returning the existing entry — surfaces through the same catch/display path `WatchlistTable.tsx` already had for other validation errors, no renderer change needed.
  - **Verified live**: `npm run typecheck` and `npm run build` both clean. Installed `playwright-core` as a throwaway dev dep (removed after), drove the real app with `_electron`: typed "reliance" into the Add Holding modal's symbol field, got 4 real dropdown results (`RS`/US, `RELIANCE`/NSE, `RELINFRA`/NSE, `RELINFRA`/BSE) with exchange tags — screenshotted. Selected `RS`/US, confirmed both fields populated correctly, submitted, holding appeared in the portfolio table. Then added `AAPL` to the watchlist twice — second attempt now shows "AAPL is already in your watchlist" instead of doing nothing — screenshotted. Driver script and screenshots deleted afterward; `portfolio.json` confirmed back to `{ holdings: [], watchlist: [] }`.

## Log
- 2026-07-21 15:55 IST — Plan finalized, verified, and doc files created.
- 2026-07-21 16:08 IST — **Phase A**: electron-vite + React 18 + TS scaffold, tray, hide-on-close window, `--hidden` auto-launch skip-show. `npm run typecheck`/`build`/`dev` all verified clean.
- 2026-07-21 16:30 IST — **Phase B**: quotes (Yahoo v8 chart primary, v7 crumb secondary, Stooq fallback), news (5 RSS feeds via `rss-parser`), market-hours state machine, cadence scheduler, disk-backed cache. Verified live: real AAPL/RELIANCE/TATASTEEL prices, 90 real news items, persisted snapshot confirmed on disk.
- 2026-07-21 16:45 IST — **Phase C**: portfolio/watchlist CRUD, live P&L computation, dynamic scheduler resubscription. Found + fixed a bug where removed symbols stayed frozen in the quotes cache forever. Verified with real adds/removes and a full app restart (persistence + P&L recompute both confirmed).
- 2026-07-21 17:11 IST — **Phase D**: ran the `frontend-design` skill (warm olive-black "phosphor CRT" surfaces, amber/cyan/green/red functional color coding, `TickerTape` marquee, system fonts only). Built all dashboard components + 4 Zustand stores. Verified with a Playwright `_electron` driver script and real screenshots — live prices, PRE/POST badges, P&L coloring, modals, news feed all rendered correctly.
- 2026-07-21 17:54 IST — **Phase E built and verified — packaging, icons, and polish, all against the real app.**
  - **Icons**: rewrote `scripts/generate-placeholder-icons.js` to hand-draw (no canvas/sharp dep, same zero-dependency PNG/ICO encoding as Phase A) a bold amber "T" glyph with a cyan baseline accent on the app's `--bg-void` background, using the exact palette from `styles/tokens.css`. Produces `icon.png` (1024px master), `icon.ico` (multi-res 16/32/48/256), `tray-icon.png` (32px, confirmed legible at that size).
  - **Packaging**: filled in `electron-builder.yml` for real — Windows NSIS, mac dmg with **ad-hoc signing** (`identity: "-"`, `hardenedRuntime: false`, `gatekeeperAssess: false` — the previous `identity: null` would have skipped signing outright, defeating the Apple Silicon requirement). Added `npm run dist:win`/`dist:mac` scripts. **Actually ran** `electron-builder --win`: first attempt failed — NSIS icon-embedding needs `rcedit-x64.exe`, which ships inside the same `winCodeSign-2.6.0.7z` archive as mac codesigning tools, and that archive's `darwin/` symlinks can't extract on this Windows host without admin/Developer Mode (neither available, registry editing blocked by policy). Diagnosed by reading `app-builder-lib`'s win packager source and manually extracting the archive (`-x!darwin`) into electron-builder's cache dir once — after that, `electron-builder --win` completes clean, `EXIT=0`, producing `dist\Terminal Setup 0.1.0.exe` (79.6MB) + blockmap. Confirmed via `System.Drawing.Icon` extraction that both the installer wrapper and the installed `Terminal.exe` itself now carry the real "T" icon (not Electron's default). Full workaround documented in ARCHITECTURE.md.
  - **Polish verified live** (Playwright `_electron`, reinstalled as a throwaway dev dep and removed after): empty state (0 holdings, 0 watchlist) renders real copy, not blank — screenshotted. Added `n` (open Add Holding) and `r` (refresh-now) keyboard shortcuts to `AppShell`, guarded against firing while typing/modal-open/modifier-held; both confirmed working via real `keyboard.press()` calls, `Escape` already closed modals from Phase D. **Forced a real stale-data failure** to verify `PriceCell`'s stale styling isn't just code that compiles: pointed the Yahoo chart URL at an invalid host, rebuilt, relaunched with a holding already cached from a prior good fetch — screenshot confirms the dimmed price/badge + stale dot + amber "STALE" status-bar indicator all engage correctly; reverted the URL, rebuilt, relaunched — confirms it goes back to bright "LIVE" with a fresh price. `npm run typecheck` and `npm run build` pass clean throughout; final `electron.exe .` smoke run showed `[scheduler] quotes: 2/2 ok` and `90` news items with no runtime errors. All test holdings/cache data removed afterward — `portfolio.json` confirmed back to empty.
