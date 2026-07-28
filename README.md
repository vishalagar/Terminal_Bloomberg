# Terminal

A personal, Bloomberg-Terminal-inspired desktop app for tracking US and Indian stocks. Auto-starts at login, lives in the system tray, and shows live prices (including pre/post-market), financial news, and your portfolio's live P&L — all from free, public data sources, no paid API keys or accounts required.

Built for a single user who wants terminal-grade information density at a glance, not a SaaS product.

## Features

- **Live prices** for US stocks and Indian NSE/BSE listings, including pre-market and post-market state, refreshed on a market-hours-aware schedule (fast during regular trading, slower when markets are closed).
- **Financial news** merged from 5 sources (MarketWatch, CNBC, Economic Times, Livemint, Business Standard), filterable by US/India. Headlines about stocks you hold or watch are highlighted, with a **★ MINE** filter to show only those.
- **Portfolio tracking** — add holdings by ticker + quantity, with either an average buy price or a total amount invested. See live position value, unrealized P&L, and day change, with separate USD and INR totals. An ALL/US/INDIA filter narrows the table (and its footer totals) to one market at a time. Adding a symbol you already hold merges into the existing position instead of creating a duplicate row.
- **Import from screenshot** — drop in up to 10 portfolio screenshots at once; each is read independently via OpenAI vision into an editable review table (with a live warning when a row would merge into an existing holding) before you bulk-add.
- **Watchlist** for symbols you track but don't own.
- **Symbol search / autocomplete** — find a stock by ticker *or* company name; the dropdown shows name + exchange so you don't have to guess the exact symbol.
- **Stock detail panel** — click any symbol (portfolio or watchlist) for a price-history chart (1D/1M/6M), day/52-week ranges, volume, market cap, P/E, EPS, quarterly-earnings bars, and next-earnings / dividend dates.
- **Portfolio Performance view** — a value-over-time chart for a preset range (1M–MAX) or a custom start date, with stats: time-weighted return %, value change, P&L over range, best/worst day, max drawdown, volatility, CAGR, and per-holding contributors. It's a reconstruction from each holding's current quantity and historical prices (no trade-by-trade ledger exists), and says so under the chart.
- **Trade Calls (advisory F&O signals)** — a CALLS view with advisory trade signals for Indian F&O instruments (NIFTY, BANKNIFTY, and popular single stocks) using three algorithmic strategies (ORB daily proxy, RSI(2) dips, EMA-Trend follow). Each call shows entry price, stop, target, confidence, and live current price. **Advisory only** — no orders placed.
- **Telegram bot** — get pinged on your phone the moment a new trade call appears (with the full reasoning), plus `/portfolio`, `/calls`, `/add`, `/remove` commands. Locked to one paired chat; only runs while the app is running.
- **Auto-launch at login** on Windows and macOS, minimizes to the system tray instead of quitting.
- **Modern dark dashboard UI** — the "Clean Desk" look: cool neutral layered surfaces, floating rounded cards, a single azure accent, tabular monospace numerals, and a scrolling dashboard page instead of a cramped fixed layout. Controls are sized to be comfortably clickable but not bloated, and the whole UI rescales itself on smaller laptop screens (1440×900 and 1366×768 get progressively tighter tiers) so a full dashboard still fits on one screen.
- Stale-data indicators, keyboard shortcuts (`N` add holding, `R` refresh now, `P` toggle performance, `C` toggle calls, `Esc` close modal), and empty states.

## Trade Calls (Advisory Signals)

The CALLS view (keyboard shortcut `C`, or tab in the MarketStatusBar) shows advisory algorithmic trade signals for Indian F&O instruments (NIFTY, BANKNIFTY, and ~32 popular single stocks). Three strategies run on daily Yahoo data:

- **ORB-Daily** — Opening-Range Breakout daily proxy for indices, using the prior-day range and a 10-day volume filter.
- **RSI2-Dip** — Long-only mean-reversion signals on individual stocks, triggered when RSI(2) < 10 with price above the 200-day moving average.
- **EMA-Trend** — Two-sided trend-follow for both indices and stocks, combining an EMA20/50 cross with ADX confirmation (≥22).

Each signal displays the entry price (the daily close when the condition was met), a frozen stop and profit target, live current price from the quotes pipeline, a confidence score (HIGH / MED / LOW), and status (WATCH / ACTIVE / TRIGGERED).

**Disclaimer:** Trade Calls are generated algorithmically for **educational and informational purposes only**. This is not financial advice, and the app places no orders. Past performance does not guarantee future results.

## Getting started

Requires [Node.js](https://nodejs.org) 18+.

```bash
npm install
npm run dev
```

This opens the app in development mode with hot reload.

## Building an installer

```bash
npm run dist:win    # Windows NSIS installer, output in dist/
npm run dist:mac    # macOS dmg (ad-hoc signed; run on a Mac)
```

> **Windows note:** on a locked-down machine without admin rights, `electron-builder`'s bundled `winCodeSign` archive can fail to extract (it contains macOS symlinks Windows can't create). See the "Packaging" section in `ARCHITECTURE.md` for the one-time workaround.

## Usage

1. Launch the app — it opens with an empty portfolio and watchlist.
2. Click **+ ADD** on the portfolio panel to add a holding: symbol, exchange (US/NSE/BSE), quantity, and either an average buy price or a total amount invested.
3. Prices, P&L, and news refresh automatically. Toggle **Launch at login** in Settings to have the app start automatically and run in the tray.

Tickers use Yahoo Finance's convention: US symbols are bare (`AAPL`), NSE listings end in `.NS` (`RELIANCE.NS`), BSE listings end in `.BO` (`RELIANCE.BO`) — the app derives this automatically from the exchange you select.

## Tech stack

Electron, React 18 + TypeScript, Vite (`electron-vite`), Zustand for state, `electron-store` for local persistence (no database, no server, no telemetry). Code formatted via Prettier (`npm run format`). All network requests (Yahoo Finance quote data, RSS news) happen in the main process only.

## Project docs

- [`CHANGELOG.md`](./CHANGELOG.md) — everything shipped, newest first.
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — system design: data sources, IPC contract, portfolio model, auto-launch/packaging details.
- [`PROGRESS.md`](./PROGRESS.md) — build history, verification log, and known limitations.
- [`DESIGN_REVAMP.md`](./DESIGN_REVAMP.md) — the "Clean Desk" UI redesign spec (tokens + per-component notes).

## Data sources & disclaimer

Quotes come from Yahoo Finance's unofficial, undocumented endpoints — there is no official free API covering both US and Indian markets with pre/post-market data. This is intended for personal, non-commercial use only. If Yahoo becomes unreachable, the app falls back to cached last-known prices rather than crashing.

## License

Personal project, no license specified.
