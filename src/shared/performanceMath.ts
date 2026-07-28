import type { PortfolioDayMove, PortfolioDrawdown, PortfolioPerformanceStats, PortfolioSeriesPoint } from './types'

/**
 * Pure stat math for the Portfolio Performance view — no I/O, no Node/DOM
 * APIs, importable from both the main process (`portfolioHistoryService.ts`,
 * full-range stats) and the renderer (`LineChart`'s drag-select sub-range
 * recompute, via the exact same code path so the numbers can never drift).
 *
 * All percentages are in percent units (e.g. 12.34), matching
 * `portfolioStore.ts`'s `computePortfolio`'s `pnlPercent` convention.
 */

const MS_PER_DAY = 86_400_000
const TRADING_DAYS_PER_YEAR = 252
const MIN_DAYS_FOR_CAGR = 180

/**
 * Flow-adjusted daily return, Modified-Dietz style: a holding entering the
 * series (its `createdAt` cutoff) raises `value` without being performance,
 * so the day's own investment inflow (`flow`) is subtracted before dividing.
 * `returns[0]` is always 0 (no prior day to compare against).
 */
export function computeDailyReturns(points: PortfolioSeriesPoint[]): number[] {
  const returns: number[] = [0]
  for (let i = 1; i < points.length; i++) {
    const prevValue = points[i - 1].value
    const flow = points[i].invested - points[i - 1].invested
    returns.push(prevValue > 0 ? (points[i].value - prevValue - flow) / prevValue : 0)
  }
  return returns
}

function computeDrawdown(points: PortfolioSeriesPoint[], returns: number[]): PortfolioDrawdown | null {
  if (points.length < 2) return null

  // Computed on the time-weighted-return index, not raw value, so a newly
  // added holding can't manufacture a fake drawdown.
  const index: number[] = [1]
  for (let i = 1; i < returns.length; i++) {
    index.push(index[i - 1] * (1 + returns[i]))
  }

  let peakIdx = 0
  let worst = { ddPercent: 0, peakIdx: 0, troughIdx: 0 }
  for (let i = 1; i < index.length; i++) {
    if (index[i] > index[peakIdx]) peakIdx = i
    const dd = index[i] / index[peakIdx] - 1
    if (dd < worst.ddPercent) worst = { ddPercent: dd, peakIdx, troughIdx: i }
  }

  if (worst.ddPercent === 0) return null

  const ongoing = !index.slice(worst.troughIdx + 1).some((v) => v >= index[worst.peakIdx])

  return {
    percent: worst.ddPercent * 100,
    peakT: points[worst.peakIdx].t,
    troughT: points[worst.troughIdx].t,
    peakValue: points[worst.peakIdx].value,
    troughValue: points[worst.troughIdx].value,
    durationDays: Math.round((points[worst.troughIdx].t - points[worst.peakIdx].t) / MS_PER_DAY),
    ongoing
  }
}

function dayMove(points: PortfolioSeriesPoint[], returns: number[], idx: number): PortfolioDayMove {
  return {
    t: points[idx].t,
    changeAbs: points[idx].value - points[idx - 1].value - (points[idx].invested - points[idx - 1].invested),
    changePercent: returns[idx] * 100
  }
}

/** Full stat set for a bucket's (possibly drag-selected sub-range) point series. `< 2` points → `null`. */
export function computeStats(points: PortfolioSeriesPoint[]): PortfolioPerformanceStats | null {
  if (points.length < 2) return null

  const returns = computeDailyReturns(points)
  const startValue = points[0].value
  const endValue = points[points.length - 1].value
  const startInvested = points[0].invested
  const endInvested = points[points.length - 1].invested

  const valueChange = endValue - startValue
  const netInvestedChange = endInvested - startInvested
  const pnlChange = endValue - endInvested - (startValue - startInvested)

  const returnPercent = (returns.slice(1).reduce((acc, r) => acc * (1 + r), 1) - 1) * 100
  const valueChangePercent = startValue !== 0 ? (valueChange / startValue) * 100 : 0

  let bestDay: PortfolioDayMove | null = null
  let worstDay: PortfolioDayMove | null = null
  for (let i = 1; i < points.length; i++) {
    const move = dayMove(points, returns, i)
    if (!bestDay || move.changePercent > bestDay.changePercent) bestDay = move
    if (!worstDay || move.changePercent < worstDay.changePercent) worstDay = move
  }

  const dailyReturns = returns.slice(1)
  const mean = dailyReturns.length > 0 ? dailyReturns.reduce((a, b) => a + b, 0) / dailyReturns.length : 0
  const variance =
    dailyReturns.length > 1 ? dailyReturns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (dailyReturns.length - 1) : 0
  const volatilityDailyPercent = Math.sqrt(variance) * 100
  const volatilityAnnualizedPercent = volatilityDailyPercent * Math.sqrt(TRADING_DAYS_PER_YEAR)

  const spanDays = (points[points.length - 1].t - points[0].t) / MS_PER_DAY
  const cagrPercent =
    spanDays >= MIN_DAYS_FOR_CAGR && startValue > 0 ? ((1 + returnPercent / 100) ** (365 / spanDays) - 1) * 100 : null

  let high = points[0]
  let low = points[0]
  for (const p of points) {
    if (p.value > high.value) high = p
    if (p.value < low.value) low = p
  }

  const positiveDays = dailyReturns.filter((r) => r > 0).length
  const negativeDays = dailyReturns.filter((r) => r < 0).length

  return {
    startValue,
    endValue,
    valueChange,
    valueChangePercent,
    pnlChange,
    netInvestedChange,
    returnPercent,
    cagrPercent,
    bestDay,
    worstDay,
    maxDrawdown: computeDrawdown(points, returns),
    volatilityDailyPercent,
    volatilityAnnualizedPercent,
    highValue: high.value,
    highT: high.t,
    lowValue: low.value,
    lowT: low.t,
    tradingDays: points.length,
    positiveDays,
    negativeDays
  }
}

/** Simple (non-flow-adjusted) return between two points — used by chart drag-select
 *  labels where a quick "what did this stretch do" number matters more than flow purity. */
export function simpleReturn(fromValue: number, toValue: number): { diff: number; percent: number } {
  const diff = toValue - fromValue
  return { diff, percent: fromValue !== 0 ? (diff / fromValue) * 100 : 0 }
}
