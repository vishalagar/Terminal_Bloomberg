import type { CallSide, TradeCall } from '@shared/types'
import { baseCall, riskReward, round2, scoreConfidence, type StrategyContext } from './shared'

/**
 * S1 "ORB-Daily" — a DAILY PROXY for the intraday Opening-Range Breakout, indices
 * only (NIFTY, BANKNIFTY). Every call carries `isProxy: true`.
 *
 * Why a proxy (spec §1.4): Yahoo serves no tradable index intraday volume (the
 * 1.5×-first-three-candles rule is uncomputable), the 09:15–09:30 window can't be
 * reliably captured by an app opened irregularly, and with no order execution
 * there's no precision benefit to an intraday trigger. The prior day's range
 * stands in for the opening range; a 10-day volume filter substitutes for the
 * intraday one.
 */

const MIN_WIDTH_PCT = 0.0015 // 0.15%
const MAX_WIDTH_PCT = 0.006 // 0.60%
const VIX_MIN = 12
const VIX_MAX = 28
const VOL_LOOKBACK = 10
const VOL_MULT = 1.2
const WATCH_PROXIMITY = 0.0025 // within 0.25% of a boundary

export function generateOrb(ctx: StrategyContext): TradeCall | null {
  const { instrument, candles, regime } = ctx
  if (instrument.type !== 'INDEX') return null
  if (candles.length < VOL_LOOKBACK + 3) return null

  const t = candles.length - 1
  const d = candles[t] // latest completed session
  const orH = candles[t - 1].high
  const orL = candles[t - 1].low
  const width = orH - orL
  const priorClose = candles[t - 2].close
  if (width <= 0 || priorClose <= 0) return null

  // Preconditions.
  const widthPct = width / priorClose
  if (widthPct < MIN_WIDTH_PCT || widthPct > MAX_WIDTH_PCT) return null
  if (regime.vixValue != null && (regime.vixValue < VIX_MIN || regime.vixValue > VIX_MAX)) return null

  // Volume substitute: today's volume vs the 10-session average before it.
  let volSum = 0
  for (let i = t - VOL_LOOKBACK; i <= t - 1; i++) volSum += candles[i].volume
  const volAvg = volSum / VOL_LOOKBACK
  const volRatio = volAvg > 0 ? d.volume / volAvg : 0
  const volumeOk = volAvg > 0 && volRatio >= VOL_MULT

  const close = d.close
  let side: CallSide | null = null
  let status: 'TRIGGERED' | 'WATCH' | null = null

  if (close > orH && volumeOk) {
    side = 'LONG'
    status = 'TRIGGERED'
  } else if (close < orL && volumeOk) {
    side = 'SHORT'
    status = 'TRIGGERED'
  } else if (close > orL && close < orH) {
    const proximity = Math.min(orH - close, close - orL) / close
    if (proximity <= WATCH_PROXIMITY) {
      // Provisional side = the nearer boundary it's about to break.
      side = orH - close <= close - orL ? 'LONG' : 'SHORT'
      status = 'WATCH'
    }
  }
  if (side == null || status == null) return null

  const isLong = side === 'LONG'
  const entry = round2(close)
  const stopLoss = round2(isLong ? orL : orH)
  const target1 = round2(isLong ? entry + width : entry - width) // +1R breakeven marker
  const target2 = round2(isLong ? entry + 2 * width : entry - 2 * width) // +2R real target
  const rr = riskReward(entry, stopLoss, target2)

  const strengthPoints = volRatio >= 1.6 ? 3 : volRatio >= 1.2 ? 2 : 1
  const regimeBonus = regime.vixRegime === 'NORMAL' ? 1 : 0
  const { confidence, confidenceScore } = scoreConfidence({
    riskRewardRatio: rr,
    stopPctOfEntry: Math.abs(entry - stopLoss) / entry,
    strengthPoints,
    regimeBonus
  })

  const volNote = volAvg > 0 ? `Volume ${volRatio.toFixed(1)}× 10-day avg (adapted from intraday rule).` : ''
  const rationale =
    status === 'TRIGGERED'
      ? `[PROXY] Close broke prior-day ${isLong ? 'high' : 'low'} (${isLong ? orH.toFixed(0) : orL.toFixed(0)}). ${volNote} Move stop to entry at target1 (+1R); real target +2R.`
      : `[PROXY] Coiled inside prior-day range, within 0.25% of the ${isLong ? 'high' : 'low'}. Watching for a close beyond ${isLong ? orH.toFixed(0) : orL.toFixed(0)} on ≥1.2× volume.`

  return baseCall(ctx, {
    strategy: 'ORB',
    side,
    status,
    entry,
    stopLoss,
    target1,
    target2,
    riskRewardRatio: rr,
    rationale,
    isProxy: true,
    confidence,
    confidenceScore
  })
}
