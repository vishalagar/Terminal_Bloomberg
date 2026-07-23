import type { CallConfidence, RegimeContext, TradeCall } from '@shared/types'
import type { FnoInstrument } from '../universe'
import type { OHLCV } from '../ta'

/**
 * Shared plumbing for the three strategy generators: the per-instrument input
 * context, deterministic confidence scoring (spec §1.7), and small numeric
 * helpers. Everything here is pure.
 */

export interface StrategyContext {
  instrument: FnoInstrument
  candles: OHLCV[]
  regime: RegimeContext
  /** Live/last price for the instrument, or null if unavailable this cycle. */
  currentPrice: number | null
  /** Compute timestamp (epoch ms), stamped onto every emitted call. */
  now: number
}

/** Round a price to 2 decimals (paise). */
export function round2(n: number): number {
  return Math.round(n * 100) / 100
}

/** Absolute risk:reward, one decimal. */
export function riskReward(entry: number, stop: number, target: number): number {
  const risk = Math.abs(entry - stop)
  if (risk === 0) return 0
  return Math.round((Math.abs(target - entry) / risk) * 10) / 10
}

export interface ConfidenceInput {
  riskRewardRatio: number
  /** |entry − stop| / entry, as a fraction (e.g. 0.02 = 2%). */
  stopPctOfEntry: number
  /** Strategy-specific momentum/extremity points, 0–3 (spec §1.7c). */
  strengthPoints: number
  /** Regime-alignment bonus, 0 or 1 (spec §1.7d). */
  regimeBonus: number
}

/** Deterministic 0–10 confidence score → HIGH/MED/LOW (spec §1.7). */
export function scoreConfidence(input: ConfidenceInput): {
  confidence: CallConfidence
  confidenceScore: number
} {
  let score = 0

  // (a) Risk:reward
  const rr = input.riskRewardRatio
  if (rr >= 2.5) score += 3
  else if (rr >= 1.5) score += 2
  else if (rr >= 1.0) score += 1

  // (b) Stop distance as % of entry — tighter = more conviction
  const stopPct = input.stopPctOfEntry * 100
  if (stopPct <= 1.5) score += 2
  else if (stopPct <= 3.0) score += 1

  // (c) + (d)
  score += Math.max(0, Math.min(3, input.strengthPoints))
  score += input.regimeBonus > 0 ? 1 : 0

  score = Math.max(0, Math.min(10, score))
  const confidence: CallConfidence = score >= 7 ? 'HIGH' : score >= 4 ? 'MED' : 'LOW'
  return { confidence, confidenceScore: score }
}

/** Build a stable call id from its defining fields. */
export function callId(strategy: string, yahooSymbol: string, generatedAt: number): string {
  return `${strategy}-${yahooSymbol}-${generatedAt}`
}

/** The strategy-specific fields each generator supplies; the rest are filled from context. */
export type CallFields = Pick<
  TradeCall,
  | 'strategy'
  | 'side'
  | 'status'
  | 'entry'
  | 'stopLoss'
  | 'target1'
  | 'target2'
  | 'riskRewardRatio'
  | 'rationale'
  | 'isProxy'
  | 'confidence'
  | 'confidenceScore'
>

/** Assemble a full TradeCall from a strategy's fields + the per-instrument context. */
export function baseCall(ctx: StrategyContext, fields: CallFields): TradeCall {
  const { instrument, currentPrice, now } = ctx
  return {
    id: callId(fields.strategy, instrument.yahooSymbol, now),
    symbol: instrument.symbol,
    displayName: instrument.displayName,
    yahooSymbol: instrument.yahooSymbol,
    instrumentType: instrument.type,
    currentPrice,
    generatedAt: now,
    ...fields
  }
}
