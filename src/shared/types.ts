/**
 * Shared types used by both main and renderer processes.
 *
 * Phase A: shapes only, defined per ARCHITECTURE.md's Data Layer and
 * Portfolio Model sections. No real producers/consumers yet — Phase B
 * (quotes/news/market services) and Phase C (portfolio store) fill these
 * in with real usage.
 */

/** Exchange a symbol trades on. */
export type Exchange = 'NSE' | 'BSE' | 'US'

/** Which part of the trading day a quote was captured in. */
export type MarketPhase = 'PRE' | 'REGULAR' | 'POST' | 'CLOSED'

/**
 * A single price quote for a symbol, normalized from whichever upstream
 * provider (Yahoo chart endpoint primarily, Stooq CSV fallback) served it.
 *
 * Phase B note: Yahoo's `v8/finance/chart` meta (the primary source) does
 * NOT include a `marketState` field or pre/post prices — confirmed against
 * live responses. `marketPhase` below is therefore computed independently
 * by `marketHours.ts`, not trusted from upstream. `marketState`/pre-post
 * prices are populated only when the opportunistic `v7/finance/quote`
 * secondary succeeds (crumb auth is brittle — often unavailable).
 */
export interface Quote {
  symbol: string
  /** Symbol as sent to the upstream provider, e.g. `RELIANCE.NS`, `AAPL`. */
  yahooSymbol: string
  exchange: Exchange
  price: number
  previousClose: number
  change: number
  changePercent: number
  currency: 'USD' | 'INR'
  marketPhase: MarketPhase
  /** Epoch ms of when this quote was captured upstream. */
  timestamp: number
  /** True if this is a cached last-good snapshot rather than a fresh fetch. */
  stale: boolean
  /** Set alongside `stale: true` — the error that made this quote go stale. */
  staleReason?: string
  /** Same as `price` for a regular-session quote; kept explicit since it's
   *  a first-class field on both upstream Yahoo endpoints. */
  regularMarketPrice: number
  /** Only populated when the opportunistic v7 quote endpoint succeeds. */
  preMarketPrice?: number
  postMarketPrice?: number
  /** Raw upstream session flag (e.g. `PRE`, `REGULAR`, `POSTPOST`) from the
   *  v7 endpoint, when available. Informational only — `marketPhase` above
   *  is the value the UI should actually key off of. */
  marketState?: string
  shortName?: string
  /** Which provider actually served this quote. */
  provider: 'yahoo-chart' | 'yahoo-quote' | 'stooq'
}

/** A single normalized, deduped news headline. */
export interface NewsItem {
  title: string
  link: string
  source: string
  /** Epoch ms. */
  pubDate: number
  region: 'US' | 'IN'
  /** Bare ticker (e.g. "AAPL"), present only when this item came from that symbol's own Yahoo news feed. */
  symbol?: string
}

/** Computed US/India market session state, refreshed by `marketHours.ts`. */
export interface MarketSession {
  market: 'US' | 'IN'
  phase: MarketPhase
  /** Current local time in the market's timezone, formatted for display. */
  localTime: string
  timezone: 'America/New_York' | 'Asia/Kolkata'
}

/** IPC push payload for the `quotes:update` channel. */
export interface QuotesUpdatePayload {
  quotes: Quote[]
  lastError: string | null
}

/** IPC push payload for the `news:update` channel. */
export interface NewsUpdatePayload {
  items: NewsItem[]
  lastError: string | null
}

/** IPC push payload for the `market:update` channel. */
export type MarketUpdatePayload = { US: MarketSession; IN: MarketSession }

/** A user-entered portfolio position. Matches ARCHITECTURE.md's Portfolio Model. */
export interface Holding {
  id: string
  symbol: string
  exchange: Exchange
  yahooSymbol: string
  quantity: number
  avgBuyPrice?: number
  amountInvested?: number
  purchaseDate?: string
  note?: string
  createdAt: number
  updatedAt: number
}

/** A watchlist entry: symbol-only, no quantity, feeds the same poller as holdings. */
export interface WatchlistEntry {
  symbol: string
  exchange: Exchange
  yahooSymbol: string
}

/** Input for `portfolio:add` — requires quantity + one of avgBuyPrice/amountInvested. */
export interface AddHoldingInput {
  symbol: string
  exchange: Exchange
  quantity: number
  avgBuyPrice?: number
  amountInvested?: number
  purchaseDate?: string
  note?: string
}

/** Input for `portfolio:edit` — symbol/exchange are immutable after creation. */
export type EditHoldingPatch = Partial<Omit<AddHoldingInput, 'symbol' | 'exchange'>>

/** Return shape of `portfolio:add` — `merged: true` when an existing holding for the same
 *  symbol+exchange was found and had this input's quantity/cost folded into it instead of a
 *  second row being created (duplicate symbol+exchange holdings are never allowed). */
export interface AddHoldingResult {
  holding: Holding
  merged: boolean
}

/** A holding enriched with live P&L. Fields are null when no quote is cached yet for its symbol. */
export interface EnrichedHolding extends Holding {
  currentPrice: number | null
  positionValue: number | null
  unrealizedPnL: number | null
  pnlPercent: number | null
  dayChange: number | null
  currency: 'USD' | 'INR' | null
  /** True if enriched from a stale cached quote, or no quote at all. */
  stale: boolean
}

export interface CurrencyTotals {
  positionValue: number
  unrealizedPnL: number
  dayChange: number
}

/** IPC push payload for the `portfolio:update` channel, and the return shape of `portfolio:list`. */
export interface PortfolioUpdatePayload {
  holdings: EnrichedHolding[]
  totals: { USD: CurrencyTotals; INR: CurrencyTotals }
}

/** One match from `symbols:search` (Yahoo's search endpoint), filtered to
 *  EQUITY and ETF instruments on exchanges this app supports (US/NSE/BSE). */
export interface SymbolSearchResult {
  symbol: string
  name: string
  exchange: Exchange
}

/** One holding extracted from a portfolio screenshot by `ai:parseScreenshot`. */
export interface ParsedHolding {
  symbol: string
  exchange: Exchange
  quantity: number
  avgBuyPrice?: number
}

// ---------------------------------------------------------------------------
// Stock detail view (`stock:detail`) — price history chart + key stats +
// best-effort fundamentals/earnings/events. The chart+stats come from the
// unauthenticated v8 chart endpoint (reliable); `fundamentals` comes from the
// crumb-authed v10 quoteSummary endpoint and is null when that's unavailable.
// ---------------------------------------------------------------------------

/** Selectable price-history window. */
export type DetailRange = '1D' | '1M' | '6M'

/** One point on the price-history line. `t` is epoch ms. */
export interface StockDetailPoint {
  t: number
  price: number
}

/** Day/52-week ranges + volume, all from the chart endpoint's meta block. */
export interface StockStats {
  dayHigh: number | null
  dayLow: number | null
  fiftyTwoWeekHigh: number | null
  fiftyTwoWeekLow: number | null
  previousClose: number | null
  volume: number | null
}

/** One quarter of earnings (EPS actual vs estimate, revenue). */
export interface EarningsQuarter {
  label: string
  epsActual: number | null
  epsEstimate: number | null
  revenue: number | null
}

/** Best-effort fundamentals/events from quoteSummary — any field may be null. */
export interface StockFundamentals {
  marketCap: number | null
  trailingPE: number | null
  forwardPE: number | null
  trailingEps: number | null
  dividendRate: number | null
  /** Formatted dates (e.g. `2026-07-30`) straight from Yahoo, display-only. */
  nextEarningsDate: string | null
  exDividendDate: string | null
  dividendDate: string | null
  /** Up to the last few quarters; empty if the earnings module was unavailable. */
  earnings: EarningsQuarter[]
}

// ---------------------------------------------------------------------------
// Trade Calls (`calls:update`) — algorithmically-generated advisory signals for
// Indian F&O instruments (indices + popular F&O stocks). Computed in the main
// process from daily Yahoo OHLCV candles by three strategies (ORB-Daily proxy,
// RSI2-Dip, EMA-Trend), gated by a shared regime engine. ADVISORY ONLY — the
// app never places orders. See `src/main/calls/*`.
// ---------------------------------------------------------------------------

export type CallStrategy = 'ORB' | 'RSI2' | 'EMA_TREND'
export type CallSide = 'LONG' | 'SHORT'
/** WATCH = near-trigger; ACTIVE = daily entry condition met (S2/S3); TRIGGERED = breakout fired (S1). */
export type CallStatus = 'WATCH' | 'ACTIVE' | 'TRIGGERED'
export type CallConfidence = 'HIGH' | 'MED' | 'LOW'
export type VixRegime = 'LOW' | 'NORMAL' | 'HIGH' | 'PANIC'
export type TrendRegime = 'TRENDING' | 'RANGING'

/** Shared market-regime snapshot, computed once per refresh and attached to every call. */
export interface RegimeContext {
  vixRegime: VixRegime
  /** India VIX previous completed close driving `vixRegime`; null if VIX data was unavailable. */
  vixValue: number | null
  trendRegime: TrendRegime
  /** NIFTY ADX(14) driving `trendRegime`; null if unavailable. */
  niftyAdx: number | null
  /** Always NEUTRAL in v1 — no FII/DII data source. */
  fiiBias: 'NEUTRAL'
  /** Whether NIFTY closed above its 200-DMA (bullish backdrop); null if unavailable. */
  niftyAboveSma200: boolean | null
  /** Human-readable notes on which strategies are currently gated OFF, empty when none. */
  gatedOff: string[]
}

/** A single advisory trade call. */
export interface TradeCall {
  id: string
  symbol: string
  displayName: string
  yahooSymbol: string
  instrumentType: 'INDEX' | 'STOCK'
  strategy: CallStrategy
  side: CallSide
  status: CallStatus
  /** Frozen signal price = the daily close of the session that satisfied the entry condition. */
  entry: number
  stopLoss: number
  target1: number
  target2: number | null
  /** |target − entry| / |entry − stop|, to one decimal. */
  riskRewardRatio: number
  /** Live/last price; null if unavailable this cycle. */
  currentPrice: number | null
  rationale: string
  /** True only for S1 (the ORB daily proxy). */
  isProxy: boolean
  confidence: CallConfidence
  /** Raw 0–10 score behind the label, surfaced on hover. */
  confidenceScore: number
  /** Epoch ms of when this call version was computed. */
  generatedAt: number
}

/** IPC push payload for the `calls:update` channel, and the return shape of `calls:current`. */
export interface CallsUpdatePayload {
  calls: TradeCall[]
  regime: RegimeContext | null
  /** Epoch ms of the last successful compute, null before the first one. */
  computedAt: number | null
  /** True when the underlying daily history is older than one completed session. */
  stale: boolean
  lastError: string | null
}

// ---------------------------------------------------------------------------
// Telegram bot (`telegram:*`) — long-poll bot running in the main process.
// Pushes an alert on genuinely new F&O calls (see `telegramService.ts` for the
// dedup key) and answers slash commands for portfolio + calls. Locked to a
// single paired chat. See `tasks/plan-telegram-bot.md` for the full design.
// ---------------------------------------------------------------------------

export type TelegramConnectionState = 'DISABLED' | 'STARTING' | 'PAIRING' | 'CONNECTED' | 'ERROR'

/** Persisted Telegram config, mirrored in `settingsStore.ts`. */
export interface TelegramSettings {
  botToken: string
  chatId: string
  enabled: boolean
}

/** Return shape of `telegram:status`, and the push payload for `telegram:update`. */
export interface TelegramStatus {
  state: TelegramConnectionState
  /** Bot @username from `getMe`, null before a successful handshake. */
  botUsername: string | null
  chatId: string | null
  /** Code to send as `/start <code>` while `state === 'PAIRING'`. */
  pairingCode: string | null
  lastError: string | null
  /** Epoch ms of the last successful `getUpdates` round-trip. */
  lastPollAt: number | null
  /** Epoch ms of the last alert sent. */
  lastAlertAt: number | null
}

/** Return payload of `stock:detail`. */
export interface StockDetail {
  symbol: string
  yahooSymbol: string
  exchange: Exchange
  name: string | null
  currency: 'USD' | 'INR'
  price: number | null
  change: number | null
  changePercent: number | null
  range: DetailRange
  points: StockDetailPoint[]
  stats: StockStats
  /** Null when the crumb-authed quoteSummary fetch failed (chart still shown). */
  fundamentals: StockFundamentals | null
  /** Set when the price chart itself failed to load. */
  error: string | null
}
