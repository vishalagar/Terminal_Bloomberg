import { useMemo, useState } from 'react'
import type { CurrencyTotals, EnrichedHolding } from '@shared/types'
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
type MarketFilter = 'ALL' | 'US' | 'INDIA'

const MARKET_FILTERS: { value: MarketFilter; label: string }[] = [
  { value: 'ALL', label: 'ALL' },
  { value: 'US', label: 'US' },
  { value: 'INDIA', label: 'INDIA' }
]

const EMPTY_TOTALS: CurrencyTotals = { positionValue: 0, unrealizedPnL: 0, dayChange: 0 }

function matchesMarket(h: EnrichedHolding, filter: MarketFilter): boolean {
  if (filter === 'ALL') return true
  if (filter === 'US') return h.exchange === 'US'
  return h.exchange === 'NSE' || h.exchange === 'BSE'
}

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
  onImport: () => void
  onEdit: (holding: EnrichedHolding) => void
  onOpenDetail: (yahooSymbol: string) => void
}

export function PortfolioTable({ onAdd, onImport, onEdit, onOpenDetail }: PortfolioTableProps): JSX.Element {
  const holdings = usePortfolioStore((s) => s.holdings)
  const removeHolding = usePortfolioStore((s) => s.removeHolding)
  const baseCurrency = usePreferencesStore((s) => s.baseCurrency)
  const quotes = useQuotesStore((s) => s.quotes)
  const quoteBySymbol = useMemo(() => new Map(quotes.map((q) => [q.yahooSymbol, q])), [quotes])

  const [sortKey, setSortKey] = useState<SortKey>('positionValue')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [marketFilter, setMarketFilter] = useState<MarketFilter>('ALL')
  // Collapsed by default — full table takes real vertical space; showing just
  // totals until the user asks for the holdings keeps the dashboard scannable.
  const [expanded, setExpanded] = useState(false)

  const filtered = useMemo(() => holdings.filter((h) => matchesMarket(h, marketFilter)), [holdings, marketFilter])

  const sorted = useMemo(() => {
    const accessor = ACCESSORS[sortKey]
    const copy = [...filtered]
    copy.sort((a, b) => {
      const av = accessor(a)
      const bv = accessor(b)
      const cmp = typeof av === 'string' ? av.localeCompare(bv as string) : (av as number) - (bv as number)
      return sortDir === 'asc' ? cmp : -cmp
    })
    return copy
  }, [filtered, sortKey, sortDir])

  // Footer totals must reflect the filter — main's `totals` is computed over
  // every holding, which would misrepresent things once e.g. INDIA-only is selected.
  const filteredTotals = useMemo(() => {
    const result = { USD: { ...EMPTY_TOTALS }, INR: { ...EMPTY_TOTALS } }
    for (const h of filtered) {
      if (h.currency == null) continue
      const bucket = result[h.currency]
      bucket.positionValue += h.positionValue ?? 0
      bucket.unrealizedPnL += h.unrealizedPnL ?? 0
      bucket.dayChange += h.dayChange ?? 0
    }
    return result
  }, [filtered])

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

  const hasTotals = filteredTotals.USD.positionValue !== 0 || filteredTotals.INR.positionValue !== 0
  const currencyOrder = baseCurrency === 'USD' ? (['USD', 'INR'] as const) : (['INR', 'USD'] as const)

  function totalsGroups(): JSX.Element[] {
    return currencyOrder
      .filter((cur) => filteredTotals[cur].positionValue !== 0)
      .map((cur) => (
        <span key={cur} className={styles.footerGroup}>
          <span className={styles.footerLabel}>{cur} TOTAL</span>
          <span>{fmtMoney(filteredTotals[cur].positionValue, cur).replace(/^[+−]/, '')}</span>
          <span className={directionClass(filteredTotals[cur].unrealizedPnL)}>
            {fmtMoney(filteredTotals[cur].unrealizedPnL, cur)}
          </span>
        </span>
      ))
  }

  return (
    <section className={styles.panel}>
      <div className={styles.header}>
        <button
          type="button"
          className={styles.expandToggle}
          onClick={() => setExpanded((e) => !e)}
          aria-expanded={expanded}
          title={expanded ? 'Collapse' : 'Expand'}
        >
          <span className={styles.chevron}>{expanded ? '▾' : '▸'}</span>
          <span className={styles.title}>PORTFOLIO</span>
        </button>
        <span className={styles.count}>{sorted.length}</span>
        {holdings.length > 0 && (
          <div className={styles.marketFilter}>
            {MARKET_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                className={`${styles.marketPill} ${marketFilter === f.value ? styles.marketPillActive : ''}`}
                onClick={() => setMarketFilter(f.value)}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
        <div className={styles.spacer} />
        <button className={styles.addButton} onClick={onImport} title="Import holdings from a screenshot">
          IMPORT SCREENSHOT
        </button>
        <button className={styles.addButtonPrimary} onClick={onAdd} title="Add holding (N)">
          + ADD HOLDING
        </button>
      </div>

      {holdings.length === 0 ? (
        <p className={styles.empty}>No holdings yet. Add one to start tracking live P&amp;L.</p>
      ) : !expanded ? (
        <button type="button" className={styles.collapsedSummary} onClick={() => setExpanded(true)}>
          {hasTotals ? totalsGroups() : <span className={styles.footerLabel}>No P&amp;L yet</span>}
          <span className={styles.expandHint}>
            {sorted.length} holding{sorted.length === 1 ? '' : 's'} — click to expand
          </span>
        </button>
      ) : sorted.length === 0 ? (
        <p className={styles.empty}>No {marketFilter === 'INDIA' ? 'India' : 'US'} holdings.</p>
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

      {expanded && hasTotals && <div className={styles.footer}>{totalsGroups()}</div>}
    </section>
  )
}
