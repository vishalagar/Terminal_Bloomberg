import { EventEmitter } from 'events'
import { powerMonitor } from 'electron'
import type { MarketSession } from '@shared/types'
import { fetchQuotes, exchangeFor } from './quotesService'
import { fetchNews } from './newsService'
import { getMarketSessions, mostActivePhase, phaseForExchange } from './marketHours'
import * as cache from './cache'

/**
 * Market-hours-aware polling loop for quotes + news. Cadences are named
 * constants per ARCHITECTURE.md: regular session polls fast, pre/post
 * slower, fully-closed slowest; news always polls on its own, longer,
 * schedule regardless of quote cadence.
 */

const QUOTE_INTERVAL_REGULAR_MS = 17_000 // 15-20s
const QUOTE_INTERVAL_PREPOST_MS = 45_000 // 30-60s
const QUOTE_INTERVAL_CLOSED_MS = 10 * 60_000 // 5-15min
const NEWS_INTERVAL_ACTIVE_MS = 5 * 60_000
const NEWS_INTERVAL_CLOSED_MS = 10 * 60_000
const MARKET_TICK_MS = 15_000 // session/clock push, independent of network polls

export const schedulerEvents = new EventEmitter()

/** Always-polled test symbols from Phase B; Phase C's portfolio/watchlist symbols are added on top. */
export const DEFAULT_SYMBOLS = ['AAPL', 'RELIANCE.NS']

let symbols = new Set<string>(DEFAULT_SYMBOLS)
let quoteTimer: NodeJS.Timeout | null = null
let newsTimer: NodeJS.Timeout | null = null
let marketTimer: NodeJS.Timeout | null = null
let started = false

async function pollQuotes(): Promise<void> {
  const list = Array.from(symbols)
  if (list.length > 0) {
    try {
      const { quotes, errors } = await fetchQuotes(list)
      for (const quote of quotes.values()) {
        quote.marketPhase = phaseForExchange(exchangeFor(quote.yahooSymbol))
      }
      cache.updateQuotes(quotes, errors)
      console.log(
        `[scheduler] quotes: ${quotes.size}/${list.length} ok`,
        Array.from(quotes.values())
          .map((q) => `${q.symbol}=${q.price}${q.currency} (${q.marketPhase}, ${q.provider})`)
          .join(', ')
      )
      if (errors.length > 0) {
        console.warn('[scheduler] quotes errors:', errors.join('; '))
        schedulerEvents.emit('quotes:error', errors.join('; '))
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error('[scheduler] quotes poll failed entirely:', message)
      cache.markQuotesStale(message)
    }
    schedulerEvents.emit('quotes', cache.getQuotes())
  }
  if (started) {
    const phase = mostActivePhase(getMarketSessions())
    const delay =
      phase === 'REGULAR'
        ? QUOTE_INTERVAL_REGULAR_MS
        : phase === 'CLOSED'
          ? QUOTE_INTERVAL_CLOSED_MS
          : QUOTE_INTERVAL_PREPOST_MS
    quoteTimer = setTimeout(() => void pollQuotes(), delay)
  }
}

async function pollNews(): Promise<void> {
  try {
    const { items, errors } = await fetchNews(getSymbols())
    cache.updateNews(items)
    console.log(
      `[scheduler] news: ${items.length} items`,
      items.slice(0, 2).map((n) => `${n.source}: ${n.title}`)
    )
    if (errors.length > 0) {
      console.warn('[scheduler] news errors:', errors.join('; '))
      schedulerEvents.emit('news:error', errors.join('; '))
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[scheduler] news poll failed entirely:', message)
    cache.markNewsStale(message)
  }
  schedulerEvents.emit('news', cache.getNews())
  if (started) {
    const phase = mostActivePhase(getMarketSessions())
    const delay = phase === 'CLOSED' ? NEWS_INTERVAL_CLOSED_MS : NEWS_INTERVAL_ACTIVE_MS
    newsTimer = setTimeout(() => void pollNews(), delay)
  }
}

function tickMarket(): void {
  const sessions: { US: MarketSession; IN: MarketSession } = getMarketSessions()
  schedulerEvents.emit('market', sessions)
  if (started) {
    marketTimer = setTimeout(tickMarket, MARKET_TICK_MS)
  }
}

/** Replace the whole subscribed symbol set (Phase C's portfolio/watchlist will call this). */
export function subscribeSymbols(newSymbols: string[]): void {
  symbols = new Set(newSymbols)
}

export function addSymbol(symbol: string): void {
  symbols.add(symbol)
}

export function removeSymbol(symbol: string): void {
  symbols.delete(symbol)
  cache.removeQuote(symbol)
}

export function getSymbols(): string[] {
  return Array.from(symbols)
}

/** Force an immediate refresh of both quotes and news, re-arming timers afterward. */
export async function refreshNow(): Promise<void> {
  if (quoteTimer) clearTimeout(quoteTimer)
  if (newsTimer) clearTimeout(newsTimer)
  await Promise.all([pollQuotes(), pollNews()])
}

export function start(): void {
  if (started) return
  started = true

  // Show cached last-good data immediately, before the first fetch resolves.
  schedulerEvents.emit('quotes', cache.getQuotes())
  schedulerEvents.emit('news', cache.getNews())

  tickMarket()
  void pollQuotes()
  void pollNews()

  // Laptop sleep/lid-close leaves timers frozen but not fired; on resume,
  // force an immediate refresh rather than waiting out a stale delay.
  powerMonitor.on('resume', () => {
    void refreshNow()
  })
}

export function stop(): void {
  started = false
  if (quoteTimer) clearTimeout(quoteTimer)
  if (newsTimer) clearTimeout(newsTimer)
  if (marketTimer) clearTimeout(marketTimer)
}
