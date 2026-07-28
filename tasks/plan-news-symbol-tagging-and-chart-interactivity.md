# Plan: per-symbol news tagging + interactive price chart

Status: approved, implementing now.

## Context

Two asks:
1. "★ MINE" news highlighting rarely fires. Root cause (confirmed): the 5 RSS
   feeds (`newsService.ts`) are general market-news feeds with no ticker field
   from source — highlighting is 100% keyword regex over generic headlines,
   which almost never name a specific holding by ticker/company name.
2. Stock detail chart (`StockDetailModal.tsx`'s `PriceChart`) is a static SVG
   with zero interactivity — no hover price readout, no click-drag range
   comparison.

## Part 1 — Per-symbol news tagging

Yahoo Finance publishes a per-symbol RSS feed
(`https://feeds.finance.yahoo.com/rss/2.0/headline?s={SYMBOL}&region=US&lang=en-US`),
verified live: distinct, symbol-relevant items for `AAPL`/`TSLA`/`TCS.NS`/
`INFY.NS`/`SBIN.NS`; empty channel for some NSE symbols (e.g. `RELIANCE.NS`,
`HDFCBANK.NS` at time of testing) — Yahoo's per-symbol coverage for Indian
tickers is inconsistent, so this is a best-effort addition, not a full fix.
Existing keyword-match stays as a fallback for symbols with no per-symbol feed
items.

- **`src/shared/types.ts`** — add `symbol?: string` to `NewsItem`. Present only
  on items fetched from a per-symbol feed; absent on general-feed items.
- **`src/main/services/newsService.ts`** — new `fetchSymbolNews(yahooSymbols: string[])`:
  one request per bare symbol (strip `.NS`/`.BO`), same `USER_AGENT` +
  `rss-parser` pattern as `fetchFeed`, `Promise.allSettled` (never let one
  symbol's failure/empty-feed break the batch), tag each item
  `symbol: bareSymbol`. `fetchNews` takes an optional `trackedSymbols: string[]`
  param, merges symbol-feed items with the 5 general feeds before the existing
  dedupe-by-link + sort-by-pubDate.
- **`src/main/services/scheduler.ts`** — `pollNews()` calls
  `fetchNews(getSymbols())` instead of `fetchNews()`. `getSymbols()` already
  tracks the live portfolio+watchlist set (see `ipc.ts`'s `resyncScheduler`),
  so no new wiring needed.
- **`src/renderer/components/news/NewsFeed.tsx`** — `matchTracked` checks
  `item.symbol` for an exact match against tracked symbols first (reliable,
  no false positives); falls back to the existing regex text-match only when
  `item.symbol` is absent.

## Part 2 — Interactive price chart

`StockDetailModal.tsx`'s `PriceChart` (~line 36-65): static SVG, `viewBox 0 0
640 180`, `pad=6`, data is `StockDetailPoint[] = { t: number; price: number }`.
Coordinate mapping already there: `x(i) = pad + (i/(n-1))*(W-2*pad)`,
`y(v) = pad + (1-(v-min)/span)*(H-2*pad)`.

Add, all client-side, no IPC changes:
- **Hover** — `onMouseMove` on the SVG: invert mouseX to nearest point index
  (`Math.round(((mouseX-pad)/(W-2*pad))*(n-1))`, clamped), show a crosshair
  line + dot at that point plus a small tooltip (price, date/time formatted
  per the active range's granularity).
- **Drag range** — `onMouseDown` sets a drag-start index; `onMouseMove` while
  dragging updates a highlighted band between start and current index;
  `onMouseUp` freezes the band and shows the absolute + percent change between
  the two endpoints (`(end.price - start.price)`, `/start.price*100`), colored
  green/red. Click elsewhere (mouseDown without drag distance) clears the
  selection back to plain hover mode.
- New CSS in `StockDetailModal.module.css` for crosshair line/dot, tooltip
  box, and the drag-selection band/label — none of this exists yet.

No shared-type or IPC changes needed for Part 2 — purely a renderer-side
interaction layer over data already delivered by `stock:detail`.
