import type { MarketPhase } from '@shared/types'
import { useMarketStore } from '@renderer/stores/marketStore'
import { useQuotesStore } from '@renderer/stores/quotesStore'
import styles from './MarketStatusBar.module.css'

/**
 * Session badges + ET/IST clocks + a live/stale data indicator, plus the
 * refresh-now and settings entry points (ARCHITECTURE.md doesn't prescribe
 * where Settings lives; the status bar is the one element always on
 * screen, so its gear icon is the obvious place). It also hosts the
 * top-level view tabs (DASHBOARD / PERFORMANCE / CALLS), since it's the one
 * chrome strip shared across all views.
 */

/** The top-level views the app switches between. */
export type AppView = 'DASHBOARD' | 'PERFORMANCE' | 'CALLS'

const TABS: { view: AppView; label: string; hint: string }[] = [
  { view: 'DASHBOARD', label: 'DASHBOARD', hint: '' },
  { view: 'PERFORMANCE', label: 'PERFORMANCE', hint: ' (P)' },
  { view: 'CALLS', label: 'CALLS', hint: ' (C)' }
]

const PHASE_CLASS: Record<MarketPhase, string> = {
  REGULAR: styles.phaseRegular,
  PRE: styles.phasePre,
  POST: styles.phasePost,
  CLOSED: styles.phaseClosed
}

// India has no post-market session (per marketHours.ts) — its PRE phase is
// specifically a pre-open call-auction window, so label it distinctly from
// the US's pre-market phase.
function phaseLabel(market: 'US' | 'IN', phase: MarketPhase): string {
  if (market === 'IN' && phase === 'PRE') return 'PRE-OPEN'
  return phase
}

interface MarketStatusBarProps {
  view: AppView
  onViewChange: (view: AppView) => void
  onOpenSettings: () => void
}

export function MarketStatusBar({ view, onViewChange, onOpenSettings }: MarketStatusBarProps): JSX.Element {
  const us = useMarketStore((s) => s.US)
  const inSession = useMarketStore((s) => s.IN)
  const quotes = useQuotesStore((s) => s.quotes)
  const lastError = useQuotesStore((s) => s.lastError)
  const refreshing = useQuotesStore((s) => s.refreshing)
  const refreshNow = useQuotesStore((s) => s.refreshNow)

  const anyStale = lastError != null || quotes.some((q) => q.stale)

  return (
    <div className={styles.bar}>
      <span className={styles.wordmark}>TERMINAL</span>

      <span className={styles.navDivider} />
      <nav className={styles.nav}>
        {TABS.map((tab) => (
          <button
            key={tab.view}
            className={`${styles.navTab} ${view === tab.view ? styles.navTabActive : ''}`}
            onClick={() => onViewChange(tab.view)}
            title={`${tab.label}${tab.hint}`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {us && (
        <span className={styles.session}>
          <span className={styles.market}>US</span>
          <span className={`${styles.phase} ${PHASE_CLASS[us.phase]}`}>{phaseLabel('US', us.phase)}</span>
          <span className={styles.clock}>{us.localTime} ET</span>
        </span>
      )}

      {inSession && (
        <span className={styles.session}>
          <span className={styles.market}>NSE/BSE</span>
          <span className={`${styles.phase} ${PHASE_CLASS[inSession.phase]}`}>{phaseLabel('IN', inSession.phase)}</span>
          <span className={styles.clock}>{inSession.localTime} IST</span>
        </span>
      )}

      <div className={styles.spacer} />

      <span className={styles.dataStatus} title={lastError ?? undefined}>
        <span className={`${styles.dot} ${anyStale ? styles.dotStale : ''}`} />
        {anyStale ? 'STALE' : 'LIVE'}
      </span>

      <button
        className={styles.refreshButton}
        onClick={() => void refreshNow()}
        disabled={refreshing}
        title="Refresh now (R)"
      >
        {refreshing ? 'REFRESHING…' : 'REFRESH ⟳'}
      </button>

      <button className={styles.settingsButton} onClick={onOpenSettings} title="Settings" aria-label="Settings">
        ⚙
      </button>
    </div>
  )
}
