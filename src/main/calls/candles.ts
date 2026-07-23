import type { OHLCV } from './ta'

/**
 * Daily OHLCV fetching for the Calls engine, from Yahoo's unauthenticated v8
 * chart endpoint — the same reliable source the quotes/detail services use,
 * but here we pull the full `indicators.quote[0]` OHLCV arrays (not just the
 * `meta` block) so indicators can be computed.
 *
 * All network I/O stays in the main process. Failures never throw past the
 * batch orchestrator — a symbol that fails simply gets no candles and so
 * produces no calls that cycle.
 */

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

/** ~2 years of daily candles — enough to warm up SMA(200) with headroom. */
const DEFAULT_RANGE = '2y'
/** Keep concurrency modest to stay well under Yahoo's implicit rate limits. */
const MAX_CONCURRENCY = 6

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal
    })
  } finally {
    clearTimeout(timer)
  }
}

interface YahooChartQuote {
  open?: (number | null)[]
  high?: (number | null)[]
  low?: (number | null)[]
  close?: (number | null)[]
  volume?: (number | null)[]
}

/**
 * Fetch daily OHLCV for one symbol. Rows with any missing OHLC field are
 * dropped so downstream indicators never see holes. Throws on transport/parse
 * failure; the batch layer catches it.
 */
export async function fetchDailyCandles(yahooSymbol: string, range: string = DEFAULT_RANGE): Promise<OHLCV[]> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    yahooSymbol
  )}?interval=1d&range=${range}`
  const res = await fetchWithTimeout(url, 9000)
  if (!res.ok) throw new Error(`Yahoo chart HTTP ${res.status} for ${yahooSymbol}`)
  const json = (await res.json()) as {
    chart?: {
      result?: Array<{ timestamp?: number[]; indicators?: { quote?: YahooChartQuote[] } }>
      error?: { description?: string }
    }
  }
  const result = json?.chart?.result?.[0]
  if (!result) throw new Error(json?.chart?.error?.description ?? `no chart data for ${yahooSymbol}`)

  const timestamps = result.timestamp ?? []
  const q = result.indicators?.quote?.[0] ?? {}
  const { open = [], high = [], low = [], close = [], volume = [] } = q

  const candles: OHLCV[] = []
  for (let i = 0; i < timestamps.length; i++) {
    const o = open[i]
    const h = high[i]
    const l = low[i]
    const c = close[i]
    if (
      typeof o === 'number' &&
      typeof h === 'number' &&
      typeof l === 'number' &&
      typeof c === 'number' &&
      Number.isFinite(o) &&
      Number.isFinite(h) &&
      Number.isFinite(l) &&
      Number.isFinite(c)
    ) {
      const v = volume[i]
      candles.push({
        time: timestamps[i] * 1000,
        open: o,
        high: h,
        low: l,
        close: c,
        volume: typeof v === 'number' && Number.isFinite(v) ? v : 0
      })
    }
  }
  return candles
}

/**
 * Fetch daily candles for many symbols with bounded concurrency. Returns a map
 * of only the symbols that succeeded, plus the list of error messages for the
 * ones that didn't (mirrors `quotesService.fetchQuotes`'s result shape).
 */
export async function fetchAllDaily(
  yahooSymbols: string[],
  range: string = DEFAULT_RANGE
): Promise<{ bySymbol: Map<string, OHLCV[]>; errors: string[] }> {
  const bySymbol = new Map<string, OHLCV[]>()
  const errors: string[] = []
  const queue = [...yahooSymbols]

  async function worker(): Promise<void> {
    for (;;) {
      const symbol = queue.shift()
      if (symbol == null) return
      try {
        const candles = await fetchDailyCandles(symbol, range)
        if (candles.length > 0) bySymbol.set(symbol, candles)
        else errors.push(`${symbol}: no candles`)
      } catch (err) {
        errors.push(`${symbol}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  const workers = Array.from({ length: Math.min(MAX_CONCURRENCY, yahooSymbols.length) }, worker)
  await Promise.all(workers)
  return { bySymbol, errors }
}
