import type { RegimeContext, TrendRegime, VixRegime } from '@shared/types'
import { adxWilder, lastDefined, sma, type OHLCV } from './ta'

/**
 * Shared regime engine (India trading-bot spec §1.4, adapted to daily Yahoo
 * data). Pure: takes the NIFTY + VIX daily histories and the previously-stored
 * trend regime (for ADX hysteresis), returns a fresh RegimeContext. No I/O.
 *
 * FII bias is hardcoded NEUTRAL — there is no FII/DII data source in v1, so the
 * "FII NEGATIVE" half of every gate is inert (documented, not silently
 * ignored). VIX uses the previous completed daily close.
 */

const ADX_PERIOD = 14
const SMA_LONG = 200

function vixRegimeFor(vix: number): VixRegime {
  if (vix < 13) return 'LOW'
  if (vix <= 20) return 'NORMAL'
  if (vix <= 28) return 'HIGH'
  return 'PANIC'
}

/**
 * Trend regime with hysteresis: flip to TRENDING at ADX ≥ 25, revert to RANGING
 * only when ADX < 20 (prevents flip-flopping in the 20–25 band).
 */
function trendRegimeFor(adx: number | null, prev: TrendRegime): TrendRegime {
  if (adx == null) return prev
  if (prev === 'TRENDING') return adx < 20 ? 'RANGING' : 'TRENDING'
  return adx >= 25 ? 'TRENDING' : 'RANGING'
}

export interface RegimeInput {
  niftyCandles: OHLCV[]
  vixCandles: OHLCV[]
  prevTrendRegime: TrendRegime
}

export function computeRegime({ niftyCandles, vixCandles, prevTrendRegime }: RegimeInput): RegimeContext {
  const vixValue = vixCandles.length > 0 ? vixCandles[vixCandles.length - 1].close : null
  const niftyAdx = niftyCandles.length > 0 ? lastDefined(adxWilder(niftyCandles, ADX_PERIOD)) : null

  let niftyAboveSma200: boolean | null = null
  if (niftyCandles.length > SMA_LONG) {
    const s200 = lastDefined(
      sma(
        niftyCandles.map((c) => c.close),
        SMA_LONG
      )
    )
    const lastClose = niftyCandles[niftyCandles.length - 1].close
    if (s200 != null) niftyAboveSma200 = lastClose > s200
  }

  const vixRegime: VixRegime = vixValue != null ? vixRegimeFor(vixValue) : 'NORMAL'
  const trendRegime = trendRegimeFor(niftyAdx, prevTrendRegime)

  // Gating (spec §1.4). We surface *why* a strategy is off rather than silently
  // suppressing it. Event-blackout gating is not enforced in v1 (no calendar).
  const gatedOff: string[] = []
  if (vixRegime === 'PANIC') {
    gatedOff.push('ORB & RSI2 OFF — VIX in PANIC (>28)')
  } else if (vixValue != null && vixValue < 12) {
    gatedOff.push('ORB OFF — VIX below 12 (no breakout energy)')
  }

  return {
    vixRegime,
    vixValue,
    trendRegime,
    niftyAdx,
    fiiBias: 'NEUTRAL',
    niftyAboveSma200,
    gatedOff
  }
}

/** Whether a given strategy may emit *new* calls under the current regime (spec §1.4 matrix). */
export function isStrategyGated(strategy: 'ORB' | 'RSI2' | 'EMA_TREND', regime: RegimeContext): boolean {
  if (regime.vixRegime === 'PANIC') return strategy === 'ORB' || strategy === 'RSI2'
  if (regime.vixValue != null && regime.vixValue < 12) return strategy === 'ORB'
  return false
}
