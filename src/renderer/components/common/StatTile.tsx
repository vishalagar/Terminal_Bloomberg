import styles from './StatTile.module.css'

/**
 * Reusable KPI tile — label + big mono value + optional signed sub-line.
 * Used by the dashboard hero row and the Performance stat grid so both
 * read as one visual system rather than two different "big number" styles.
 */

interface StatTileProps {
  label: string
  value: string
  sub?: string
  direction?: 'up' | 'down' | 'flat'
  size?: 'md' | 'lg'
}

const DIRECTION_CLASS: Record<'up' | 'down' | 'flat', string> = {
  up: styles.up,
  down: styles.down,
  flat: styles.flat
}

export function StatTile({ label, value, sub, direction, size = 'md' }: StatTileProps): JSX.Element {
  return (
    <div className={styles.tile}>
      <span className={styles.label}>{label}</span>
      <span className={`${styles.value} ${size === 'lg' ? styles.valueLg : ''}`}>{value}</span>
      {sub && <span className={`${styles.sub} ${direction ? DIRECTION_CLASS[direction] : ''}`}>{sub}</span>}
    </div>
  )
}
