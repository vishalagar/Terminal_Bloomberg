import { useEffect, useState } from 'react'
import type { EnrichedHolding } from '@shared/types'
import { initQuotesStore, useQuotesStore } from '@renderer/stores/quotesStore'
import { initNewsStore } from '@renderer/stores/newsStore'
import { initMarketStore } from '@renderer/stores/marketStore'
import { initPortfolioStore } from '@renderer/stores/portfolioStore'
import { initCallsStore } from '@renderer/stores/callsStore'
import { MarketStatusBar, type AppView } from '@renderer/components/market/MarketStatusBar'
import { PortfolioTable } from '@renderer/components/portfolio/PortfolioTable'
import { WatchlistTable } from '@renderer/components/watchlist/WatchlistTable'
import { NewsFeed } from '@renderer/components/news/NewsFeed'
import { CallsView } from '@renderer/components/calls/CallsView'
import { AddStockModal } from '@renderer/components/portfolio/AddStockModal'
import { ImportScreenshotModal } from '@renderer/components/portfolio/ImportScreenshotModal'
import { SettingsPanel } from '@renderer/components/common/SettingsPanel'
import { StockDetailModal } from '@renderer/components/stock/StockDetailModal'
import styles from './AppShell.module.css'

/**
 * Single shell, no router. Owns: which top-level view is active (DASHBOARD vs
 * CALLS), which modal (if any) is open, and the IPC subscriptions that feed the
 * Zustand stores (subscribed once here, for the app's lifetime).
 */

type StockModalState = { mode: 'add' } | { mode: 'edit'; holding: EnrichedHolding } | null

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

  // A few modest shortcuts for a dense terminal app — not a command palette.
  // Escape-to-close is already handled per-modal in Modal.tsx. Ignored while
  // typing in a field, a modal is open, or a modifier key is held (so
  // browser/OS shortcuts like Ctrl+R still work normally).
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      const target = e.target as HTMLElement | null
      const isTyping = target != null && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      if (isTyping || stockModal || importOpen || settingsOpen || e.metaKey || e.ctrlKey || e.altKey) return

      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault()
        setStockModal({ mode: 'add' })
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault()
        void useQuotesStore.getState().refreshNow()
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault()
        setView((v) => (v === 'CALLS' ? 'DASHBOARD' : 'CALLS'))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [stockModal, importOpen, settingsOpen])

  return (
    <div className={styles.shell}>
      <MarketStatusBar view={view} onViewChange={setView} onOpenSettings={() => setSettingsOpen(true)} />

      {view === 'DASHBOARD' ? (
        <div className={styles.main}>
          <div className={styles.left}>
            <div className={styles.panelSurface}>
              <PortfolioTable
                onAdd={() => setStockModal({ mode: 'add' })}
                onImport={() => setImportOpen(true)}
                onEdit={(holding) => setStockModal({ mode: 'edit', holding })}
                onOpenDetail={setDetailSymbol}
              />
            </div>
            <div className={styles.panelSurface}>
              <WatchlistTable onOpenDetail={setDetailSymbol} />
            </div>
          </div>
          <div className={styles.panelSurface}>
            <NewsFeed />
          </div>
        </div>
      ) : (
        <CallsView onOpenDetail={setDetailSymbol} />
      )}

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
