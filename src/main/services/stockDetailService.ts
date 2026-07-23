import type { DetailRange, EarningsQuarter, StockDetail, StockFundamentals, StockStats } from '@shared/types'
import { exchangeFor, symbolFor, getCrumb } from './quotesService'

/**
 * Backs the stock detail panel (`stock:detail`). Two data sources, verified
 * live 2026-07-23:
 *  - v8 chart (unauthenticated, reliable) → price-history points + a `meta`
 *    block carrying day/52-week ranges, previous close, volume. This is the
 *    panel's core and the one part that must not fail.
 *  - v10 quoteSummary (crumb-authed, brittle — same fragility as the v7 quote
 *    enrichment) → market cap, P/E, EPS, quarterly earnings (actual vs
 *    estimate) + revenue, next-earnings/dividend dates. Best-effort: any
 *    failure just yields `fundamentals: null` and the panel shows the chart
 *    plus an "extended data unavailable" note.
 */

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const RANGE_MAP: Record<DetailRange, { range: string; interval: string }> = {
  '1D': { range: '1d', interval: '5m' },
  '1M': { range: '1mo', interval: '1d' },
  '6M': { range: '6mo', interval: '1d' }
}

async function fetchJson(url: string, headers: Record<string, string>, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers },
      signal: controller.signal
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

/** `{ raw, fmt }`-wrapped number → its raw value, or null. */
function raw(node: unknown): number | null {
  const v = (node as { raw?: unknown } | undefined)?.raw
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** `{ raw, fmt }`-wrapped date → its formatted string, or null. */
function fmt(node: unknown): string | null {
  const v = (node as { fmt?: unknown } | undefined)?.fmt
  return typeof v === 'string' && v.length > 0 ? v : null
}

interface ChartResult {
  points: StockDetail['points']
  stats: StockStats
  name: string | null
  currency: 'USD' | 'INR'
  price: number | null
  change: number | null
  changePercent: number | null
}

async function fetchChart(yahooSymbol: string, range: DetailRange): Promise<ChartResult> {
  const { range: r, interval } = RANGE_MAP[range]
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=${interval}&range=${r}`
  const json = (await fetchJson(url, {}, 8000)) as {
    chart?: {
      result?: Array<{
        meta?: Record<string, unknown>
        timestamp?: number[]
        indicators?: { quote?: Array<{ close?: Array<number | null> }> }
      }>
      error?: { description?: string }
    }
  }
  const result = json?.chart?.result?.[0]
  if (!result) throw new Error(json?.chart?.error?.description ?? `no chart data for ${yahooSymbol}`)

  const meta = (result.meta ?? {}) as Record<string, number | string | undefined>
  const timestamps = result.timestamp ?? []
  const closes = result.indicators?.quote?.[0]?.close ?? []
  const points: StockDetail['points'] = []
  for (let i = 0; i < timestamps.length; i++) {
    const c = closes[i]
    if (typeof c === 'number' && Number.isFinite(c)) points.push({ t: timestamps[i] * 1000, price: c })
  }

  const exchange = exchangeFor(yahooSymbol)
  const currency = (
    meta.currency === 'USD' || meta.currency === 'INR' ? meta.currency : exchange === 'US' ? 'USD' : 'INR'
  ) as 'USD' | 'INR'
  const price = typeof meta.regularMarketPrice === 'number' ? meta.regularMarketPrice : (points.at(-1)?.price ?? null)
  const prevClose =
    typeof meta.chartPreviousClose === 'number'
      ? meta.chartPreviousClose
      : typeof meta.previousClose === 'number'
        ? meta.previousClose
        : null
  const change = price != null && prevClose != null ? price - prevClose : null
  const changePercent = change != null && prevClose ? (change / prevClose) * 100 : null

  return {
    points,
    stats: {
      dayHigh: typeof meta.regularMarketDayHigh === 'number' ? meta.regularMarketDayHigh : null,
      dayLow: typeof meta.regularMarketDayLow === 'number' ? meta.regularMarketDayLow : null,
      fiftyTwoWeekHigh: typeof meta.fiftyTwoWeekHigh === 'number' ? meta.fiftyTwoWeekHigh : null,
      fiftyTwoWeekLow: typeof meta.fiftyTwoWeekLow === 'number' ? meta.fiftyTwoWeekLow : null,
      previousClose: prevClose,
      volume: typeof meta.regularMarketVolume === 'number' ? meta.regularMarketVolume : null
    },
    name: (meta.shortName as string) ?? (meta.longName as string) ?? null,
    currency,
    price,
    change,
    changePercent
  }
}

/** Never throws — returns null so the panel still renders the chart. */
async function tryFetchFundamentals(yahooSymbol: string): Promise<StockFundamentals | null> {
  try {
    const auth = await getCrumb()
    if (!auth) return null
    const modules = 'summaryDetail,defaultKeyStatistics,earnings,calendarEvents'
    const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(yahooSymbol)}?modules=${modules}&crumb=${encodeURIComponent(auth.crumb)}`
    const json = (await fetchJson(url, { Cookie: auth.cookie }, 6000)) as {
      quoteSummary?: { result?: Array<Record<string, Record<string, unknown>>> }
    }
    const res = json?.quoteSummary?.result?.[0]
    if (!res) return null

    const sd = res.summaryDetail ?? {}
    const ks = res.defaultKeyStatistics ?? {}
    const cal = res.calendarEvents ?? {}
    const earn = res.earnings ?? {}

    const epsQ = (earn.earningsChart as { quarterly?: Array<Record<string, unknown>> })?.quarterly ?? []
    const revQ = (earn.financialsChart as { quarterly?: Array<Record<string, unknown>> })?.quarterly ?? []
    const revByLabel = new Map<string, number | null>()
    for (const q of revQ) revByLabel.set(String(q.date), raw(q.revenue))
    const earnings: EarningsQuarter[] = epsQ.map((q) => {
      const label = String(q.date)
      return { label, epsActual: raw(q.actual), epsEstimate: raw(q.estimate), revenue: revByLabel.get(label) ?? null }
    })

    const earningsDates = (cal.earnings as { earningsDate?: Array<unknown> })?.earningsDate ?? []

    return {
      marketCap: raw(sd.marketCap),
      trailingPE: raw(sd.trailingPE),
      forwardPE: raw(ks.forwardPE),
      trailingEps: raw(ks.trailingEps),
      dividendRate: raw(sd.dividendRate),
      nextEarningsDate: fmt(earningsDates[0]),
      exDividendDate: fmt(cal.exDividendDate) ?? fmt(sd.exDividendDate),
      dividendDate: fmt(cal.dividendDate),
      earnings
    }
  } catch {
    return null
  }
}

export async function fetchStockDetail(yahooSymbol: string, range: DetailRange): Promise<StockDetail> {
  const exchange = exchangeFor(yahooSymbol)
  const base: Omit<
    StockDetail,
    'points' | 'stats' | 'name' | 'currency' | 'price' | 'change' | 'changePercent' | 'fundamentals' | 'error'
  > = {
    symbol: symbolFor(yahooSymbol),
    yahooSymbol,
    exchange,
    range
  }

  let chart: ChartResult
  try {
    chart = await fetchChart(yahooSymbol, range)
  } catch (err) {
    return {
      ...base,
      name: null,
      currency: exchange === 'US' ? 'USD' : 'INR',
      price: null,
      change: null,
      changePercent: null,
      points: [],
      stats: {
        dayHigh: null,
        dayLow: null,
        fiftyTwoWeekHigh: null,
        fiftyTwoWeekLow: null,
        previousClose: null,
        volume: null
      },
      fundamentals: null,
      error: err instanceof Error ? err.message : String(err)
    }
  }

  const fundamentals = await tryFetchFundamentals(yahooSymbol)

  return {
    ...base,
    name: chart.name,
    currency: chart.currency,
    price: chart.price,
    change: chart.change,
    changePercent: chart.changePercent,
    points: chart.points,
    stats: chart.stats,
    fundamentals,
    error: null
  }
}
