import { useMemo, useState } from 'react'
import type { EnrichedHolding } from '@shared/types'
import { usePortfolioStore } from '@renderer/stores/portfolioStore'
import { usePreferencesStore } from '@renderer/stores/preferencesStore'
import { useQuotesStore } from '@renderer/stores/quotesStore'
import { PriceCell } from '@renderer/components/common/PriceCell'
import styles from './PortfolioTable.module.css'

/**
 * Symbol / exchange / qty / avg cost / live price / day change / value /
 * unrealized P&L, sortable, with per-currency (USD, INR — never
 * FX-combined, per ARCHITECTURE.md) footer totals.
 */

type SortKey = 'symbol' | 'quantity' | 'avgBuyPrice' | 'currentPrice' | 'dayChange' | 'positionValue' | 'unrealizedPnL'

const ACCESSORS: Record<SortKey, (h: EnrichedHolding) => number | string> = {
  symbol: (h) => h.symbol,
  quantity: (h) => h.quantity,
  avgBuyPrice: (h) => h.avgBuyPrice ?? 0,
  currentPrice: (h) => h.currentPrice ?? -Infinity,
  dayChange: (h) => h.dayChange ?? -Infinity,
  positionValue: (h) => h.positionValue ?? -Infinity,
  unrealizedPnL: (h) => h.unrealizedPnL ?? -Infinity
}

function directionClass(n: number | null): string {
  if (n == null || n === 0) return styles.flat
  return n > 0 ? styles.up : styles.down
}

function fmtMoney(n: number | null, currency: 'USD' | 'INR' | null): string {
  if (n == null || currency == null) return '—'
  const symbol = currency === 'USD' ? '$' : '₹'
  const sign = n > 0 ? '+' : n < 0 ? '−' : ''
  return `${sign}${symbol}${Math.abs(n).toFixed(2)}`
}

interface PortfolioTableProps {
  onAdd: () => void
  onEdit: (holding: EnrichedHolding) => void
  onOpenDetail: (yahooSymbol: string) => void
}

export function PortfolioTable({ onAdd, onEdit, onOpenDetail }: PortfolioTableProps): JSX.Element {
  const holdings = usePortfolioStore((s) => s.holdings)
  const totals = usePortfolioStore((s) => s.totals)
  const removeHolding = usePortfolioStore((s) => s.removeHolding)
  const baseCurrency = usePreferencesStore((s) => s.baseCurrency)
  const quotes = useQuotesStore((s) => s.quotes)
  const quoteBySymbol = useMemo(() => new Map(quotes.map((q) => [q.yahooSymbol, q])), [quotes])

  const [sortKey, setSortKey] = useState<SortKey>('positionValue')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')

  const sorted = useMemo(() => {
    const accessor = ACCESSORS[sortKey]
    const copy = [...holdings]
    copy.sort((a, b) => {
      const av = accessor(a)
      const bv = accessor(b)
      const cmp = typeof av === 'string' ? av.localeCompare(bv as string) : (av as number) - (bv as number)
      return sortDir === 'asc' ? cmp : -cmp
    })
    return copy
  }, [holdings, sortKey, sortDir])

  function toggleSort(key: SortKey): void {
    if (key === sortKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir('desc')
    }
  }

  async function handleRemove(id: string, symbol: string): Promise<void> {
    if (!window.confirm(`Remove ${symbol} from your portfolio?`)) return
    await removeHolding(id)
  }

  function th(label: string, key: SortKey): JSX.Element {
    return (
      <th onClick={() => toggleSort(key)} className={sortKey === key ? styles.sortActive : undefined}>
        {label}
        {sortKey === key ? (sortDir === 'asc' ? ' ▴' : ' ▾') : ''}
      </th>
    )
  }

  const hasTotals = totals.USD.positionValue !== 0 || totals.INR.positionValue !== 0

  return (
    <section className={styles.panel}>
      <div className={styles.header}>
        <span className={styles.title}>PORTFOLIO</span>
        <span className={styles.count}>{holdings.length}</span>
        <div className={styles.spacer} />
        <button className={styles.addButton} onClick={onAdd} title="Add holding (N)">
          + ADD HOLDING
        </button>
      </div>

      {holdings.length === 0 ? (
        <p className={styles.empty}>No holdings yet. Add one to start tracking live P&amp;L.</p>
      ) : (
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                {th('SYMBOL', 'symbol')}
                {th('QTY', 'quantity')}
                {th('AVG COST', 'avgBuyPrice')}
                {th('LAST', 'currentPrice')}
                {th('DAY CHG', 'dayChange')}
                {th('VALUE', 'positionValue')}
                {th('UNREAL. P&L', 'unrealizedPnL')}
                <th></th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((h) => {
                const quote = quoteBySymbol.get(h.yahooSymbol)
                return (
                  <tr key={h.id}>
                    <td>
                      <button
                        type="button"
                        className={styles.symbolCell}
                        onClick={() => onOpenDetail(h.yahooSymbol)}
                        title={`Open ${h.symbol} detail`}
                      >
                        <span className={styles.symbol}>{h.symbol}</span>
                        <span className={styles.exchange}>{h.exchange}</span>
                      </button>
                    </td>
                    <td>{h.quantity}</td>
                    <td>{h.avgBuyPrice?.toFixed(2) ?? '—'}</td>
                    <td>
                      <PriceCell
                        price={h.currentPrice}
                        changePercent={quote?.changePercent ?? null}
                        currency={h.currency}
                        marketPhase={quote?.marketPhase}
                        stale={h.stale}
                      />
                    </td>
                    <td className={directionClass(h.dayChange)}>{fmtMoney(h.dayChange, h.currency)}</td>
                    <td>
                      {h.positionValue != null
                        ? `${h.currency === 'USD' ? '$' : '₹'}${h.positionValue.toFixed(2)}`
                        : '—'}
                    </td>
                    <td className={directionClass(h.unrealizedPnL)}>
                      {fmtMoney(h.unrealizedPnL, h.currency)}
                      {h.pnlPercent != null && ` (${h.pnlPercent >= 0 ? '+' : ''}${h.pnlPercent.toFixed(1)}%)`}
                    </td>
                    <td>
                      <span className={styles.rowActions}>
                        <button className={styles.rowButton} onClick={() => onEdit(h)}>
                          EDIT
                        </button>
                        <button
                          className={`${styles.rowButton} ${styles.rowButtonDanger}`}
                          onClick={() => void handleRemove(h.id, h.symbol)}
                        >
                          REMOVE
                        </button>
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {hasTotals && (
        <div className={styles.footer}>
          {(baseCurrency === 'USD' ? (['USD', 'INR'] as const) : (['INR', 'USD'] as const)).map(
            (cur) =>
              totals[cur].positionValue !== 0 && (
                <span key={cur} className={styles.footerGroup}>
                  <span className={styles.footerLabel}>{cur} TOTAL</span>
                  <span>{fmtMoney(totals[cur].positionValue, cur).replace(/^[+−]/, '')}</span>
                  <span className={directionClass(totals[cur].unrealizedPnL)}>
                    {fmtMoney(totals[cur].unrealizedPnL, cur)}
                  </span>
                </span>
              )
          )}
        </div>
      )}
    </section>
  )
}
