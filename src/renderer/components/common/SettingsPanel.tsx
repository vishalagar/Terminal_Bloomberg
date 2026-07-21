import { useEffect, useState } from 'react'
import { useQuotesStore } from '@renderer/stores/quotesStore'
import { usePreferencesStore } from '@renderer/stores/preferencesStore'
import { Modal } from './Modal'
import styles from './SettingsPanel.module.css'

/**
 * Launch-at-login toggle (`autolaunch:get/set`, added to IPC in Phase D —
 * Phase A/B/C never exposed it to the renderer), refresh-now, and a base
 * currency display preference. The base currency preference is local-only
 * (see `preferencesStore.ts`) — ARCHITECTURE.md explicitly defers
 * FX-normalized totals, so this doesn't convert anything, it just orders
 * the Portfolio Table's per-currency footer.
 */

export function SettingsPanel({ onClose }: { onClose: () => void }): JSX.Element {
  const [autoLaunch, setAutoLaunchState] = useState<boolean | null>(null)
  const refreshNow = useQuotesStore((s) => s.refreshNow)
  const refreshing = useQuotesStore((s) => s.refreshing)
  const baseCurrency = usePreferencesStore((s) => s.baseCurrency)
  const setBaseCurrency = usePreferencesStore((s) => s.setBaseCurrency)

  useEffect(() => {
    window.api.autolaunch.get().then(setAutoLaunchState)
  }, [])

  async function toggleAutoLaunch(): Promise<void> {
    if (autoLaunch == null) return
    const next = !autoLaunch
    setAutoLaunchState(next) // optimistic — this is a thin wrapper around setLoginItemSettings, it doesn't fail in practice
    await window.api.autolaunch.set(next)
  }

  return (
    <Modal title="SETTINGS" onClose={onClose}>
      <div className={styles.list}>
        <div className={styles.row}>
          <span className={styles.label}>
            <span className={styles.labelTitle}>Launch at login</span>
            <span className={styles.labelHint}>Starts hidden in the tray on sign-in</span>
          </span>
          <button
            className={`${styles.toggle} ${autoLaunch ? styles.toggleOn : ''}`}
            role="switch"
            aria-checked={autoLaunch ?? false}
            disabled={autoLaunch == null}
            onClick={() => void toggleAutoLaunch()}
          />
        </div>

        <div className={styles.row}>
          <span className={styles.label}>
            <span className={styles.labelTitle}>Refresh data now</span>
            <span className={styles.labelHint}>Fetches quotes + news immediately</span>
          </span>
          <button className={styles.button} onClick={() => void refreshNow()} disabled={refreshing}>
            {refreshing ? 'REFRESHING…' : 'REFRESH'}
          </button>
        </div>

        <div className={styles.row}>
          <span className={styles.label}>
            <span className={styles.labelTitle}>Preferred currency</span>
            <span className={styles.labelHint}>Which subtotal is listed first — totals are never converted</span>
          </span>
          <select
            className={styles.select}
            value={baseCurrency}
            onChange={(e) => setBaseCurrency(e.target.value as 'USD' | 'INR')}
          >
            <option value="USD">USD</option>
            <option value="INR">INR</option>
          </select>
        </div>
      </div>
    </Modal>
  )
}
