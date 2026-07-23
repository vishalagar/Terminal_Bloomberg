import type { MarketPhase } from '@shared/types'
import styles from './PriceCell.module.css'

/**
 * Shared price display — every place a price appears (watchlist, portfolio,
 * quotes) goes through this so color/sign/badge/stale rules stay in one
 * place. Deliberately not typed against `Quote` directly: `EnrichedHolding`
 * carries the same shape of information (price/changePercent/currency/
 * stale) but isn't a `Quote`, so this takes the primitive fields both can
 * supply.
 */

const CURRENCY_SYMBOL: Record<'USD' | 'INR', string> = { USD: '$', INR: '₹' }

export interface PriceCellProps {
  price: number | null
  changePercent: number | null
  currency: 'USD' | 'INR' | null
  marketPhase?: MarketPhase
  stale?: boolean
}

function directionClass(changePercent: number | null): string {
  if (changePercent == null || changePercent === 0) return styles.flat
  return changePercent > 0 ? styles.up : styles.down
}

export function PriceCell({ price, changePercent, currency, marketPhase, stale }: PriceCellProps): JSX.Element {
  if (price == null) {
    return <span className={`${styles.cell} ${styles.stale}`}>&mdash;</span>
  }

  const symbol = currency ? CURRENCY_SYMBOL[currency] : ''
  const dir = directionClass(changePercent)
  const sign = changePercent != null && changePercent > 0 ? '+' : ''

  return (
    <span className={`${styles.cell} ${stale ? styles.stale : ''}`}>
      <span className={`${styles.price} ${dir}`}>
        {symbol}
        {price.toFixed(2)}
      </span>
      {changePercent != null && (
        <span className={`${styles.change} ${dir}`}>
          {sign}
          {changePercent.toFixed(2)}%
        </span>
      )}
      {marketPhase === 'PRE' && <span className={`${styles.badge} ${styles.badgePre}`}>PRE</span>}
      {marketPhase === 'POST' && <span className={`${styles.badge} ${styles.badgePost}`}>POST</span>}
      {stale && (
        <span className={styles.staleDot} title="Showing last known price">
          &#9679;
        </span>
      )}
    </span>
  )
}
