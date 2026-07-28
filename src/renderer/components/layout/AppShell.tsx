import { useEffect, useState } from 'react'
import type { EnrichedHolding } from '@shared/types'
import { initQuotesStore, useQuotesStore } from '@renderer/stores/quotesStore'
import { initNewsStore } from '@renderer/stores/newsStore'
import { initMarketStore } from '@renderer/stores/marketStore'
import { initPortfolioStore, usePortfolioStore } from '@renderer/stores/portfolioStore'
import { initCallsStore } from '@renderer/stores/callsStore'
import { usePreferencesStore } from '@renderer/stores/preferencesStore'
import { MarketStatusBar, type AppView } from '@renderer/components/market/MarketStatusBar'
import { PortfolioTable } from '@renderer/components/portfolio/PortfolioTable'
import { WatchlistTable } from '@renderer/components/watchlist/WatchlistTable'
import { NewsFeed } from '@renderer/components/news/NewsFeed'
import { CallsView } from '@renderer/components/calls/CallsView'
import { PerformanceView } from '@renderer/components/performance/PerformanceView'
import { AddStockModal } from '@renderer/components/portfolio/AddStockModal'
import { ImportScreenshotModal } from '@renderer/components/portfolio/ImportScreenshotModal'
import { SettingsPanel } from '@renderer/components/common/SettingsPanel'
import { StockDetailModal } from '@renderer/components/stock/StockDetailModal'
import { StatTile } from '@renderer/components/common/StatTile'
import styles from './AppShell.module.css'

/**
 * Single shell, no router. Owns: which top-level view is active (DASHBOARD /
 * PERFORMANCE / CALLS), which modal (if any) is open, and the IPC
 * subscriptions that feed the Zustand stores (subscribed once here, for the
 * app's lifetime).
 */

type StockModalState = { mode: 'add' } | { mode: 'edit'; holding: EnrichedHolding } | null

function money(n: number, currency: 'USD' | 'INR'): string {
  const symbol = currency === 'USD' ? '$' : '₹'
  const sign = n > 0 ? '+' : n < 0 ? '−' : ''
  return `${sign}${symbol}${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function direction(n: number): 'up' | 'down' | 'flat' {
  return n > 0 ? 'up' : n < 0 ? 'down' : 'flat'
}

/** Hero KPI row + the portfolio/watchlist/news grid — the DASHBOARD view. */
function Dashboard({
  onAdd,
  onImport,
  onEdit,
  onOpenDetail
}: {
  onAdd: () => void
  onImport: () => void
  onEdit: (holding: EnrichedHolding) => void
  onOpenDetail: (yahooSymbol: string) => void
}): JSX.Element {
  const holdings = usePortfolioStore((s) => s.holdings)
  const totals = usePortfolioStore((s) => s.totals)
  const baseCurrency = usePreferencesStore((s) => s.baseCurrency)

  const currencyOrder = baseCurrency === 'USD' ? (['USD', 'INR'] as const) : (['INR', 'USD'] as const)
  const activeCurrencies = currencyOrder.filter((c) => totals[c].positionValue !== 0)

  return (
    <div className={styles.page}>
      {activeCurrencies.length > 0 && (
        <div className={styles.hero}>
          {activeCurrencies.map((currency) => (
            <StatTile
              key={currency}
              label={`${currency} VALUE`}
              value={money(totals[currency].positionValue, currency)}
              sub={`P&L ${money(totals[currency].unrealizedPnL, currency)}`}
              direction={direction(totals[currency].unrealizedPnL)}
              size="lg"
            />
          ))}
          {activeCurrencies.map((currency) => (
            <StatTile
              key={`day-${currency}`}
              label={`${currency} DAY CHANGE`}
              value={money(totals[currency].dayChange, currency)}
              direction={direction(totals[currency].dayChange)}
            />
          ))}
          <StatTile label="POSITIONS" value={String(holdings.length)} />
        </div>
      )}

      <div className={styles.main}>
        <div className={styles.left}>
          <div className={styles.panelSurface}>
            <PortfolioTable onAdd={onAdd} onImport={onImport} onEdit={onEdit} onOpenDetail={onOpenDetail} />
          </div>
          <div className={styles.panelSurface}>
            <WatchlistTable onOpenDetail={onOpenDetail} />
          </div>
        </div>
        <div className={styles.panelSurface}>
          <NewsFeed />
        </div>
      </div>
    </div>
  )
}

export function AppShell(): JSX.Element {
  const [view, setView] = useState<AppView>('DASHBOARD')
  const [stockModal, setStockModal] = useState<StockModalState>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [detailSymbol, setDetailSymbol] = useState<string | null>(null)

  useEffect(() => {
    const unsubs = [initQuotesStore(), initNewsStore(), initMarketStore(), initPortfolioStore(), initCallsStore()]
    return () => unsubs.forEach((unsub) => unsub())
  }, [])

  // A few modest shortcuts — not a command palette. Escape-to-close is already
  // handled per-modal in Modal.tsx. Ignored while typing in a field, a modal is
  // open, or a modifier key is held (so browser/OS shortcuts still work).
  useEffect(() => {
    const actions: Record<string, () => void> = {
      n: () => setStockModal({ mode: 'add' }),
      r: () => void useQuotesStore.getState().refreshNow(),
      c: () => setView((v) => (v === 'CALLS' ? 'DASHBOARD' : 'CALLS')),
      p: () => setView((v) => (v === 'PERFORMANCE' ? 'DASHBOARD' : 'PERFORMANCE'))
    }

    function onKeyDown(e: KeyboardEvent): void {
      const target = e.target as HTMLElement | null
      const isTyping = target != null && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      if (isTyping || stockModal || importOpen || settingsOpen || e.metaKey || e.ctrlKey || e.altKey) return

      const action = actions[e.key.toLowerCase()]
      if (action) {
        e.preventDefault()
        action()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [stockModal, importOpen, settingsOpen])

  return (
    <div className={styles.shell}>
      <MarketStatusBar view={view} onViewChange={setView} onOpenSettings={() => setSettingsOpen(true)} />

      <div className={styles.scrollArea}>
        {view === 'DASHBOARD' && (
          <Dashboard
            onAdd={() => setStockModal({ mode: 'add' })}
            onImport={() => setImportOpen(true)}
            onEdit={(holding) => setStockModal({ mode: 'edit', holding })}
            onOpenDetail={setDetailSymbol}
          />
        )}
        {view === 'PERFORMANCE' && <PerformanceView />}
        {view === 'CALLS' && <CallsView onOpenDetail={setDetailSymbol} />}
      </div>

      {stockModal && (
        <AddStockModal
          holding={stockModal.mode === 'edit' ? stockModal.holding : null}
          onClose={() => setStockModal(null)}
        />
      )}
      {importOpen && <ImportScreenshotModal onClose={() => setImportOpen(false)} />}
      {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} />}
      {detailSymbol && <StockDetailModal yahooSymbol={detailSymbol} onClose={() => setDetailSymbol(null)} />}
    </div>
  )
}
