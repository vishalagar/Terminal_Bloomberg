import type {
  Exchange,
  Holding,
  PortfolioContributor,
  PortfolioCurrencySeries,
  PortfolioHistoryRequest,
  PortfolioHistoryResponse,
  PortfolioSeriesPoint
} from '@shared/types'
import { computeStats } from '@shared/performanceMath'
import { fetchAllDaily } from '../calls/candles'
import type { OHLCV } from '../calls/ta'
import * as portfolioStore from '../store/portfolioStore'
import * as cache from './cache'

/**
 * Reconstructs an APPROXIMATE portfolio-value-over-time series: there is no
 * persisted daily snapshot history anywhere in this app and `Holding.purchaseDate`
 * is unvalidated/often blank, so this multiplies each holding's CURRENT quantity
 * by that day's historical close, counting a holding only from its `createdAt`
 * onward. See the header comment on `PortfolioHistoryResponse` in shared/types.ts.
 *
 * Request/response only (no EventEmitter/poll loop, unlike calls/quotes) — a
 * historical curve for a user-picked range has no live aspect beyond the one
 * optional trailing live point appended in step 4 below.
 */

const DAY_MS = 86_400_000
const CACHE_TTL_MS = 20 * 60 * 60 * 1000 // mirrors callsService's HISTORY_MAX_AGE_MS order of magnitude

// Yahoo's chart endpoint only takes canned range strings, not explicit
// period1/period2 epoch bounds — pick the smallest one covering the request,
// then trim to the exact window during grid-building (keeping one earlier bar
// per symbol around to seed forward-fill).
const CANNED_RANGES: { range: string; days: number }[] = [
  { range: '1mo', days: 31 },
  { range: '3mo', days: 93 },
  { range: '6mo', days: 186 },
  { range: '1y', days: 366 },
  { range: '2y', days: 731 },
  { range: '5y', days: 1827 },
  { range: '10y', days: 3653 }
]
const MAX_RANGE = 'max'
const RANGE_DAYS: Record<string, number> = Object.fromEntries(CANNED_RANGES.map((c) => [c.range, c.days]))
RANGE_DAYS[MAX_RANGE] = Number.MAX_SAFE_INTEGER

interface HistoryCache {
  range: string
  symbolKey: string
  fetchedAt: number
  bySymbol: Map<string, OHLCV[]>
}
let cachedHistory: HistoryCache | null = null

function dayKey(t: number): number {
  return Math.floor(t / DAY_MS)
}

function currencyForExchange(exchange: Exchange): 'USD' | 'INR' {
  return exchange === 'US' ? 'USD' : 'INR'
}

function costBasisOf(h: Pick<Holding, 'amountInvested' | 'avgBuyPrice' | 'quantity'>): number {
  // Exactly portfolioStore.ts's computePortfolio() expression, so the two views can't disagree.
  return h.amountInvested ?? (h.avgBuyPrice ?? 0) * h.quantity
}

function resolveRange(req: PortfolioHistoryRequest): { startMs: number; endMs: number } {
  const endMs = req.endDate ?? Date.now()
  if (req.preset === 'CUSTOM') {
    const startMs = req.startDate ?? endMs - 30 * DAY_MS
    return { startMs: Math.min(startMs, endMs - DAY_MS), endMs }
  }
  const presetDays: Partial<Record<typeof req.preset, number>> = {
    '1M': 31,
    '3M': 93,
    '6M': 186,
    '1Y': 366,
    '2Y': 731,
    '5Y': 1827
  }
  if (req.preset === 'YTD') {
    const now = new Date(endMs)
    return { startMs: new Date(now.getFullYear(), 0, 1).getTime(), endMs }
  }
  if (req.preset === 'MAX') return { startMs: 0, endMs }
  const days = presetDays[req.preset] ?? 366
  return { startMs: endMs - days * DAY_MS, endMs }
}

function cannedRangeFor(startMs: number, endMs: number): string {
  const spanDays = (endMs - startMs) / DAY_MS + 7 // buffer for weekends/holidays
  const found = CANNED_RANGES.find((c) => c.days >= spanDays)
  return found ? found.range : MAX_RANGE
}

async function ensureHistory(
  symbols: string[],
  neededRange: string,
  force: boolean
): Promise<{ bySymbol: Map<string, OHLCV[]>; errors: string[] }> {
  const symbolKey = [...symbols].sort().join(',')
  const fresh = cachedHistory != null && Date.now() - cachedHistory.fetchedAt < CACHE_TTL_MS
  const cachedCovers =
    fresh && cachedHistory!.symbolKey === symbolKey && RANGE_DAYS[cachedHistory!.range] >= RANGE_DAYS[neededRange]
  if (!force && cachedCovers) {
    return { bySymbol: cachedHistory!.bySymbol, errors: [] }
  }
  const { bySymbol, errors } = await fetchAllDaily(symbols, neededRange)
  cachedHistory = { range: neededRange, symbolKey, fetchedAt: Date.now(), bySymbol }
  return { bySymbol, errors }
}

/** Forward-filled close per symbol per day, across the full fetched history (not yet trimmed to range) —
 *  lets a symbol's first in-range bar be seeded from an earlier bar rather than showing a gap. */
function buildFilledCloses(
  holdings: Holding[],
  bySymbol: Map<string, OHLCV[]>,
  allDayKeys: number[]
): Map<string, Map<number, number>> {
  const result = new Map<string, Map<number, number>>()
  for (const h of holdings) {
    const candles = bySymbol.get(h.yahooSymbol) ?? []
    const raw = new Map<number, number>()
    for (const c of candles) raw.set(dayKey(c.time), c.close)
    const filled = new Map<number, number>()
    let last: number | undefined
    for (const dk of allDayKeys) {
      const c = raw.get(dk)
      if (c != null) last = c
      if (last != null) filled.set(dk, last)
    }
    result.set(h.yahooSymbol, filled)
  }
  return result
}

function buildContributors(
  holdings: Holding[],
  filledCloses: Map<string, Map<number, number>>,
  startDayKey: number,
  endDayKey: number,
  bucketStartValue: number
): PortfolioContributor[] {
  const contributors: PortfolioContributor[] = []
  for (const h of holdings) {
    const firstCountedDay = Math.max(startDayKey, dayKey(h.createdAt))
    if (firstCountedDay > endDayKey) continue // never held within this range

    const closes = filledCloses.get(h.yahooSymbol)
    const startClose = closes?.get(firstCountedDay)
    const endClose = closes?.get(endDayKey)
    if (startClose == null || endClose == null) continue

    const startValue = h.quantity * startClose
    const endValue = h.quantity * endClose
    const contributionAbs = endValue - startValue
    contributors.push({
      symbol: h.symbol,
      exchange: h.exchange,
      yahooSymbol: h.yahooSymbol,
      startValue,
      endValue,
      contributionAbs,
      contributionPercent: bucketStartValue !== 0 ? (contributionAbs / Math.abs(bucketStartValue)) * 100 : 0,
      returnPercent: startClose !== 0 ? ((endClose - startClose) / startClose) * 100 : 0,
      partial: firstCountedDay > startDayKey
    })
  }
  return contributors.sort((a, b) => Math.abs(b.contributionAbs) - Math.abs(a.contributionAbs))
}

function buildCurrencySeries(
  currency: 'USD' | 'INR',
  holdings: Holding[],
  bySymbol: Map<string, OHLCV[]>,
  startMs: number,
  endMs: number
): PortfolioCurrencySeries | null {
  if (holdings.length === 0) return null

  const startDayKey = dayKey(startMs)
  const endDayKey = dayKey(endMs)

  const allDayKeysSet = new Set<number>()
  for (const h of holdings) {
    for (const c of bySymbol.get(h.yahooSymbol) ?? []) allDayKeysSet.add(dayKey(c.time))
  }
  const allDayKeys = [...allDayKeysSet].sort((a, b) => a - b)
  if (allDayKeys.length === 0) return null

  const filledCloses = buildFilledCloses(holdings, bySymbol, allDayKeys)

  const points: PortfolioSeriesPoint[] = []
  for (const dk of allDayKeys) {
    if (dk < startDayKey || dk > endDayKey) continue
    let value = 0
    let invested = 0
    let holdingCount = 0
    for (const h of holdings) {
      if (dk < dayKey(h.createdAt)) continue
      const close = filledCloses.get(h.yahooSymbol)?.get(dk)
      if (close == null) continue
      value += h.quantity * close
      invested += costBasisOf(h)
      holdingCount++
    }
    if (holdingCount > 0) points.push({ t: dk * DAY_MS, value, invested, holdingCount })
  }
  if (points.length === 0) return null

  // Append one live point if today's bar isn't settled yet and every counted
  // holding has a fresh cached quote — this makes the end value reconcile
  // exactly with PortfolioTable's footer total (the cheapest correctness check).
  let endpointIsLive = false
  const todayKey = dayKey(Date.now())
  if (dayKey(points[points.length - 1].t) !== todayKey) {
    const countedToday = holdings.filter((h) => todayKey >= dayKey(h.createdAt))
    const quoteBySymbol = new Map(cache.getQuotes().map((q) => [q.yahooSymbol, q]))
    const allFresh =
      countedToday.length > 0 &&
      countedToday.every((h) => {
        const q = quoteBySymbol.get(h.yahooSymbol)
        return q != null && !q.stale
      })
    if (allFresh) {
      let value = 0
      let invested = 0
      for (const h of countedToday) {
        value += h.quantity * quoteBySymbol.get(h.yahooSymbol)!.price
        invested += costBasisOf(h)
      }
      points.push({ t: Date.now(), value, invested, holdingCount: countedToday.length })
      endpointIsLive = true
    }
  }

  const bucketStartValue = points[0].value
  return {
    currency,
    points,
    stats: computeStats(points),
    contributors: buildContributors(holdings, filledCloses, startDayKey, endDayKey, bucketStartValue),
    symbols: holdings.map((h) => h.yahooSymbol),
    endpointIsLive
  }
}

export async function getPortfolioHistory(req: PortfolioHistoryRequest): Promise<PortfolioHistoryResponse> {
  const { startMs, endMs } = resolveRange(req)
  const empty: PortfolioHistoryResponse = {
    requestedStart: startMs,
    requestedEnd: endMs,
    effectiveStart: null,
    effectiveEnd: null,
    series: [],
    failedSymbols: [],
    partialSymbols: [],
    computedAt: Date.now(),
    error: null
  }

  const holdings = portfolioStore.list()
  if (holdings.length === 0) {
    return { ...empty, error: 'No holdings yet.' }
  }

  const uniqueSymbols = [...new Set(holdings.map((h) => h.yahooSymbol))]
  const cannedRange = cannedRangeFor(startMs, endMs)

  let bySymbol: Map<string, OHLCV[]>
  let errors: string[]
  try {
    ;({ bySymbol, errors } = await ensureHistory(uniqueSymbols, cannedRange, req.force ?? false))
  } catch (err) {
    return { ...empty, error: err instanceof Error ? err.message : String(err) }
  }

  const failedSymbols = uniqueSymbols
    .filter((s) => !bySymbol.has(s))
    .map((yahooSymbol) => ({
      yahooSymbol,
      reason: errors.find((e) => e.startsWith(`${yahooSymbol}: `))?.slice(yahooSymbol.length + 2) ?? 'no daily history'
    }))

  const fetchable = holdings.filter((h) => bySymbol.has(h.yahooSymbol))
  if (fetchable.length === 0) {
    return { ...empty, failedSymbols, error: 'Could not load price history for any holding.' }
  }

  const buckets: Record<'USD' | 'INR', Holding[]> = { USD: [], INR: [] }
  for (const h of fetchable) buckets[currencyForExchange(h.exchange)].push(h)

  const series: PortfolioCurrencySeries[] = []
  for (const currency of ['USD', 'INR'] as const) {
    const s = buildCurrencySeries(currency, buckets[currency], bySymbol, startMs, endMs)
    if (s) series.push(s)
  }

  const startDayKey = dayKey(startMs)
  const endDayKey = dayKey(endMs)
  const partialSymbols = fetchable
    .filter((h) => {
      const dk = dayKey(h.createdAt)
      return dk > startDayKey && dk <= endDayKey
    })
    .map((h) => ({ yahooSymbol: h.yahooSymbol, from: h.createdAt }))

  const effectiveStart = series.length > 0 ? Math.min(...series.map((s) => s.points[0].t)) : null
  const effectiveEnd = series.length > 0 ? Math.max(...series.map((s) => s.points[s.points.length - 1].t)) : null

  return {
    requestedStart: startMs,
    requestedEnd: endMs,
    effectiveStart,
    effectiveEnd,
    series,
    failedSymbols,
    partialSymbols,
    computedAt: Date.now(),
    error: series.length === 0 ? 'Could not build a price history for these holdings.' : null
  }
}
