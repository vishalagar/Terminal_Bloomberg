# Session State — Terminal Bloomberg Trade Calls Feature & Code Style Normalization

**Date:** 2026-07-23  
**Status:** Feature complete, verified, documented; code style normalized  
**Version bump:** 0.1.0 → 0.2.0

## What was done

### Trade Calls advisory F&O engine

Implemented a full algorithmic advisory trade-signal generator for Indian F&O instruments (NIFTY, BANKNIFTY, ~32 single stocks). Three strategies adapted from prior intraday-bot patterns, now running on daily Yahoo data:

1. **ORB-Daily** — Opening-Range Breakout daily proxy for indices only; uses prior-day range and a 10-day volume filter (intraday index volume unavailable from Yahoo daily data); every call tagged `isProxy: true`.

2. **RSI2-Dip** — Long-only mean-reversion on individual stocks; triggered when RSI(2) < 10 with Close > SMA(200) and two consecutive down closes; stop 2.5×ATR, exit on close above SMA(5).

3. **EMA-Trend** — Two-sided trend-follow for indices and stocks; EMA(20)/EMA(50) cross confirmed by ADX ≥ 22; initial stop 2×ATR, trailing Supertrend(10,3) that never loosens.

**Shared regime engine:** VIX regime (LOW/NORMAL/HIGH/PANIC derived from live quotes), NIFTY ADX(14) trend with hysteresis (TRENDING ≥ 25, revert < 20), FII bias hardcoded NEUTRAL. Gates: PANIC → ORB & RSI2 off; VIX < 12 → ORB off.

**Architecture:**
- **Main process:** `src/main/calls/ta.ts` (pure indicators: SMA, EMA, RSI-Wilder, ATR-Wilder, ADX, Supertrend), `universe.ts` (F&O list), `candles.ts` (Yahoo daily OHLCV fetch with bounded concurrency), `regime.ts` (regime engine), `strategies/{shared,orb,rsi2,emaTrend,index}.ts`, `src/main/services/callsService.ts` (orchestrator).
- **Shared types:** new in `src/shared/types.ts` (TradeCall, RegimeContext, CallsUpdatePayload, enums).
- **Preload/IPC:** new `calls` bridge; channels `calls:update` (push), `calls:current`/`calls:refreshNow` (pull/action).
- **Renderer:** `src/renderer/stores/callsStore.ts`, `src/renderer/components/calls/{CallsView,CallsTable}.tsx`, `CallsView.module.css`; nav tabs in `MarketStatusBar.tsx`/`AppShell.tsx`.
- **Persistence:** `electron-store` at `calls.json` — ADX hysteresis state survives app restart.
- **Poll cadence:** 5min during active market hours, 30min when all closed; daily history refetched when >20h old.

**Each trade call includes:**
- Entry price = the daily close of the session that met the condition (not a fabricated next-open)
- Frozen stop and profit target
- Live currentPrice from the quotes pipeline
- Deterministic 0–10 confidence score → HIGH/MED/LOW
- Status: WATCH / ACTIVE / TRIGGERED

**UI (Renderer):**
- Top-level CALLS view alongside DASHBOARD (tab in MarketStatusBar, `C` key to toggle)
- Dense 10-column table: Instrument, Strategy badge, Side, Status, Entry, Stop, Target, Current/Δ, R:R, Confidence
- Click-to-expand rows → strategy rationale (entry condition, confirmation checks) + CSS range visual (entry→stop→target colored zones, live-price marker)
- Regime banner at top with ambient pulse-speed dot (animation speed encodes VIX regime: PANIC fast, NORMAL slow, etc.)
- Pill filters (Strategy / Side / Instrument Type) to sort/filter
- Always-visible "advisory only" disclaimer
- Loading skeleton, empty state, stale-data indicators

### Verification

✓ `npm run typecheck` clean  
✓ `npm run build` clean  
✓ Real Yahoo NSE daily data tested: RSI(14) matched reference values (~70.5), NIFTY/VIX histories fetched correctly  
✓ Regime engine computed correctly (current: NORMAL VIX, TRENDING NIFTY ADX)  
✓ Real EMA-Trend and RSI2 calls generated on live data and sorted correctly  
✓ Confidence scoring deterministic (0–10 range)

### Code style normalization

Added Prettier configuration for consistent code formatting across the codebase:
- `.prettierrc.json` with standardized settings: `singleQuote: true`, `semi: false`, `trailingComma: "none"`, `printWidth: 120`
- `.prettierignore` to exclude non-code files
- `prettier@3.9.6` added as devDependency
- `npm run format` script added for one-command formatting

This resolves the earlier code-style drift between modules implemented at different times and unifies the entire codebase to the project's format standard.

### Documentation

- **README.md** — Added Trade Calls to features list + new "Trade Calls (Advisory Signals)" section describing the CALLS view, three strategies, and disclaimer
- **ARCHITECTURE.md** — Added "Trade Calls Engine" subsection to Data Layer (data sources, indicators, strategies, regime, orchestrator, persistence, IPC) + added CALLS view entry to UI Screens section + updated keyboard shortcuts list
- **PROGRESS.md** — Added 2026-07-23 post-launch entry summarizing feature, architecture, and verification results
- **CHANGELOG.md** — Added [0.2.0] - 2026-07-23 section with Trade Calls feature details (newest-first changelog format)
- **tasks/state.md** — Created this session file with status, what was built, what's next, and known issues

## What's next (optional / future features)

1. **Historical tracking:** Wire `status: TRIGGERED` calls to a post-close check for target-hit or stop-touched; log outcomes to enable future backtesting and win-rate dashboard.

2. **Live price ticker integration:** Currently currentPrice is polled together with calls at 5min/30min cadence. Could wire per-tick quote updates to smooth the live-price marker movement during intraday (requires binding the calls table to the existing `quotesStore` live updates).

3. **Instrument name expansion:** Currently 34 total (NIFTY, BANKNIFTY, 32 stocks). Could add more F&O stocks (BAJAJFINSV, APOLLOHOSP, POWERGRID, etc.) if user requests or once historical data accumulates for reliable signal generation.

4. **Stale data recovery:** If daily candle fetch fails, retry with exponential backoff. Currently just skips that symbol and tries again on the next poll cycle.

5. **User settings:** Configurable confidence threshold (filter CALLS view to HIGH + MED only, hide LOW). Configurable strategy/side filters (persist in `localStorage`). Toggle regime banner.

## Known issues & notes

### Code style — RESOLVED

Earlier sessions noted cosmetic style drift in Trade Calls modules (double-quotes vs. single-quote project standard). This has been resolved by adding Prettier configuration and the `npm run format` script. All code now uses consistent formatting per `.prettierrc.json`.

### Build info

- **Version:** 0.2.0 (unreleased; 0.1.0 was last installer build)
- **Git branch:** main
- **Installers:** Not yet rebuilt (`npm run dist:win`/`dist:mac` will produce `Terminal Setup 0.2.0.exe`, etc. on next build)
- **Typecheck/build:** Both pass clean
- **Final verification:** Real Yahoo NSE data tested; all indicators and strategies working

---

**Next session:** Merge to main, rebuild installers, and release 0.2.0. Or proceed with next feature. Session ended 2026-07-23.
