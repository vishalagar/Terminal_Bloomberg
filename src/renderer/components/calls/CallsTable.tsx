import { useState } from 'react'
import type { TradeCall } from '@shared/types'
import styles from './CallsView.module.css'

/**
 * The 10-column calls table (spec §2.2). Numeric cells use the mono font;
 * labels use the body font. A row click expands an inline detail strip with the
 * rationale and an entry→stop→target range visual — no modal, keeping the user
 * in the table. Clicking the instrument cell opens the shared StockDetailModal.
 */

const STRATEGY_LABEL: Record<TradeCall['strategy'], string> = {
  ORB: 'ORB',
  RSI2: 'RSI2',
  EMA_TREND: 'EMA-TREND'
}

function fmtPrice(n: number | null): string {
  if (n == null) return '—'
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** Signed % move from entry in the trade's favorable direction (positive = good). */
function favorablePct(call: TradeCall): number | null {
  if (call.currentPrice == null || call.entry === 0) return null
  const raw = ((call.currentPrice - call.entry) / call.entry) * 100
  return call.side === 'LONG' ? raw : -raw
}

/** Fraction 0..1 of x along the stop→target track (works for both sides). */
function frac(x: number, stop: number, target: number): number {
  if (target === stop) return 0
  return Math.max(0, Math.min(1, (x - stop) / (target - stop)))
}

function RangeVisual({ call }: { call: TradeCall }): JSX.Element {
  const target = call.target2 ?? call.target1
  const entryPos = frac(call.entry, call.stopLoss, target) * 100
  const markerPos = call.currentPrice != null ? frac(call.currentPrice, call.stopLoss, target) * 100 : null
  return (
    <div className={`${styles.range} ${call.side === 'LONG' ? styles.rangeLong : styles.rangeShort}`}>
      <span className={styles.rangeTick} style={{ left: '0%' }} />
      <span className={styles.rangeTickLabel} style={{ left: '0%' }}>
        SL {fmtPrice(call.stopLoss)}
      </span>
      <span className={styles.rangeTick} style={{ left: `${entryPos}%` }} />
      <span className={styles.rangeTickLabel} style={{ left: `${entryPos}%` }}>
        {fmtPrice(call.entry)}
      </span>
      <span className={styles.rangeTick} style={{ left: '100%' }} />
      <span className={styles.rangeTickLabel} style={{ left: '100%' }}>
        TP {fmtPrice(target)}
      </span>
      {markerPos != null && (
        <span className={styles.rangeMarker} style={{ left: `${markerPos}%` }} title="Live price" />
      )}
    </div>
  )
}

function CallRow({
  call,
  expanded,
  onToggle,
  onOpenDetail
}: {
  call: TradeCall
  expanded: boolean
  onToggle: () => void
  onOpenDetail: (yahooSymbol: string) => void
}): JSX.Element {
  const isWatch = call.status === 'WATCH'
  const delta = favorablePct(call)
  const deltaClass = delta == null ? styles.flat : delta > 0 ? styles.up : delta < 0 ? styles.down : styles.flat
  const confClass =
    call.confidence === 'HIGH' ? styles.confHigh : call.confidence === 'MED' ? styles.confMed : styles.confLow
  const targetText =
    call.target2 != null ? `${fmtPrice(call.target1)} / ${fmtPrice(call.target2)}` : fmtPrice(call.target1)

  return (
    <>
      <tr className={styles.row} onClick={onToggle}>
        <td>
          <button
            type="button"
            className={styles.instCell}
            onClick={(e) => {
              e.stopPropagation()
              onOpenDetail(call.yahooSymbol)
            }}
            title={`Open ${call.symbol} detail`}
          >
            <span className={`${styles.instSymbol} ${isWatch ? styles.instSymbolWatch : ''}`}>{call.symbol}</span>
            <span className={styles.instMeta}>{call.instrumentType === 'INDEX' ? 'INDEX' : 'NSE'}</span>
          </button>
        </td>
        <td>
          <span className={`${styles.badge} ${styles.badgeStrategy}`}>{STRATEGY_LABEL[call.strategy]}</span>
          {call.isProxy && <span className={styles.proxyTag}>PROXY</span>}
        </td>
        <td>
          <span className={`${styles.badge} ${call.side === 'LONG' ? styles.sideLong : styles.sideShort}`}>
            {call.side}
          </span>
        </td>
        <td>
          <span className={styles.statusCell}>
            <span className={`${styles.statusDot} ${isWatch ? styles.statusWatch : styles.statusActive}`} />
            <span className={isWatch ? styles.statusLabelWatch : styles.statusLabelActive}>{call.status}</span>
          </span>
        </td>
        <td className={`${styles.num} ${styles.current}`}>{fmtPrice(call.entry)}</td>
        <td className={`${styles.num} ${styles.stop}`}>{fmtPrice(call.stopLoss)}</td>
        <td className={`${styles.num} ${styles.target}`}>{targetText}</td>
        <td className={styles.num}>
          <span className={styles.current}>{fmtPrice(call.currentPrice)}</span>
          <span className={`${styles.delta} ${deltaClass}`}>
            {delta == null ? '—' : `${delta > 0 ? '+' : ''}${delta.toFixed(1)}%`}
          </span>
        </td>
        <td className={`${styles.num} ${styles.muted}`}>1:{call.riskRewardRatio.toFixed(1)}</td>
        <td>
          <span className={`${styles.conf} ${confClass}`} title={`Score ${call.confidenceScore}/10`}>
            {call.confidence}
          </span>
        </td>
      </tr>
      {expanded && (
        <tr>
          <td className={styles.detailCell} colSpan={10}>
            <div className={styles.detailGrid}>
              <div className={styles.rationale}>{call.rationale}</div>
              <RangeVisual call={call} />
              <div className={styles.detailMeta}>
                <span>{call.displayName}</span>
                <span>Confidence {call.confidenceScore}/10</span>
                <span>Computed {new Date(call.generatedAt).toLocaleString('en-IN')}</span>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

export function CallsTable({
  calls,
  onOpenDetail
}: {
  calls: TradeCall[]
  onOpenDetail: (yahooSymbol: string) => void
}): JSX.Element {
  const [expandedId, setExpandedId] = useState<string | null>(null)

  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Instrument</th>
            <th>Strategy</th>
            <th>Side</th>
            <th>Status</th>
            <th>Entry</th>
            <th>Stop</th>
            <th>Target</th>
            <th>Current / Δ</th>
            <th>R:R</th>
            <th>Conf.</th>
          </tr>
        </thead>
        <tbody>
          {calls.map((call) => (
            <CallRow
              key={call.id}
              call={call}
              expanded={expandedId === call.id}
              onToggle={() => setExpandedId((id) => (id === call.id ? null : call.id))}
              onOpenDetail={onOpenDetail}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}
