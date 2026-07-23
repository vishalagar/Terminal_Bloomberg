/**
 * Technical indicators — pure, dependency-free functions over numeric arrays.
 *
 * Adapted from the India trading-bot spec's T07 ("this is where silent bugs
 * kill everything downstream"). Every function returns an array aligned 1:1
 * with the input length, with `null` in warm-up positions where the indicator
 * is not yet defined. No mutation of inputs; no I/O; no clock reads.
 *
 * Smoothing conventions match the spec exactly:
 *  - RSI, ATR, ADX use **Wilder** smoothing (alpha = 1/period), seeded with a
 *    simple average of the first `period` samples.
 *  - EMA uses the standard alpha = 2/(period+1), seeded with an SMA.
 *  - Supertrend uses Wilder ATR with the standard final-band carry-forward.
 */

/** Nullable numeric series, aligned to the source candle array. */
export type Series = (number | null)[]

/** Minimal OHLCV candle shape the indicators operate on. */
export interface OHLCV {
  time: number // epoch ms
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/** Simple moving average. `out[i]` is the mean of the trailing `period` closes ending at `i`. */
export function sma(values: number[], period: number): Series {
  if (period <= 0) throw new Error(`sma: period must be > 0, got ${period}`)
  const out: Series = new Array(values.length).fill(null)
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    if (i >= period) sum -= values[i - period]
    if (i >= period - 1) out[i] = sum / period
  }
  return out
}

/** Exponential moving average (alpha = 2/(period+1)), seeded with the SMA of the first `period` values. */
export function ema(values: number[], period: number): Series {
  if (period <= 0) throw new Error(`ema: period must be > 0, got ${period}`)
  const out: Series = new Array(values.length).fill(null)
  if (values.length < period) return out
  const alpha = 2 / (period + 1)
  let seed = 0
  for (let i = 0; i < period; i++) seed += values[i]
  let prev = seed / period
  out[period - 1] = prev
  for (let i = period; i < values.length; i++) {
    prev = values[i] * alpha + prev * (1 - alpha)
    out[i] = prev
  }
  return out
}

/**
 * Wilder's RSI. Seeds the first average gain/loss with a simple mean of the
 * first `period` deltas, then applies Wilder smoothing
 * (avg = (prevAvg*(period-1) + current)/period).
 */
export function rsiWilder(closes: number[], period: number): Series {
  if (period <= 0) throw new Error(`rsi: period must be > 0, got ${period}`)
  const out: Series = new Array(closes.length).fill(null)
  if (closes.length <= period) return out

  let gainSum = 0
  let lossSum = 0
  for (let i = 1; i <= period; i++) {
    const delta = closes[i] - closes[i - 1]
    if (delta >= 0) gainSum += delta
    else lossSum -= delta
  }
  let avgGain = gainSum / period
  let avgLoss = lossSum / period
  out[period] = rsiFrom(avgGain, avgLoss)

  for (let i = period + 1; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1]
    const gain = delta > 0 ? delta : 0
    const loss = delta < 0 ? -delta : 0
    avgGain = (avgGain * (period - 1) + gain) / period
    avgLoss = (avgLoss * (period - 1) + loss) / period
    out[i] = rsiFrom(avgGain, avgLoss)
  }
  return out
}

function rsiFrom(avgGain: number, avgLoss: number): number {
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100
  const rs = avgGain / avgLoss
  return 100 - 100 / (1 + rs)
}

/** True range for candle `i` (needs the prior close). */
function trueRange(candles: OHLCV[], i: number): number {
  const { high, low } = candles[i]
  if (i === 0) return high - low
  const prevClose = candles[i - 1].close
  return Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose))
}

/** Wilder's ATR: first value = simple mean of the first `period` true ranges, then Wilder-smoothed. */
export function atrWilder(candles: OHLCV[], period: number): Series {
  if (period <= 0) throw new Error(`atr: period must be > 0, got ${period}`)
  const out: Series = new Array(candles.length).fill(null)
  if (candles.length <= period) return out

  let sum = 0
  // TR is defined from index 1 (needs a prior close); seed over TR[1..period].
  for (let i = 1; i <= period; i++) sum += trueRange(candles, i)
  let atr = sum / period
  out[period] = atr
  for (let i = period + 1; i < candles.length; i++) {
    atr = (atr * (period - 1) + trueRange(candles, i)) / period
    out[i] = atr
  }
  return out
}

/**
 * Wilder's ADX (with +DI / -DI). Returns the ADX series only, which is what
 * the strategies gate on. Uses Wilder smoothing throughout.
 */
export function adxWilder(candles: OHLCV[], period: number): Series {
  if (period <= 0) throw new Error(`adx: period must be > 0, got ${period}`)
  const n = candles.length
  const out: Series = new Array(n).fill(null)
  if (n <= 2 * period) return out

  const plusDM: number[] = new Array(n).fill(0)
  const minusDM: number[] = new Array(n).fill(0)
  const tr: number[] = new Array(n).fill(0)
  for (let i = 1; i < n; i++) {
    const upMove = candles[i].high - candles[i - 1].high
    const downMove = candles[i - 1].low - candles[i].low
    plusDM[i] = upMove > downMove && upMove > 0 ? upMove : 0
    minusDM[i] = downMove > upMove && downMove > 0 ? downMove : 0
    tr[i] = trueRange(candles, i)
  }

  // Wilder-smoothed sums seeded over indices 1..period.
  let smPlus = 0
  let smMinus = 0
  let smTR = 0
  for (let i = 1; i <= period; i++) {
    smPlus += plusDM[i]
    smMinus += minusDM[i]
    smTR += tr[i]
  }

  const dx: number[] = new Array(n).fill(NaN)
  for (let i = period + 1; i < n; i++) {
    smPlus = smPlus - smPlus / period + plusDM[i]
    smMinus = smMinus - smMinus / period + minusDM[i]
    smTR = smTR - smTR / period + tr[i]
    const plusDI = smTR === 0 ? 0 : (100 * smPlus) / smTR
    const minusDI = smTR === 0 ? 0 : (100 * smMinus) / smTR
    const diSum = plusDI + minusDI
    dx[i] = diSum === 0 ? 0 : (100 * Math.abs(plusDI - minusDI)) / diSum
  }

  // ADX = Wilder-smoothed DX. First ADX = mean of the first `period` DX values
  // (which begin at index period+1), then Wilder-smoothed.
  const firstDxIdx = period + 1
  const firstAdxIdx = firstDxIdx + period - 1
  if (firstAdxIdx >= n) return out
  let sum = 0
  for (let i = firstDxIdx; i < firstDxIdx + period; i++) sum += dx[i]
  let adx = sum / period
  out[firstAdxIdx] = adx
  for (let i = firstAdxIdx + 1; i < n; i++) {
    adx = (adx * (period - 1) + dx[i]) / period
    out[i] = adx
  }
  return out
}

export interface SupertrendPoint {
  value: number
  /** 1 = uptrend (support line below price), -1 = downtrend (resistance above). */
  direction: 1 | -1
}

/**
 * Supertrend(period, multiplier). Standard ATR-band construction with
 * final-band carry-forward. Returns per-candle { value, direction }; warm-up
 * positions (before ATR is defined) are `null`.
 */
export function supertrend(candles: OHLCV[], period: number, multiplier: number): (SupertrendPoint | null)[] {
  const n = candles.length
  const out: (SupertrendPoint | null)[] = new Array(n).fill(null)
  const atr = atrWilder(candles, period)

  let finalUpper = 0
  let finalLower = 0
  let prev: SupertrendPoint | null = null
  for (let i = 0; i < n; i++) {
    const a = atr[i]
    if (a == null) continue
    const mid = (candles[i].high + candles[i].low) / 2
    const basicUpper = mid + multiplier * a
    const basicLower = mid - multiplier * a
    const prevClose = candles[i - 1]?.close ?? candles[i].close

    if (prev == null) {
      finalUpper = basicUpper
      finalLower = basicLower
      // Seed direction from where close sits relative to the bands.
      const dir: 1 | -1 = candles[i].close <= finalUpper ? -1 : 1
      prev = { value: dir === 1 ? finalLower : finalUpper, direction: dir }
      out[i] = prev
      continue
    }

    finalUpper = basicUpper < finalUpper || prevClose > finalUpper ? basicUpper : finalUpper
    finalLower = basicLower > finalLower || prevClose < finalLower ? basicLower : finalLower

    let direction: 1 | -1 = prev.direction
    if (prev.direction === -1 && candles[i].close > finalUpper) direction = 1
    else if (prev.direction === 1 && candles[i].close < finalLower) direction = -1

    const value = direction === 1 ? finalLower : finalUpper
    prev = { value, direction }
    out[i] = prev
  }
  return out
}

/** Convenience: the last non-null value of a series, or null if none. */
export function lastDefined(series: Series): number | null {
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i] != null) return series[i]
  }
  return null
}
