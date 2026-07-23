import type { CallSide, TradeCall } from '@shared/types'
import { atrWilder, ema, adxWilder, lastDefined, supertrend, type Series } from '../ta'
import { baseCall, riskReward, round2, scoreConfidence, type StrategyContext } from './shared'

/**
 * S3 "EMA-Trend" — positional trend following, indices + stocks, daily,
 * two-sided. Enters on a fresh EMA20/EMA50 cross confirmed by ADX ≥ 22, trails
 * with Supertrend(10,3) once in profit (never loosening). Spec §1.6.
 */

const EMA_FAST = 20
const EMA_SLOW = 50
const ADX_PERIOD = 14
const ADX_GATE = 22
const ADX_WATCH = 18
const ATR_PERIOD = 14
const ATR_STOP_MULT = 2
const ATR_TARGET_MULT = 3
const CROSS_LOOKBACK = 3 // sessions
const WATCH_CONVERGENCE = 0.0015 // 0.15% of close
const ST_PERIOD = 10
const ST_MULT = 3

/** Index of the most recent EMA20/EMA50 cross in the given direction within the last `lookback` bars, or -1. */
function recentCross(fast: Series, slow: Series, lookback: number, dir: 'up' | 'down'): number {
  const n = fast.length
  for (let i = n - 1; i >= Math.max(1, n - lookback); i--) {
    const f = fast[i]
    const s = slow[i]
    const pf = fast[i - 1]
    const ps = slow[i - 1]
    if (f == null || s == null || pf == null || ps == null) continue
    if (dir === 'up' && pf <= ps && f > s) return i
    if (dir === 'down' && pf >= ps && f < s) return i
  }
  return -1
}

export function generateEmaTrend(ctx: StrategyContext): TradeCall | null {
  const { candles, regime, currentPrice } = ctx
  if (candles.length <= EMA_SLOW + ADX_PERIOD + 2) return null

  const closes = candles.map((c) => c.close)
  const t = closes.length - 1
  const close = closes[t]

  const ema20 = ema(closes, EMA_FAST)
  const ema50 = ema(closes, EMA_SLOW)
  const e20 = ema20[t]
  const e50 = ema50[t]
  const adx = lastDefined(adxWilder(candles, ADX_PERIOD))
  const atr = lastDefined(atrWilder(candles, ATR_PERIOD))
  if (e20 == null || e50 == null || adx == null || atr == null || atr <= 0) return null

  const crossedUp = recentCross(ema20, ema50, CROSS_LOOKBACK, 'up') >= 0
  const crossedDown = recentCross(ema20, ema50, CROSS_LOOKBACK, 'down') >= 0

  let side: CallSide | null = null
  let status: 'ACTIVE' | 'WATCH' | null = null

  if (adx >= ADX_GATE && crossedUp && close > e20) {
    side = 'LONG'
    status = 'ACTIVE'
  } else if (adx >= ADX_GATE && crossedDown && close < e20) {
    side = 'SHORT'
    status = 'ACTIVE'
  } else if (adx >= ADX_WATCH && Math.abs(e20 - e50) / close <= WATCH_CONVERGENCE) {
    // Converging but no confirmed cross yet — provisional side from which way
    // the gap is about to close.
    side = e20 < e50 ? 'LONG' : 'SHORT'
    status = 'WATCH'
  }
  if (side == null || status == null) return null

  const isLong = side === 'LONG'
  const entry = round2(close)
  const initialStop = isLong ? entry - ATR_STOP_MULT * atr : entry + ATR_STOP_MULT * atr

  // Trailing: once the live price is in profit by ≥ 1×ATR, ratchet the stop to
  // the Supertrend line, never loosening. Only applies to confirmed (ACTIVE) calls.
  let stopLoss = initialStop
  if (status === 'ACTIVE' && currentPrice != null) {
    const inProfit = isLong ? currentPrice - entry >= atr : entry - currentPrice >= atr
    if (inProfit) {
      const stSeries = supertrend(candles, ST_PERIOD, ST_MULT)
      const stPoint = [...stSeries].reverse().find((p) => p != null) ?? null
      if (stPoint != null) {
        stopLoss = isLong ? Math.max(initialStop, stPoint.value) : Math.min(initialStop, stPoint.value)
      }
    }
  }
  stopLoss = round2(stopLoss)

  const target1 = round2(isLong ? entry + ATR_TARGET_MULT * atr : entry - ATR_TARGET_MULT * atr)
  const rr = riskReward(entry, stopLoss, target1)

  const strengthPoints = adx >= 35 ? 3 : adx >= 28 ? 2 : adx >= 22 ? 1 : 0
  const regimeBonus = regime.trendRegime === 'TRENDING' ? 1 : 0
  const { confidence, confidenceScore } = scoreConfidence({
    riskRewardRatio: rr,
    stopPctOfEntry: Math.abs(entry - stopLoss) / entry,
    strengthPoints,
    regimeBonus
  })

  const rationale =
    status === 'ACTIVE'
      ? `EMA20/50 ${isLong ? 'bullish' : 'bearish'} cross within ${CROSS_LOOKBACK} sessions, ADX=${adx.toFixed(0)} (trend confirmed). Reference target 3×ATR — real exit is the trailing Supertrend or an opposite EMA cross.`
      : `EMAs converging (within 0.15%), ADX=${adx.toFixed(0)} building toward the 22 gate. Provisional ${side.toLowerCase()} — watching for the cross to confirm.`

  return baseCall(ctx, {
    strategy: 'EMA_TREND',
    side,
    status,
    entry,
    stopLoss,
    target1,
    target2: null,
    riskRewardRatio: rr,
    rationale,
    isProxy: false,
    confidence,
    confidenceScore
  })
}
