import type { PortfolioContributor } from '@shared/types'
import styles from './ContributorsTable.module.css'

/** Per-holding contribution to the selected range's move, sorted by |contributionAbs| (service already sorts). */

function money(n: number, currency: 'USD' | 'INR'): string {
  const symbol = currency === 'USD' ? '$' : '₹'
  const sign = n > 0 ? '+' : n < 0 ? '−' : ''
  return `${sign}${symbol}${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function ContributorsTable({
  contributors,
  currency
}: {
  contributors: PortfolioContributor[]
  currency: 'USD' | 'INR'
}): JSX.Element {
  if (contributors.length === 0) {
    return <p className={styles.empty}>No contribution data for this range.</p>
  }

  const maxAbsPercent = Math.max(...contributors.map((c) => Math.abs(c.contributionPercent)), 1)

  return (
    <div className={styles.wrap}>
      <div className={styles.header}>
        <span className={styles.title}>CONTRIBUTORS</span>
      </div>
      <div className={styles.rows}>
        {contributors.map((c) => {
          const barWidth = Math.min(100, (Math.abs(c.contributionPercent) / maxAbsPercent) * 100)
          const up = c.contributionAbs >= 0
          return (
            <div key={c.yahooSymbol} className={styles.row}>
              <span className={styles.symbol}>
                {c.symbol}
                {c.partial && <span className={styles.partialTag}>NEW</span>}
              </span>
              <span className={styles.barTrack}>
                <span
                  className={`${styles.bar} ${up ? styles.barUp : styles.barDown}`}
                  style={{ width: `${barWidth}%` }}
                />
              </span>
              <span className={`${styles.value} ${up ? styles.up : styles.down}`}>
                {money(c.contributionAbs, currency)}
              </span>
              <span className={styles.percent}>
                {c.returnPercent >= 0 ? '+' : ''}
                {c.returnPercent.toFixed(1)}%
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
