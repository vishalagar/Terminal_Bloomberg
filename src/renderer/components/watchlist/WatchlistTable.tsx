import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import type { Exchange } from '@shared/types'
import { usePortfolioStore } from '@renderer/stores/portfolioStore'
import { useQuotesStore } from '@renderer/stores/quotesStore'
import { PriceCell } from '@renderer/components/common/PriceCell'
import { SymbolSearchInput } from '@renderer/components/common/SymbolSearchInput'
import styles from './WatchlistTable.module.css'

/**
 * Same price cells as the portfolio table, no P&L columns (a watchlist
 * entry has no quantity/cost basis, so P&L doesn't apply). Includes its own
 * small inline add-symbol form — ARCHITECTURE.md's Add/Edit Stock modal is
 * for holdings specifically; a watchlist entry is just a symbol, so a
 * one-line inline form fits better than a modal round-trip.
 */

export function WatchlistTable({ onOpenDetail }: { onOpenDetail: (yahooSymbol: string) => void }): JSX.Element {
  const watchlist = usePortfolioStore((s) => s.watchlist)
  const addToWatchlist = usePortfolioStore((s) => s.addToWatchlist)
  const removeFromWatchlist = usePortfolioStore((s) => s.removeFromWatchlist)
  const quotes = useQuotesStore((s) => s.quotes)

  const [symbol, setSymbol] = useState('')
  const [exchange, setExchange] = useState<Exchange>('US')
  const [error, setError] = useState<string | null>(null)

  const quoteBySymbol = useMemo(() => new Map(quotes.map((q) => [q.yahooSymbol, q])), [quotes])

  async function handleAdd(e: FormEvent): Promise<void> {
    e.preventDefault()
    if (!symbol.trim()) return
    setError(null)
    try {
      await addToWatchlist(symbol.trim(), exchange)
      setSymbol('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <section className={styles.panel}>
      <div className={styles.header}>
        <span className={styles.title}>WATCHLIST</span>
        <span className={styles.count}>{watchlist.length}</span>
        <form className={styles.addForm} onSubmit={(e) => void handleAdd(e)}>
          <SymbolSearchInput
            className={styles.input}
            value={symbol}
            onChange={setSymbol}
            onSelect={(r) => {
              setSymbol(r.symbol)
              setExchange(r.exchange)
            }}
            placeholder="SYMBOL or name"
          />
          <select className={styles.select} value={exchange} onChange={(e) => setExchange(e.target.value as Exchange)}>
            <option value="US">US</option>
            <option value="NSE">NSE</option>
            <option value="BSE">BSE</option>
          </select>
          <button className={styles.addButton} type="submit">
            + WATCH
          </button>
        </form>
      </div>
      {error && <p className={styles.error}>{error}</p>}

      {watchlist.length === 0 ? (
        <p className={styles.empty}>Nothing watched yet — add a symbol above.</p>
      ) : (
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>SYMBOL</th>
                <th>LAST</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {watchlist.map((w) => {
                const quote = quoteBySymbol.get(w.yahooSymbol)
                return (
                  <tr key={w.yahooSymbol}>
                    <td>
                      <button
                        type="button"
                        className={styles.symbolCell}
                        onClick={() => onOpenDetail(w.yahooSymbol)}
                        title={`Open ${w.symbol} detail`}
                      >
                        <span className={styles.symbol}>{w.symbol}</span>
                        <span className={styles.exchange}>{w.exchange}</span>
                      </button>
                    </td>
                    <td>
                      <PriceCell
                        price={quote?.price ?? null}
                        changePercent={quote?.changePercent ?? null}
                        currency={quote?.currency ?? null}
                        marketPhase={quote?.marketPhase}
                        stale={quote?.stale}
                      />
                    </td>
                    <td>
                      <button className={styles.rowButton} onClick={() => void removeFromWatchlist(w.symbol)}>
                        REMOVE
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
