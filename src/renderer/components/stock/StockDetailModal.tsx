import { useEffect, useState } from 'react'
import type { DetailRange, EarningsQuarter, StockDetail } from '@shared/types'
import { Modal } from '@renderer/components/common/Modal'
import styles from './StockDetailModal.module.css'

/**
 * Click a symbol anywhere (portfolio, watchlist, ticker tape) to open this.
 * Price-history line chart (1D/1M/6M) + day/52-week stats always render from
 * the reliable chart endpoint; market cap / P/E / quarterly earnings / next
 * earnings + dividend dates come from the brittle quoteSummary endpoint and
 * degrade to an "extended data unavailable" note when it's down.
 */

const RANGES: DetailRange[] = ['1D', '1M', '6M']

function sym(currency: 'USD' | 'INR' | null): string {
  return currency === 'INR' ? '₹' : '$'
}

function fmtPrice(n: number | null, currency: 'USD' | 'INR' | null): string {
  return n == null
    ? '—'
    : `${sym(currency)}${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtCompact(n: number | null): string {
  if (n == null) return '—'
  const abs = Math.abs(n)
  if (abs >= 1e12) return `${(n / 1e12).toFixed(2)}T`
  if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`
  if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`
  if (abs >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return String(n)
}

function PriceChart({ points, up }: { points: StockDetail['points']; up: boolean }): JSX.Element {
  if (points.length < 2) {
    return <div className={styles.chartEmpty}>No price history for this range.</div>
  }
  const W = 640
  const H = 180
  const pad = 6
  const prices = points.map((p) => p.price)
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  const span = max - min || 1
  const x = (i: number): number => pad + (i / (points.length - 1)) * (W - 2 * pad)
  const y = (v: number): number => pad + (1 - (v - min) / span) * (H - 2 * pad)
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.price).toFixed(1)}`).join(' ')
  const area = `${line} L${x(points.length - 1).toFixed(1)} ${H - pad} L${x(0).toFixed(1)} ${H - pad} Z`
  const color = up ? 'var(--up)' : 'var(--down)'

  return (
    <svg
      className={styles.chart}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="Price history"
    >
      <path d={area} fill={color} opacity={0.08} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function EarningsChart({ earnings }: { earnings: EarningsQuarter[] }): JSX.Element | null {
  const withEps = earnings.filter((q) => q.epsActual != null)
  if (withEps.length === 0) return null
  const vals = withEps.flatMap((q) => [q.epsActual ?? 0, q.epsEstimate ?? 0])
  const max = Math.max(...vals, 0.01)

  return (
    <div className={styles.earnings}>
      <div className={styles.subLabel}>EPS — ACTUAL vs ESTIMATE</div>
      <div className={styles.bars}>
        {withEps.map((q) => {
          const beat = (q.epsActual ?? 0) >= (q.epsEstimate ?? 0)
          return (
            <div
              key={q.label}
              className={styles.barGroup}
              title={`${q.label}: actual ${q.epsActual ?? '—'}, est ${q.epsEstimate ?? '—'}`}
            >
              <div className={styles.barPair}>
                <span
                  className={`${styles.bar} ${beat ? styles.barUp : styles.barDown}`}
                  style={{ height: `${Math.max(2, ((q.epsActual ?? 0) / max) * 100)}%` }}
                />
                <span
                  className={styles.barEst}
                  style={{ height: `${Math.max(2, ((q.epsEstimate ?? 0) / max) * 100)}%` }}
                />
              </div>
              <span className={styles.barLabel}>{q.label}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function StockDetailModal({ yahooSymbol, onClose }: { yahooSymbol: string; onClose: () => void }): JSX.Element {
  const [range, setRange] = useState<DetailRange>('1M')
  const [detail, setDetail] = useState<StockDetail | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    window.api.stock
      .detail(yahooSymbol, range)
      .then((d) => {
        if (!cancelled) setDetail(d)
      })
      .catch(() => {
        if (!cancelled) setDetail(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [yahooSymbol, range])

  const up = (detail?.change ?? 0) >= 0
  const f = detail?.fundamentals ?? null

  return (
    <Modal title={detail ? `${detail.symbol} · ${detail.exchange}` : yahooSymbol} onClose={onClose}>
      <div className={styles.wrap}>
        <div className={styles.head}>
          <div className={styles.name}>{detail?.name ?? ''}</div>
          <div className={styles.priceRow}>
            <span className={styles.price}>{fmtPrice(detail?.price ?? null, detail?.currency ?? null)}</span>
            {detail?.changePercent != null && (
              <span className={up ? styles.up : styles.down}>
                {detail.change != null
                  ? `${up ? '+' : '−'}${sym(detail.currency)}${Math.abs(detail.change).toFixed(2)}`
                  : ''}{' '}
                ({up ? '+' : ''}
                {detail.changePercent.toFixed(2)}%)
              </span>
            )}
          </div>
        </div>

        <div className={styles.rangeTabs}>
          {RANGES.map((r) => (
            <button
              key={r}
              className={`${styles.rangeTab} ${range === r ? styles.rangeActive : ''}`}
              onClick={() => setRange(r)}
            >
              {r}
            </button>
          ))}
        </div>

        {loading && !detail ? (
          <div className={styles.chartEmpty}>Loading…</div>
        ) : detail?.error ? (
          <div className={styles.chartEmpty}>Couldn’t load chart: {detail.error}</div>
        ) : detail ? (
          <PriceChart points={detail.points} up={up} />
        ) : (
          <div className={styles.chartEmpty}>No data.</div>
        )}

        {detail && (
          <div className={styles.statGrid}>
            <Stat
              label="DAY RANGE"
              value={
                detail.stats.dayLow != null && detail.stats.dayHigh != null
                  ? `${detail.stats.dayLow.toFixed(2)} – ${detail.stats.dayHigh.toFixed(2)}`
                  : '—'
              }
            />
            <Stat
              label="52-WEEK"
              value={
                detail.stats.fiftyTwoWeekLow != null && detail.stats.fiftyTwoWeekHigh != null
                  ? `${detail.stats.fiftyTwoWeekLow.toFixed(2)} – ${detail.stats.fiftyTwoWeekHigh.toFixed(2)}`
                  : '—'
              }
            />
            <Stat label="PREV CLOSE" value={fmtPrice(detail.stats.previousClose, detail.currency)} />
            <Stat label="VOLUME" value={fmtCompact(detail.stats.volume)} />
            <Stat
              label="MKT CAP"
              value={f?.marketCap != null ? `${sym(detail.currency)}${fmtCompact(f.marketCap)}` : '—'}
            />
            <Stat label="P/E (TTM)" value={f?.trailingPE != null ? f.trailingPE.toFixed(1) : '—'} />
            <Stat label="FWD P/E" value={f?.forwardPE != null ? f.forwardPE.toFixed(1) : '—'} />
            <Stat label="EPS (TTM)" value={f?.trailingEps != null ? f.trailingEps.toFixed(2) : '—'} />
          </div>
        )}

        {detail && f && (f.nextEarningsDate || f.exDividendDate || f.dividendDate || f.dividendRate != null) && (
          <div className={styles.events}>
            <div className={styles.subLabel}>DATES & EVENTS</div>
            <div className={styles.eventRow}>
              {f.nextEarningsDate && (
                <span className={styles.event}>
                  <b>Next earnings</b> {f.nextEarningsDate}
                </span>
              )}
              {f.exDividendDate && (
                <span className={styles.event}>
                  <b>Ex-dividend</b> {f.exDividendDate}
                </span>
              )}
              {f.dividendDate && (
                <span className={styles.event}>
                  <b>Dividend pay</b> {f.dividendDate}
                </span>
              )}
              {f.dividendRate != null && (
                <span className={styles.event}>
                  <b>Div rate</b> {sym(detail.currency)}
                  {f.dividendRate}
                </span>
              )}
            </div>
          </div>
        )}

        {detail && f && <EarningsChart earnings={f.earnings} />}

        {detail && !f && !detail.error && (
          <div className={styles.note}>
            Extended data (market cap, earnings, dividend dates) unavailable right now — Yahoo’s fundamentals endpoint
            didn’t respond. Price and ranges above are live.
          </div>
        )}
      </div>
    </Modal>
  )
}

function Stat({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={styles.statValue}>{value}</span>
    </div>
  )
}
