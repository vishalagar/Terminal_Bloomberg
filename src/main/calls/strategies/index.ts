import type { RegimeContext, TradeCall } from '@shared/types'
import { isStrategyGated } from '../regime'
import type { FnoInstrument } from '../universe'
import type { OHLCV } from '../ta'
import { generateOrb } from './orb'
import { generateRsi2 } from './rsi2'
import { generateEmaTrend } from './emaTrend'
import type { StrategyContext } from './shared'

/**
 * Runs the three strategy generators over one instrument, honoring the regime
 * gate (a gated strategy emits no new calls), and provides the default ranking
 * used by the Calls view (spec §1.8).
 */

const STATUS_RANK: Record<TradeCall['status'], number> = { TRIGGERED: 0, ACTIVE: 0, WATCH: 1 }
const CONFIDENCE_RANK: Record<TradeCall['confidence'], number> = { HIGH: 0, MED: 1, LOW: 2 }

export function runStrategies(
  instrument: FnoInstrument,
  candles: OHLCV[],
  regime: RegimeContext,
  currentPrice: number | null,
  now: number
): TradeCall[] {
  const ctx: StrategyContext = { instrument, candles, regime, currentPrice, now }
  const out: TradeCall[] = []

  if (!isStrategyGated('ORB', regime)) {
    const c = generateOrb(ctx)
    if (c) out.push(c)
  }
  if (!isStrategyGated('RSI2', regime)) {
    const c = generateRsi2(ctx)
    if (c) out.push(c)
  }
  if (!isStrategyGated('EMA_TREND', regime)) {
    const c = generateEmaTrend(ctx)
    if (c) out.push(c)
  }
  return out
}

/** Default table order: status → confidence → R:R desc → newest first (spec §1.8). */
export function sortCalls(calls: TradeCall[]): TradeCall[] {
  return [...calls].sort((a, b) => {
    const s = STATUS_RANK[a.status] - STATUS_RANK[b.status]
    if (s !== 0) return s
    const c = CONFIDENCE_RANK[a.confidence] - CONFIDENCE_RANK[b.confidence]
    if (c !== 0) return c
    if (b.riskRewardRatio !== a.riskRewardRatio) return b.riskRewardRatio - a.riskRewardRatio
    return b.generatedAt - a.generatedAt
  })
}
