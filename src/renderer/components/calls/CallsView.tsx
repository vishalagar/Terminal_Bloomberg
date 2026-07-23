import { useMemo, useState } from 'react'
import type { CallSide, CallStrategy, RegimeContext } from '@shared/types'
import { useCallsStore } from '@renderer/stores/callsStore'
import { CallsTable } from './CallsTable'
import styles from './CallsView.module.css'

/**
 * The CALLS view (spec §2.1): a regime banner, pill filters + advisory
 * disclaimer, and the calls table. Reads everything from `callsStore`, which
 * mirrors main's computed calls. Advisory-only — the app never places orders.
 */

type StrategyFilter = 'ALL' | CallStrategy
type SideFilter = 'ALL' | CallSide
type InstrumentFilter = 'ALL' | 'INDEX' | 'STOCK'

const STRATEGY_FILTERS: { value: StrategyFilter; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'ORB', label: 'ORB' },
  { value: 'RSI2', label: 'RSI2' },
  { value: 'EMA_TREND', label: 'EMA-Trend' }
]
const SIDE_FILTERS: { value: SideFilter; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'LONG', label: 'Long' },
  { value: 'SHORT', label: 'Short' }
]
const INSTRUMENT_FILTERS: { value: InstrumentFilter; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'INDEX', label: 'Index' },
  { value: 'STOCK', label: 'Stock' }
]

const VIX_STYLE: Record<RegimeContext['vixRegime'], { color: string; speed: string; text: string }> = {
  LOW: { color: 'var(--flat)', speed: styles.dotLow, text: styles.vixLow },
  NORMAL: {
    color: 'var(--text-primary)',
    speed: styles.dotNormal,
    text: styles.vixNormal
  },
  HIGH: {
    color: 'var(--warning)',
    speed: styles.dotHigh,
    text: styles.vixHigh
  },
  PANIC: {
    color: 'var(--down)',
    speed: styles.dotPanic,
    text: styles.vixPanic
  }
}

function Pill<T extends string>({
  options,
  value,
  onChange
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
}): JSX.Element {
  return (
    <>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={`${styles.pill} ${value === o.value ? styles.pillActive : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </>
  )
}

function RegimeBanner({
  regime,
  stale,
  computedAt
}: {
  regime: RegimeContext
  stale: boolean
  computedAt: number | null
}): JSX.Element {
  const vix = VIX_STYLE[regime.vixRegime]
  return (
    <div className={`${styles.banner} ${stale ? styles.bannerStale : ''}`}>
      <span className={styles.regimeItem}>
        <span className={`${styles.regimeDot} ${vix.speed}`} style={{ color: vix.color, background: vix.color }} />
        <span>
          VIX <span className={styles.regimeValue}>{regime.vixValue != null ? regime.vixValue.toFixed(2) : '—'}</span>{' '}
          <b className={vix.text}>{regime.vixRegime}</b>
        </span>
      </span>

      <span className={styles.regimeItem}>
        NIFTY ADX{' '}
        <span className={styles.regimeValue}>{regime.niftyAdx != null ? regime.niftyAdx.toFixed(0) : '—'}</span>{' '}
        <b className={regime.trendRegime === 'TRENDING' ? styles.trendTrending : styles.trendRanging}>
          {regime.trendRegime}
        </b>
      </span>

      <span className={`${styles.regimeItem} ${styles.fiiNote}`}>
        FII BIAS: NEUTRAL{' '}
        <span className={styles.fiiInfo} title="No FII/DII data source available — not used for gating in v1.">
          (i)
        </span>
      </span>

      {stale && computedAt != null && (
        <span className={styles.staleTag}>STALE · {new Date(computedAt).toLocaleDateString('en-IN')}</span>
      )}
      {regime.gatedOff.length > 0 && <span className={styles.gatedPill}>{regime.gatedOff.join(' · ')}</span>}
    </div>
  )
}

export function CallsView({ onOpenDetail }: { onOpenDetail: (yahooSymbol: string) => void }): JSX.Element {
  const calls = useCallsStore((s) => s.calls)
  const regime = useCallsStore((s) => s.regime)
  const computedAt = useCallsStore((s) => s.computedAt)
  const stale = useCallsStore((s) => s.stale)

  const [strategy, setStrategy] = useState<StrategyFilter>('ALL')
  const [side, setSide] = useState<SideFilter>('ALL')
  const [instrument, setInstrument] = useState<InstrumentFilter>('ALL')

  const filtered = useMemo(() => {
    return calls.filter(
      (c) =>
        (strategy === 'ALL' || c.strategy === strategy) &&
        (side === 'ALL' || c.side === side) &&
        (instrument === 'ALL' || c.instrumentType === instrument)
    )
  }, [calls, strategy, side, instrument])

  const filtersNarrowed = strategy !== 'ALL' || side !== 'ALL' || instrument !== 'ALL'
  const loading = computedAt == null && calls.length === 0

  return (
    <div className={styles.view}>
      {regime ? (
        <RegimeBanner regime={regime} stale={stale} computedAt={computedAt} />
      ) : (
        <div className={styles.banner}>
          <span className={styles.regimeItem}>Computing market regime…</span>
        </div>
      )}

      <div className={styles.filters}>
        <div className={styles.filterGroup}>
          <span className={styles.filterLabel}>Strategy</span>
          <Pill options={STRATEGY_FILTERS} value={strategy} onChange={setStrategy} />
        </div>
        <div className={styles.filterGroup}>
          <span className={styles.filterLabel}>Side</span>
          <Pill options={SIDE_FILTERS} value={side} onChange={setSide} />
        </div>
        <div className={styles.filterGroup}>
          <span className={styles.filterLabel}>Instrument</span>
          <Pill options={INSTRUMENT_FILTERS} value={instrument} onChange={setInstrument} />
        </div>
        <span className={styles.disclaimer}>Advisory signals only — not executed orders. Verify before acting.</span>
      </div>

      <div className={styles.tableWrap}>
        {loading ? (
          <SkeletonTable />
        ) : filtered.length === 0 ? (
          <div className={styles.empty}>
            {filtersNarrowed ? (
              <span>No calls match these filters.</span>
            ) : (
              <span>No active setups right now — check back after the next close.</span>
            )}
          </div>
        ) : (
          <CallsTable calls={filtered} onOpenDetail={onOpenDetail} />
        )}
      </div>
    </div>
  )
}

function SkeletonTable(): JSX.Element {
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <tbody>
          {Array.from({ length: 6 }).map((_, i) => (
            <tr key={i} className={styles.skelRow}>
              {Array.from({ length: 10 }).map((__, j) => (
                <td key={j}>
                  <div className={styles.skel} style={{ width: j === 0 ? '80%' : '60%' }} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
