import { useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { simpleReturn } from '@shared/performanceMath'
import styles from './LineChart.module.css'

/**
 * Generalized SVG line chart — lifted from `StockDetailModal.tsx`'s original
 * inline `PriceChart` (hover tooltip, drag-to-select a sub-range with a delta
 * label) so both the stock detail modal and the Performance view share one
 * hand-rolled charting implementation. No charting library dependency.
 */

export interface LineChartPoint {
  t: number
  value: number
}

/** Frozen drag-selection endpoints, always in chronological (not drag-direction) order. */
export interface LineChartSelection {
  loIdx: number
  hiIdx: number
}

interface LineChartProps {
  points: LineChartPoint[]
  /** Defaults to up/down by net direction (last vs first point). */
  up?: boolean
  /** Any CSS length — pass a token (`var(--chart-h)`) so it rescales per viewport tier. */
  height?: string
  formatValue: (v: number) => string
  formatTime: (t: number) => string
  onSelectionChange?: (selection: LineChartSelection | null) => void
  showArea?: boolean
  ariaLabel: string
  emptyLabel?: string
}

export function LineChart({
  points,
  up,
  height = 'var(--chart-h)',
  formatValue,
  formatTime,
  onSelectionChange,
  showArea = true,
  ariaLabel,
  emptyLabel = 'No data for this range.'
}: LineChartProps): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const [isDown, setIsDown] = useState(false)
  const [dragStartIdx, setDragStartIdx] = useState<number | null>(null)
  const [selection, setSelection] = useState<LineChartSelection | null>(null)

  if (points.length < 2) {
    return <div className={styles.empty}>{emptyLabel}</div>
  }

  // viewBox geometry only — the SVG is preserveAspectRatio="none", so the
  // rendered height comes from CSS (`height` prop) and this stays constant.
  const W = 640
  const H = 240
  const pad = 6
  const values = points.map((p) => p.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const x = (i: number): number => pad + (i / (points.length - 1)) * (W - 2 * pad)
  const y = (v: number): number => pad + (1 - (v - min) / span) * (H - 2 * pad)
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ')
  const area = `${line} L${x(points.length - 1).toFixed(1)} ${H - pad} L${x(0).toFixed(1)} ${H - pad} Z`
  const netUp = up ?? points[points.length - 1].value >= points[0].value
  const color = netUp ? 'var(--up)' : 'var(--down)'

  function indexFromClientX(clientX: number): number {
    const rect = wrapRef.current!.getBoundingClientRect()
    const relX = ((clientX - rect.left) / rect.width) * W
    const idx = Math.round(((relX - pad) / (W - 2 * pad)) * (points.length - 1))
    return Math.min(points.length - 1, Math.max(0, idx))
  }

  function handleMouseMove(e: ReactMouseEvent): void {
    setHoverIdx(indexFromClientX(e.clientX))
  }

  function handleMouseDown(e: ReactMouseEvent): void {
    const idx = indexFromClientX(e.clientX)
    setDragStartIdx(idx)
    setHoverIdx(idx)
    setIsDown(true)
  }

  function handleMouseUp(e: ReactMouseEvent): void {
    if (isDown && dragStartIdx != null) {
      const idx = indexFromClientX(e.clientX)
      if (idx !== dragStartIdx) {
        const next = { loIdx: Math.min(dragStartIdx, idx), hiIdx: Math.max(dragStartIdx, idx) }
        setSelection(next)
        onSelectionChange?.(next)
      } else {
        setSelection(null)
        onSelectionChange?.(null)
      }
    }
    setIsDown(false)
    setDragStartIdx(null)
  }

  function handleMouseLeave(): void {
    setHoverIdx(null)
    setIsDown(false)
    setDragStartIdx(null)
  }

  const liveIdx = hoverIdx
  const dragEndIdx = isDown && dragStartIdx != null ? hoverIdx : null
  const liveLoIdx = dragStartIdx != null && dragEndIdx != null ? Math.min(dragStartIdx, dragEndIdx) : null
  const liveHiIdx = dragStartIdx != null && dragEndIdx != null ? Math.max(dragStartIdx, dragEndIdx) : null

  const bandLo = liveLoIdx ?? selection?.loIdx ?? null
  const bandHi = liveHiIdx ?? selection?.hiIdx ?? null

  return (
    <div
      ref={wrapRef}
      className={styles.wrap}
      style={{ height }}
      onMouseMove={handleMouseMove}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseLeave}
    >
      <svg
        className={styles.chart}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={ariaLabel}
      >
        {showArea && <path d={area} fill={color} opacity={0.08} />}
        <path d={line} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        {bandLo != null && bandHi != null && (
          <rect
            x={x(bandLo)}
            y={pad}
            width={Math.max(0.5, x(bandHi) - x(bandLo))}
            height={H - 2 * pad}
            fill="var(--accent)"
            opacity={0.12}
          />
        )}
        {liveIdx != null && (
          <>
            <line
              x1={x(liveIdx)}
              x2={x(liveIdx)}
              y1={pad}
              y2={H - pad}
              stroke="var(--text-tertiary)"
              strokeWidth={1}
              strokeDasharray="2,2"
              vectorEffect="non-scaling-stroke"
            />
            <circle cx={x(liveIdx)} cy={y(points[liveIdx].value)} r={3} fill={color} />
          </>
        )}
      </svg>

      {liveIdx != null && (
        <div
          className={styles.tooltip}
          style={{ left: `${(x(liveIdx) / W) * 100}%`, top: `${(y(points[liveIdx].value) / H) * 100}%` }}
        >
          <span className={styles.tooltipValue}>{formatValue(points[liveIdx].value)}</span>
          <span className={styles.tooltipTime}>{formatTime(points[liveIdx].t)}</span>
        </div>
      )}

      {bandLo != null && bandHi != null && bandLo !== bandHi && (
        <div className={styles.rangeLabel} style={{ left: `${((x(bandLo) + x(bandHi)) / 2 / W) * 100}%` }}>
          {(() => {
            const { diff, percent } = simpleReturn(points[bandLo].value, points[bandHi].value)
            const rangeUp = diff >= 0
            return (
              <span className={rangeUp ? styles.up : styles.down}>
                {rangeUp ? '+' : '−'}
                {formatValue(Math.abs(diff))} ({rangeUp ? '+' : ''}
                {percent.toFixed(2)}%)
              </span>
            )
          })()}
        </div>
      )}
    </div>
  )
}
