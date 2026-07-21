# Terminal

A personal, Bloomberg-Terminal-inspired desktop app for tracking US and Indian stocks. Auto-starts at login, lives in the system tray, and shows live prices (including pre/post-market), financial news, and your portfolio's live P&L — all from free, public data sources, no paid API keys or accounts required.

Built for a single user who wants terminal-grade information density at a glance, not a SaaS product.

## Features

- **Live prices** for US stocks and Indian NSE/BSE listings, including pre-market and post-market state, refreshed on a market-hours-aware schedule (fast during regular trading, slower when markets are closed).
- **Financial news** merged from 5 sources (MarketWatch, CNBC, Economic Times, Livemint, Business Standard), filterable by US/India.
- **Portfolio tracking** — add holdings by ticker + quantity, with either an average buy price or a total amount invested. See live position value, unrealized P&L, and day change, with separate USD and INR totals.
- **Watchlist** for symbols you track but don't own.
- **Auto-launch at login** on Windows and macOS, minimizes to the system tray instead of quitting.
- **Dense, distinctive terminal UI** — dark, amber/cyan functional color-coding, monospace data grid, scrolling ticker tape — not a generic dashboard template.
- Stale-data indicators, keyboard shortcuts (`N` add holding, `R` refresh now, `Esc` close modal), and empty states.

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

Electron, React 18 + TypeScript, Vite (`electron-vite`), Zustand for state, `electron-store` for local persistence (no database, no server, no telemetry). All network requests (Yahoo Finance quote data, RSS news) happen in the main process only.

## Project docs

- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — system design: data sources, IPC contract, portfolio model, auto-launch/packaging details.
- [`PROGRESS.md`](./PROGRESS.md) — build history, verification log, and known limitations.

## Data sources & disclaimer

Quotes come from Yahoo Finance's unofficial, undocumented endpoints — there is no official free API covering both US and Indian markets with pre/post-market data. This is intended for personal, non-commercial use only. If Yahoo becomes unreachable, the app falls back to cached last-known prices rather than crashing.

## License

Personal project, no license specified.
