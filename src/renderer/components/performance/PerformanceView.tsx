import { useEffect, useMemo, useState } from 'react'
import { computeStats } from '@shared/performanceMath'
import type { PortfolioPerformanceStats } from '@shared/types'
import { usePerformanceStore } from '@renderer/stores/performanceStore'
import { usePortfolioStore } from '@renderer/stores/portfolioStore'
import { LineChart, type LineChartSelection } from '@renderer/components/common/LineChart'
import { StatTile } from '@renderer/components/common/StatTile'
import { RangePicker } from './RangePicker'
import { ContributorsTable } from './ContributorsTable'
import styles from './PerformanceView.module.css'

/**
 * Top-level PERFORMANCE view (spec: `tasks/plan-telegram-bot.md` sibling —
 * see `starry-coalescing-narwhal.md` plan). Mirrors `CallsView.tsx`'s shape:
 * header strip, hero + stat grid, chart card, warnings row, contributors.
 *
 * The series is an APPROXIMATE reconstruction (current quantities × historical
 * closes, counted from each holding's `createdAt`) — the disclaimer under the
 * chart says so explicitly. Drag-selecting a sub-range of the chart recomputes
 * every stat via the exact same `@shared/performanceMath` used for the full
 * range, so the numbers can never drift between the two.
 */

function money(n: number, currency: 'USD' | 'INR'): string {
  const symbol = currency === 'USD' ? '$' : '₹'
  const sign = n > 0 ? '+' : n < 0 ? '−' : ''
  return `${sign}${symbol}${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function moneyPlain(n: number, currency: 'USD' | 'INR'): string {
  const symbol = currency === 'USD' ? '$' : '₹'
  return `${symbol}${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function pct(n: number): string {
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`
}

function direction(n: number): 'up' | 'down' | 'flat' {
  return n > 0 ? 'up' : n < 0 ? 'down' : 'flat'
}

function fmtDate(t: number): string {
  return new Date(t).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' })
}

function fmtChartTime(t: number): string {
  return new Date(t).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: '2-digit' })
}

function StatGrid({ stats, currency }: { stats: PortfolioPerformanceStats; currency: 'USD' | 'INR' }): JSX.Element {
  return (
    <div className={styles.statGrid}>
      <StatTile
        label="Return (time-weighted)"
        value={pct(stats.returnPercent)}
        direction={direction(stats.returnPercent)}
      />
      <StatTile
        label="Value change"
        value={money(stats.valueChange, currency)}
        sub={pct(stats.valueChangePercent)}
        direction={direction(stats.valueChange)}
      />
      <StatTile
        label="P&L over range"
        value={money(stats.pnlChange, currency)}
        direction={direction(stats.pnlChange)}
      />
      <StatTile
        label="Best day"
        value={stats.bestDay ? pct(stats.bestDay.changePercent) : '—'}
        sub={stats.bestDay ? fmtDate(stats.bestDay.t) : undefined}
        direction="up"
      />
      <StatTile
        label="Worst day"
        value={stats.worstDay ? pct(stats.worstDay.changePercent) : '—'}
        sub={stats.worstDay ? fmtDate(stats.worstDay.t) : undefined}
        direction="down"
      />
      <StatTile
        label="Max drawdown"
        value={stats.maxDrawdown ? pct(stats.maxDrawdown.percent) : '—'}
        sub={
          stats.maxDrawdown ? (stats.maxDrawdown.ongoing ? 'ongoing' : `${stats.maxDrawdown.durationDays}d`) : undefined
        }
        direction="down"
      />
      <StatTile label="Volatility (ann.)" value={`${stats.volatilityAnnualizedPercent.toFixed(1)}%`} />
      <StatTile label="CAGR" value={stats.cagrPercent != null ? pct(stats.cagrPercent) : '—'} />
      <StatTile
        label="Trading days"
        value={String(stats.tradingDays)}
        sub={`${stats.positiveDays}↑ / ${stats.negativeDays}↓`}
      />
    </div>
  )
}

export function PerformanceView(): JSX.Element {
  const { preset, customStart, customEnd, currency, data, loading, error, setRange, setCurrency, load } =
    usePerformanceStore()
  const holdings = usePortfolioStore((s) => s.holdings)
  const holdingsKey = holdings.map((h) => h.id).join(',')
  const [selection, setSelection] = useState<LineChartSelection | null>(null)

  useEffect(() => {
    setSelection(null)
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdingsKey])

  const series = useMemo(() => data?.series.find((s) => s.currency === currency) ?? null, [data, currency])

  const subStats = useMemo(() => {
    if (!series || !selection) return null
    return computeStats(series.points.slice(selection.loIdx, selection.hiIdx + 1))
  }, [series, selection])

  const activeStats = subStats ?? series?.stats ?? null
  const chartPoints = series?.points.map((p) => ({ t: p.t, value: p.value })) ?? []

  function selectionRangeLabel(): string | null {
    if (!selection || !series) return null
    const from = series.points[selection.loIdx]
    const to = series.points[selection.hiIdx]
    return `${fmtDate(from.t)} → ${fmtDate(to.t)}`
  }

  return (
    <div className={styles.view}>
      <div className={styles.header}>
        <span className={styles.title}>PERFORMANCE</span>
        <RangePicker preset={preset} customStart={customStart} customEnd={customEnd} onChange={setRange} />
        {data && data.series.length > 1 && (
          <div className={styles.currencyToggle}>
            {data.series.map((s) => (
              <button
                key={s.currency}
                type="button"
                className={`${styles.currencyPill} ${currency === s.currency ? styles.currencyPillActive : ''}`}
                onClick={() => setCurrency(s.currency)}
              >
                {s.currency}
              </button>
            ))}
          </div>
        )}
        <div className={styles.spacer} />
        {data?.computedAt && <span className={styles.computedAt}>Updated {fmtDate(data.computedAt)}</span>}
        <button className={styles.refreshButton} onClick={() => void load(true)} disabled={loading}>
          {loading ? 'REFRESHING…' : 'REFRESH'}
        </button>
      </div>

      {loading && !data ? (
        <div className={styles.empty}>Loading portfolio history…</div>
      ) : error && !series ? (
        <div className={styles.empty}>{error}</div>
      ) : !series ? (
        <div className={styles.empty}>Add a holding to see performance.</div>
      ) : (
        <>
          {activeStats && (
            <div className={styles.hero}>
              <StatTile
                label={selection ? `${series.currency} VALUE (selection)` : `${series.currency} VALUE`}
                value={moneyPlain(series.points[series.points.length - 1].value, series.currency)}
                sub={selectionRangeLabel() ?? undefined}
                size="lg"
              />
            </div>
          )}

          {activeStats && <StatGrid stats={activeStats} currency={series.currency} />}

          <div className={styles.chartCard}>
            <LineChart
              points={chartPoints}
              height="var(--chart-h-lg)"
              formatValue={(v) => moneyPlain(v, series.currency)}
              formatTime={fmtChartTime}
              onSelectionChange={setSelection}
              ariaLabel="Portfolio value history"
            />
            <p className={styles.disclaimer}>
              Approximate — reconstructed from each holding&apos;s current quantity × historical closes, counted from
              the date it was added. Not a record of past trades.
              {series.endpointIsLive && ' Latest point uses live prices.'}
            </p>
          </div>

          {(data!.failedSymbols.length > 0 || data!.partialSymbols.length > 0) && (
            <div className={styles.warnings}>
              {data!.failedSymbols.length > 0 && (
                <span className={styles.warning}>
                  Couldn&apos;t load history for {data!.failedSymbols.map((f) => f.yahooSymbol).join(', ')} — excluded.
                </span>
              )}
              {data!.partialSymbols.map((p) => (
                <span key={p.yahooSymbol} className={styles.warning}>
                  {p.yahooSymbol} counted from {fmtDate(p.from)}.
                </span>
              ))}
            </div>
          )}

          <ContributorsTable contributors={series.contributors} currency={series.currency} />
        </>
      )}
    </div>
  )
}
