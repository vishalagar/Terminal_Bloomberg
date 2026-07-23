import type { TradeCall } from '@shared/types'
import { atrWilder, lastDefined, rsiWilder, sma } from '../ta'
import { baseCall, riskReward, round2, scoreConfidence, type StrategyContext } from './shared'

/**
 * S2 "RSI2-Dip" — short-term mean reversion, long-only, cash/F&O stocks, daily.
 * Buys 2-day oversold dips *within* an uptrend (Close > SMA200). ORB spec §1.5.
 *
 * Emits at most one call per instrument: ACTIVE when the full entry condition is
 * met on the latest completed close, WATCH when oversold-and-building but not yet
 * confirmed. Indices are skipped (this is a stock strategy).
 */

const RSI_PERIOD = 2
const SMA_LONG = 200
const SMA_EXIT = 5
const ATR_PERIOD = 14
const ATR_STOP_MULT = 2.5
const VIX_GATE = 24

export function generateRsi2(ctx: StrategyContext): TradeCall | null {
  const { instrument, candles, regime } = ctx
  if (instrument.type !== 'STOCK') return null
  if (candles.length <= SMA_LONG + 2) return null

  // Strategy-level regime gate: VIX ≤ 24 (the FII half is inert in v1). Note the
  // shared regime PANIC gate is also enforced by the service before calling us.
  if (regime.vixValue != null && regime.vixValue > VIX_GATE) return null

  const closes = candles.map((c) => c.close)
  const t = closes.length - 1

  const rsi = lastDefined(rsiWilder(closes, RSI_PERIOD))
  const s200 = lastDefined(sma(closes, SMA_LONG))
  const s5 = lastDefined(sma(closes, SMA_EXIT))
  const atr = lastDefined(atrWilder(candles, ATR_PERIOD))
  if (rsi == null || s200 == null || s5 == null || atr == null || atr <= 0) return null

  const close = closes[t]
  if (close <= s200) return null // only buy dips in uptrends

  const twoDownCloses = closes[t] < closes[t - 1] && closes[t - 1] < closes[t - 2]
  const isActive = rsi < 10 && twoDownCloses
  const isWatch = !isActive && rsi < 15
  if (!isActive && !isWatch) return null

  const entry = round2(close)
  const stopLoss = round2(entry - ATR_STOP_MULT * atr)
  // S2's exit is a *condition* (Close > SMA5), not a fixed price. We surface the
  // current SMA5 as target1 so the table has a number, and say so in rationale.
  const target1 = round2(s5)
  const rr = riskReward(entry, stopLoss, target1)

  // Confidence: (c) RSI2 extremity, (d) NIFTY above its 200-DMA.
  const strengthPoints = rsi < 5 ? 3 : rsi < 8 ? 2 : 1
  const regimeBonus = regime.niftyAboveSma200 === true ? 1 : 0
  const { confidence, confidenceScore } = scoreConfidence({
    riskRewardRatio: rr,
    stopPctOfEntry: Math.abs(entry - stopLoss) / entry,
    strengthPoints,
    regimeBonus
  })

  const rationale = isActive
    ? `RSI(2)=${rsi.toFixed(1)} in an uptrend (above 200-DMA), 2 down closes. Exit on close above SMA5 (currently ${target1}) — this level moves daily. Hard stop 2.5×ATR.`
    : `Oversold and building: RSI(2)=${rsi.toFixed(1)}, above 200-DMA. Not yet 2 confirmed down closes / RSI<10. Watching for the dip to complete.`

  return baseCall(ctx, {
    strategy: 'RSI2',
    side: 'LONG',
    status: isActive ? 'ACTIVE' : 'WATCH',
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
