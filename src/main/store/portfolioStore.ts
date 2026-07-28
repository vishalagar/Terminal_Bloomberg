import Store from 'electron-store'
import type {
  AddHoldingInput,
  AddHoldingResult,
  CurrencyTotals,
  EditHoldingPatch,
  EnrichedHolding,
  Exchange,
  Holding,
  PortfolioUpdatePayload,
  Quote,
  WatchlistEntry
} from '@shared/types'

/**
 * CRUD + persistence for holdings and the watchlist, per ARCHITECTURE.md's
 * Portfolio Model. Separate `electron-store` instance/file (`portfolio.json`)
 * from Phase B's `cache.ts` (`cache.json`) — distinct `name` so they don't
 * collide in `userData`.
 */

interface PortfolioSnapshot {
  holdings: Holding[]
  watchlist: WatchlistEntry[]
}

const store = new Store<PortfolioSnapshot>({
  name: 'portfolio',
  defaults: { holdings: [], watchlist: [] }
})

/** Same NSE/BSE/US → yahooSymbol convention as `quotesService.ts`'s `exchangeFor` (inverse direction). */
function yahooSymbolFor(symbol: string, exchange: Exchange): string {
  if (exchange === 'NSE') return `${symbol}.NS`
  if (exchange === 'BSE') return `${symbol}.BO`
  return symbol
}

/** Requires quantity + at least one of avgBuyPrice/amountInvested; derives whichever is missing. */
function validateAndDerive(input: { quantity: number; avgBuyPrice?: number; amountInvested?: number }): {
  avgBuyPrice: number
  amountInvested: number
} {
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    throw new Error('Holding requires a positive quantity')
  }
  const hasAvg = typeof input.avgBuyPrice === 'number' && Number.isFinite(input.avgBuyPrice)
  const hasAmount = typeof input.amountInvested === 'number' && Number.isFinite(input.amountInvested)
  if (!hasAvg && !hasAmount) {
    throw new Error('Holding requires avgBuyPrice or amountInvested')
  }
  const avgBuyPrice = hasAvg ? (input.avgBuyPrice as number) : (input.amountInvested as number) / input.quantity
  const amountInvested = hasAmount ? (input.amountInvested as number) : (input.avgBuyPrice as number) * input.quantity
  return { avgBuyPrice, amountInvested }
}

export function list(): Holding[] {
  return store.get('holdings', [])
}

/**
 * Adding a symbol+exchange that already has a holding never creates a second
 * row — it folds the new quantity/cost into the existing one (weighted-average
 * avgBuyPrice) and returns `merged: true` instead. Callers (Add Holding form,
 * screenshot import, Telegram `/add`) surface that to the user rather than
 * silently doubling up a position.
 */
export function add(input: AddHoldingInput): AddHoldingResult {
  const symbol = input.symbol.trim().toUpperCase()
  if (!symbol) {
    throw new Error('Holding requires a symbol')
  }
  const yahooSymbol = yahooSymbolFor(symbol, input.exchange)
  const { avgBuyPrice, amountInvested } = validateAndDerive(input)
  const holdings = list()
  const existingIndex = holdings.findIndex((h) => h.yahooSymbol === yahooSymbol)

  if (existingIndex !== -1) {
    const existing = holdings[existingIndex]
    const existingCostBasis = existing.amountInvested ?? (existing.avgBuyPrice ?? 0) * existing.quantity
    const mergedQuantity = existing.quantity + input.quantity
    const mergedAmountInvested = existingCostBasis + amountInvested
    const merged: Holding = {
      ...existing,
      quantity: mergedQuantity,
      amountInvested: mergedAmountInvested,
      avgBuyPrice: mergedAmountInvested / mergedQuantity,
      note: input.note ?? existing.note,
      updatedAt: Date.now()
    }
    holdings[existingIndex] = merged
    store.set('holdings', holdings)
    return { holding: merged, merged: true }
  }

  const now = Date.now()
  const holding: Holding = {
    id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
    symbol,
    exchange: input.exchange,
    yahooSymbol,
    quantity: input.quantity,
    avgBuyPrice,
    amountInvested,
    purchaseDate: input.purchaseDate,
    note: input.note,
    createdAt: now,
    updatedAt: now
  }
  holdings.push(holding)
  store.set('holdings', holdings)
  return { holding, merged: false }
}

export function edit(id: string, patch: EditHoldingPatch): Holding {
  const holdings = list()
  const index = holdings.findIndex((h) => h.id === id)
  if (index === -1) {
    throw new Error(`No holding with id ${id}`)
  }
  const existing = holdings[index]
  const quantity = patch.quantity ?? existing.quantity
  // If the patch specifies one of avgBuyPrice/amountInvested, let it override
  // (and re-derive the other) rather than mixing an old value with a new one.
  const avgBuyPrice = patch.avgBuyPrice ?? (patch.amountInvested !== undefined ? undefined : existing.avgBuyPrice)
  const amountInvested = patch.amountInvested ?? (patch.avgBuyPrice !== undefined ? undefined : existing.amountInvested)
  const derived = validateAndDerive({ quantity, avgBuyPrice, amountInvested })
  const updated: Holding = {
    ...existing,
    quantity,
    avgBuyPrice: derived.avgBuyPrice,
    amountInvested: derived.amountInvested,
    purchaseDate: patch.purchaseDate ?? existing.purchaseDate,
    note: patch.note ?? existing.note,
    updatedAt: Date.now()
  }
  holdings[index] = updated
  store.set('holdings', holdings)
  return updated
}

export function remove(id: string): void {
  const holdings = list()
  const next = holdings.filter((h) => h.id !== id)
  if (next.length === holdings.length) {
    throw new Error(`No holding with id ${id}`)
  }
  store.set('holdings', next)
}

export function listWatchlist(): WatchlistEntry[] {
  return store.get('watchlist', [])
}

export function addToWatchlist(symbol: string, exchange: Exchange): WatchlistEntry {
  const sym = symbol.trim().toUpperCase()
  if (!sym) {
    throw new Error('Watchlist entry requires a symbol')
  }
  const yahooSymbol = yahooSymbolFor(sym, exchange)
  const watchlist = listWatchlist()
  const existing = watchlist.find((w) => w.yahooSymbol === yahooSymbol)
  if (existing) {
    throw new Error(`${sym} is already in your watchlist`)
  }
  const entry: WatchlistEntry = { symbol: sym, exchange, yahooSymbol }
  watchlist.push(entry)
  store.set('watchlist', watchlist)
  return entry
}

export function removeFromWatchlist(symbol: string): void {
  const sym = symbol.trim().toUpperCase()
  const watchlist = listWatchlist().filter((w) => w.symbol !== sym)
  store.set('watchlist', watchlist)
}

/** Union of holdings' + watchlist's yahooSymbols — what the scheduler should poll for portfolio purposes. */
export function allSymbols(): string[] {
  const holdingSymbols = list().map((h) => h.yahooSymbol)
  const watchlistSymbols = listWatchlist().map((w) => w.yahooSymbol)
  return Array.from(new Set([...holdingSymbols, ...watchlistSymbols]))
}

const EMPTY_TOTALS: CurrencyTotals = { positionValue: 0, unrealizedPnL: 0, dayChange: 0 }

/**
 * Enriches persisted holdings with live P&L from the current quotes map, and
 * sums per-currency subtotals (USD, INR — no forced FX-converted grand total,
 * per ARCHITECTURE.md's Portfolio Model).
 */
export function computePortfolio(quotes: Quote[]): PortfolioUpdatePayload {
  const quoteBySymbol = new Map(quotes.map((q) => [q.yahooSymbol, q]))
  const totals: PortfolioUpdatePayload['totals'] = { USD: { ...EMPTY_TOTALS }, INR: { ...EMPTY_TOTALS } }

  const holdings: EnrichedHolding[] = list().map((holding) => {
    const quote = quoteBySymbol.get(holding.yahooSymbol)
    if (!quote) {
      return {
        ...holding,
        currentPrice: null,
        positionValue: null,
        unrealizedPnL: null,
        pnlPercent: null,
        dayChange: null,
        currency: null,
        stale: true
      }
    }
    const costBasis = holding.amountInvested ?? (holding.avgBuyPrice ?? 0) * holding.quantity
    const positionValue = holding.quantity * quote.price
    const unrealizedPnL = positionValue - costBasis
    const pnlPercent = costBasis !== 0 ? (unrealizedPnL / costBasis) * 100 : 0
    const dayChange = holding.quantity * quote.change

    const bucket = totals[quote.currency]
    bucket.positionValue += positionValue
    bucket.unrealizedPnL += unrealizedPnL
    bucket.dayChange += dayChange

    return {
      ...holding,
      currentPrice: quote.price,
      positionValue,
      unrealizedPnL,
      pnlPercent,
      dayChange,
      currency: quote.currency,
      stale: quote.stale
    }
  })

  return { holdings, totals }
}
