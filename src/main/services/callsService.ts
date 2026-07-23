import { EventEmitter } from 'events'
import Store from 'electron-store'
import type { CallsUpdatePayload, RegimeContext, TradeCall, TrendRegime } from '@shared/types'
import { fetchAllDaily } from '../calls/candles'
import { computeRegime } from '../calls/regime'
import { runStrategies, sortCalls } from '../calls/strategies'
import { FNO_UNIVERSE, INDIA_VIX_YAHOO, NIFTY_YAHOO, allYahooSymbols } from '../calls/universe'
import type { OHLCV } from '../calls/ta'
import { fetchQuotes } from './quotesService'
import { getMarketSessions, mostActivePhase } from './marketHours'

/**
 * Orchestrates the Calls engine: fetch daily OHLCV for the F&O universe, compute
 * the shared regime + the three strategies' signals, and publish a sorted
 * `TradeCall[]`. All heavy indicator math runs here in the main process; only the
 * resulting calls cross IPC.
 *
 * Daily history is fetched on launch and refreshed when older than ~20h (NSE
 * daily bars finalize after ~15:35 IST — one fetch a day suffices). The poll
 * loop reruns `computeCalls` on a market-hours-aware cadence so `currentPrice`
 * and status transitions stay live during the session; between polls it reuses
 * the cached history rather than re-downloading it.
 *
 * The ADX-hysteresis trend regime is persisted (electron-store) so it survives
 * restarts, along with the last computed calls/regime so the UI has data
 * instantly on cold start.
 */

const HISTORY_MAX_AGE_MS = 20 * 60 * 60 * 1000 // 20h
const STALE_AFTER_MS = 26 * 60 * 60 * 1000 // one session + buffer
const POLL_ACTIVE_MS = 5 * 60 * 1000 // in-session recompute cadence
const POLL_CLOSED_MS = 30 * 60 * 1000 // slow tick when all markets are shut

interface CallsPersisted {
  trendRegime: TrendRegime
  calls: TradeCall[]
  regime: RegimeContext | null
  computedAt: number | null
}

const store = new Store<CallsPersisted>({
  name: 'calls',
  defaults: { trendRegime: 'RANGING', calls: [], regime: null, computedAt: null }
})

export const callsEvents = new EventEmitter()

let history = new Map<string, OHLCV[]>()
let historyFetchedAt = 0
let calls: TradeCall[] = store.get('calls')
let regime: RegimeContext | null = store.get('regime')
let computedAt: number | null = store.get('computedAt')
let lastError: string | null = null
let pollTimer: NodeJS.Timeout | null = null
let started = false

function isStale(): boolean {
  return computedAt == null || Date.now() - computedAt > STALE_AFTER_MS
}

/** Current snapshot for the IPC pull + push. */
export function getCurrentCalls(): CallsUpdatePayload {
  return { calls, regime, computedAt, stale: isStale(), lastError }
}

/** Fetch daily history for the whole universe if we don't have fresh candles yet. */
async function ensureHistory(force: boolean): Promise<void> {
  const stale = Date.now() - historyFetchedAt > HISTORY_MAX_AGE_MS
  if (!force && history.size > 0 && !stale) return
  const { bySymbol, errors } = await fetchAllDaily(allYahooSymbols())
  if (bySymbol.size > 0) {
    history = bySymbol
    historyFetchedAt = Date.now()
  }
  lastError = errors.length > 0 ? `history: ${errors.slice(0, 3).join('; ')}${errors.length > 3 ? ' …' : ''}` : null
}

/** Live/last prices for the universe, keyed by yahooSymbol. Never throws. */
async function fetchLivePrices(): Promise<Map<string, number>> {
  const prices = new Map<string, number>()
  try {
    const { quotes } = await fetchQuotes(FNO_UNIVERSE.map((i) => i.yahooSymbol))
    for (const [sym, q] of quotes) prices.set(sym, q.price)
  } catch {
    // Fall back to last daily close below.
  }
  return prices
}

/** Recompute regime + all calls from the cached history and fresh live prices. */
async function computeCalls(): Promise<void> {
  const niftyCandles = history.get(NIFTY_YAHOO) ?? []
  const vixCandles = history.get(INDIA_VIX_YAHOO) ?? []
  if (niftyCandles.length === 0) {
    // Without the reference index we can't form a regime; keep the last snapshot.
    if (regime == null) lastError = lastError ?? 'NIFTY reference history unavailable'
    return
  }

  const prevTrendRegime = store.get('trendRegime')
  const nextRegime = computeRegime({ niftyCandles, vixCandles, prevTrendRegime })
  store.set('trendRegime', nextRegime.trendRegime)

  const livePrices = await fetchLivePrices()
  const now = Date.now()

  const fresh: TradeCall[] = []
  for (const inst of FNO_UNIVERSE) {
    const candles = history.get(inst.yahooSymbol)
    if (!candles || candles.length === 0) continue
    const currentPrice = livePrices.get(inst.yahooSymbol) ?? candles[candles.length - 1].close
    fresh.push(...runStrategies(inst, candles, nextRegime, currentPrice, now))
  }

  calls = sortCalls(fresh)
  regime = nextRegime
  computedAt = now
  store.set('calls', calls)
  store.set('regime', regime)
  store.set('computedAt', computedAt)
}

/**
 * Full refresh: ensure daily history is current, then recompute. `force` re-pulls
 * history regardless of age (used by the manual refresh button).
 */
export async function refreshCalls(force = false): Promise<void> {
  try {
    await ensureHistory(force)
    await computeCalls()
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err)
  }
  callsEvents.emit('calls', getCurrentCalls())
}

function scheduleNext(): void {
  if (!started) return
  const phase = mostActivePhase(getMarketSessions())
  const delay = phase === 'CLOSED' ? POLL_CLOSED_MS : POLL_ACTIVE_MS
  pollTimer = setTimeout(() => void tick(), delay)
}

async function tick(): Promise<void> {
  await refreshCalls(false)
  scheduleNext()
}

/** Begin the calls poll loop. Emits the cached snapshot immediately, then computes. */
export function startCallsLoop(): void {
  if (started) return
  started = true
  callsEvents.emit('calls', getCurrentCalls()) // show last-good instantly
  void tick()
}

export function stopCallsLoop(): void {
  started = false
  if (pollTimer) clearTimeout(pollTimer)
}
