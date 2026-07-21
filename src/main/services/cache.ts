import Store from 'electron-store'
import type { NewsItem, Quote } from '@shared/types'

/**
 * In-memory latest-quotes map + merged news list, backed by an
 * `electron-store` snapshot so a fresh launch has something to show before
 * the first successful fetch completes. On hydrate, everything is marked
 * `stale: true` since it wasn't captured this session.
 */

interface CacheSnapshot {
  quotes: Quote[]
  news: NewsItem[]
  savedAt: number
}

const store = new Store<CacheSnapshot>({
  name: 'cache',
  defaults: { quotes: [], news: [], savedAt: 0 }
})

const quotes = new Map<string, Quote>()
let news: NewsItem[] = []
let lastQuotesError: string | null = null
let lastNewsError: string | null = null

// Hydrate synchronously at module load so the very first `getQuotes()`/
// `getNews()` call (e.g. the scheduler's startup emit) already has data.
for (const q of store.get('quotes', [])) {
  quotes.set(q.yahooSymbol, { ...q, stale: true, staleReason: q.staleReason ?? 'Loaded from last-good snapshot' })
}
news = store.get('news', [])

function persist(): void {
  store.set({ quotes: Array.from(quotes.values()), news, savedAt: Date.now() })
}

export function getQuotes(): Quote[] {
  return Array.from(quotes.values())
}

export function getNews(): NewsItem[] {
  return news
}

export function getLastQuotesError(): string | null {
  return lastQuotesError
}

export function getLastNewsError(): string | null {
  return lastNewsError
}

/** Merge a successful (possibly partial) fetch into the cache. */
export function updateQuotes(fresh: Map<string, Quote>, errors: string[]): void {
  for (const [symbol, quote] of fresh) {
    quotes.set(symbol, quote)
  }
  lastQuotesError = errors.length > 0 ? errors.join('; ') : null
  persist()
}

/** A full refresh failed — keep last-good prices but flag them stale. */
export function markQuotesStale(reason: string): void {
  lastQuotesError = reason
  for (const [symbol, quote] of quotes) {
    quotes.set(symbol, { ...quote, stale: true, staleReason: reason })
  }
}

export function removeQuote(yahooSymbol: string): void {
  quotes.delete(yahooSymbol)
  persist()
}

export function updateNews(fresh: NewsItem[]): void {
  news = fresh
  lastNewsError = null
  persist()
}

export function markNewsStale(reason: string): void {
  lastNewsError = reason
}
