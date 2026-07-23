import type { Exchange, Quote } from '@shared/types'

/**
 * Live quote fetching. Verified against the real network during Phase B
 * build (2026-07-21):
 *  - `v8/finance/chart/{symbol}` (primary) is unauthenticated and stable;
 *    its `meta` block has `regularMarketPrice`/`chartPreviousClose`/
 *    `currency`/`shortName` etc. but NO `marketState` and no pre/post
 *    price fields — those only exist on `v7/finance/quote`.
 *  - `v7/finance/quote` returns 401 without a crumb. A crumb handshake
 *    (GET fc.yahoo.com for a cookie, then v1/test/getcrumb) DID work in
 *    testing and is cheap, so it's implemented — but per the brittleness
 *    warning in ARCHITECTURE.md this is wrapped so any failure (crumb
 *    rejected, endpoint blocked, whatever) just skips enrichment silently.
 *  - Stooq's CSV endpoints (`/q/l/`, `/q/d/l/`, even the plain `/q/`
 *    quote page) are now behind a JS proof-of-work anti-bot challenge
 *    site-wide, and the specific real-time `/q/l/` path 404s outright.
 *    It's implemented behind the `QuoteProvider` interface as specified,
 *    but in practice it will usually fail — that's fine, it's a
 *    last-resort fallback behind a primary that works well, and failures
 *    are handled gracefully by the cache layer (stale-but-not-discarded).
 */

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

export interface QuoteProvider {
  name: Quote['provider']
  fetchQuotes(yahooSymbols: string[]): Promise<Map<string, Quote>>
}

export function exchangeFor(yahooSymbol: string): Exchange {
  if (yahooSymbol.endsWith('.NS')) return 'NSE'
  if (yahooSymbol.endsWith('.BO')) return 'BSE'
  return 'US'
}

function currencyFor(exchange: Exchange): 'USD' | 'INR' {
  return exchange === 'US' ? 'USD' : 'INR'
}

/** Exported for reuse by `symbolsService.ts`, which needs the same bare-symbol convention. */
export function symbolFor(yahooSymbol: string): string {
  return yahooSymbol.replace(/\.(NS|BO)$/, '')
}

async function fetchWithTimeout(url: string, headers: Record<string, string>, timeoutMs: number): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { headers, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/** Exponential backoff on 429/5xx and network errors. Individual failures never throw past the caller's Promise.allSettled. */
async function fetchWithBackoff(
  url: string,
  headers: Record<string, string> = {},
  attempts = 3,
  timeoutMs = 8000
): Promise<Response> {
  let lastErr: unknown
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetchWithTimeout(url, { 'User-Agent': USER_AGENT, ...headers }, timeoutMs)
      if (res.status === 429 || res.status >= 500) {
        throw new Error(`HTTP ${res.status}`)
      }
      return res
    } catch (err) {
      lastErr = err
      if (attempt < attempts - 1) {
        const delay = 500 * 2 ** attempt + Math.random() * 250
        await new Promise((resolve) => setTimeout(resolve, delay))
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`fetch failed: ${url}`)
}

// ---------------------------------------------------------------------------
// Primary: Yahoo v8 chart endpoint, one request per symbol.
// ---------------------------------------------------------------------------

interface YahooChartMeta {
  currency?: string
  regularMarketPrice?: number
  chartPreviousClose?: number
  previousClose?: number
  shortName?: string
  longName?: string
}

async function fetchChartQuote(yahooSymbol: string): Promise<Quote> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    yahooSymbol
  )}?interval=1m&range=1d&includePrePost=true`
  const res = await fetchWithBackoff(url, { Accept: 'application/json' })
  if (!res.ok) {
    throw new Error(`Yahoo chart HTTP ${res.status} for ${yahooSymbol}`)
  }
  const json = await res.json()
  const result = json?.chart?.result?.[0]
  if (!result) {
    const description = json?.chart?.error?.description
    throw new Error(`Yahoo chart returned no result for ${yahooSymbol}${description ? `: ${description}` : ''}`)
  }
  const meta = result.meta as YahooChartMeta
  const exchange = exchangeFor(yahooSymbol)
  const price = meta.regularMarketPrice
  if (typeof price !== 'number') {
    throw new Error(`Yahoo chart meta missing regularMarketPrice for ${yahooSymbol}`)
  }
  const previousClose = meta.chartPreviousClose ?? meta.previousClose ?? price
  const change = price - previousClose
  const changePercent = previousClose !== 0 ? (change / previousClose) * 100 : 0

  return {
    symbol: symbolFor(yahooSymbol),
    yahooSymbol,
    exchange,
    price,
    previousClose,
    change,
    changePercent,
    currency: (meta.currency === 'USD' || meta.currency === 'INR' ? meta.currency : currencyFor(exchange)) as
      | 'USD'
      | 'INR',
    marketPhase: 'CLOSED', // overwritten by the scheduler from marketHours before caching
    timestamp: Date.now(),
    stale: false,
    regularMarketPrice: price,
    shortName: meta.shortName ?? meta.longName,
    provider: 'yahoo-chart'
  }
}

export const yahooChartProvider: QuoteProvider = {
  name: 'yahoo-chart',
  async fetchQuotes(yahooSymbols) {
    const map = new Map<string, Quote>()
    const settled = await Promise.allSettled(yahooSymbols.map(fetchChartQuote))
    settled.forEach((result, i) => {
      if (result.status === 'fulfilled') {
        map.set(yahooSymbols[i], result.value)
      }
    })
    return map
  }
}

// ---------------------------------------------------------------------------
// Opportunistic secondary: Yahoo v7 batched quote, crumb-authenticated.
// Only used to enrich marketState/pre/post prices on quotes the primary
// already produced — never the sole source, never allowed to throw out.
// ---------------------------------------------------------------------------

interface CrumbAuth {
  crumb: string
  cookie: string
  expiresAt: number
}

let cachedCrumb: CrumbAuth | null = null

/** Exported for `stockDetailService.ts`, which hits the same crumb-authed quoteSummary family. */
export async function getCrumb(): Promise<CrumbAuth | null> {
  if (cachedCrumb && cachedCrumb.expiresAt > Date.now()) {
    return cachedCrumb
  }
  try {
    const homeRes = await fetchWithTimeout('https://fc.yahoo.com', { 'User-Agent': USER_AGENT }, 5000)
    const setCookie = homeRes.headers.get('set-cookie')
    const cookie = setCookie ? setCookie.split(';')[0] : ''
    const crumbRes = await fetchWithTimeout(
      'https://query1.finance.yahoo.com/v1/test/getcrumb',
      { 'User-Agent': USER_AGENT, Cookie: cookie },
      5000
    )
    if (!crumbRes.ok) return null
    const crumb = (await crumbRes.text()).trim()
    if (!crumb || crumb.includes('<')) return null
    cachedCrumb = { crumb, cookie, expiresAt: Date.now() + 55 * 60_000 }
    return cachedCrumb
  } catch {
    return null
  }
}

interface YahooV7Result {
  symbol: string
  marketState?: string
  preMarketPrice?: number
  postMarketPrice?: number
}

/** Best-effort enrichment. Swallows all errors — the caller's quotes are already complete without this. */
export async function tryEnrichWithYahooQuote(yahooSymbols: string[], quotes: Map<string, Quote>): Promise<void> {
  try {
    const auth = await getCrumb()
    if (!auth) return
    const url = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(
      yahooSymbols.join(',')
    )}&crumb=${encodeURIComponent(auth.crumb)}`
    const res = await fetchWithTimeout(url, { 'User-Agent': USER_AGENT, Cookie: auth.cookie }, 5000)
    if (!res.ok) return
    const json = await res.json()
    const results = (json?.quoteResponse?.result ?? []) as YahooV7Result[]
    for (const r of results) {
      const existing = quotes.get(r.symbol)
      if (!existing) continue
      if (r.marketState) existing.marketState = r.marketState
      if (typeof r.preMarketPrice === 'number') existing.preMarketPrice = r.preMarketPrice
      if (typeof r.postMarketPrice === 'number') existing.postMarketPrice = r.postMarketPrice
    }
  } catch {
    // Opportunistic only — never let this affect the caller.
  }
}

// ---------------------------------------------------------------------------
// Fallback: Stooq CSV. Kept behind the same QuoteProvider interface so it's
// swappable, but as of this Phase B build Stooq's endpoints are largely
// unreachable programmatically (see file header) — this only matters if
// Yahoo goes down entirely.
// ---------------------------------------------------------------------------

function stooqSymbol(yahooSymbol: string, exchange: Exchange): string {
  const bare = symbolFor(yahooSymbol).toLowerCase()
  if (exchange === 'US') return `${bare}.us`
  if (exchange === 'NSE') return `${bare}.in`
  return bare // BSE has no clean Stooq suffix; best effort
}

async function fetchStooqQuote(yahooSymbol: string): Promise<Quote> {
  const exchange = exchangeFor(yahooSymbol)
  const sym = stooqSymbol(yahooSymbol, exchange)
  const url = `https://stooq.com/q/l/?s=${encodeURIComponent(sym)}&f=sd2t2ohlcv&e=csv`
  const res = await fetchWithBackoff(url, { Accept: 'text/csv,*/*' }, 2, 6000)
  if (!res.ok) {
    throw new Error(`Stooq HTTP ${res.status} for ${yahooSymbol}`)
  }
  const text = await res.text()
  const lines = text.trim().split('\n')
  if (lines.length < 2) {
    throw new Error(`Stooq returned no data rows for ${yahooSymbol}`)
  }
  // Header: Symbol,Date,Time,Open,High,Low,Close,Volume
  const cols = lines[1].split(',')
  const closeStr = cols[6]
  const price = parseFloat(closeStr)
  if (cols[0] === 'N/D' || !Number.isFinite(price)) {
    throw new Error(`Stooq has no live data for ${yahooSymbol}`)
  }
  return {
    symbol: symbolFor(yahooSymbol),
    yahooSymbol,
    exchange,
    price,
    previousClose: price,
    change: 0,
    changePercent: 0,
    currency: currencyFor(exchange),
    marketPhase: 'CLOSED',
    timestamp: Date.now(),
    stale: false,
    regularMarketPrice: price,
    provider: 'stooq'
  }
}

export const stooqProvider: QuoteProvider = {
  name: 'stooq',
  async fetchQuotes(yahooSymbols) {
    const map = new Map<string, Quote>()
    const settled = await Promise.allSettled(yahooSymbols.map(fetchStooqQuote))
    settled.forEach((result, i) => {
      if (result.status === 'fulfilled') {
        map.set(yahooSymbols[i], result.value)
      }
    })
    return map
  }
}

// ---------------------------------------------------------------------------
// Orchestrator used by the scheduler.
// ---------------------------------------------------------------------------

export interface FetchQuotesResult {
  quotes: Map<string, Quote>
  errors: string[]
}

export async function fetchQuotes(yahooSymbols: string[]): Promise<FetchQuotesResult> {
  const errors: string[] = []
  const quotes = await yahooChartProvider.fetchQuotes(yahooSymbols)

  const missing = yahooSymbols.filter((s) => !quotes.has(s))
  if (missing.length > 0) {
    errors.push(`yahoo-chart failed for: ${missing.join(', ')}`)
    const fallback = await stooqProvider.fetchQuotes(missing)
    fallback.forEach((quote, symbol) => quotes.set(symbol, quote))
    const stillMissing = missing.filter((s) => !fallback.has(s))
    if (stillMissing.length > 0) {
      errors.push(`stooq fallback also failed for: ${stillMissing.join(', ')}`)
    }
  }

  // Never blocks and never throws — either enriches in place or no-ops.
  await tryEnrichWithYahooQuote(yahooSymbols, quotes)

  return { quotes, errors }
}
