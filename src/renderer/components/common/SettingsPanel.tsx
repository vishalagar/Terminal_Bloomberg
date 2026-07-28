import { useEffect, useState } from 'react'
import type { TelegramStatus } from '@shared/types'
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

  const [openaiApiKey, setOpenaiApiKey] = useState('')
  const [keySaved, setKeySaved] = useState(false)

  const [telegramToken, setTelegramToken] = useState('')
  const [telegramEnabled, setTelegramEnabledState] = useState(false)
  const [telegramSaved, setTelegramSaved] = useState(false)
  const [telegramStatus, setTelegramStatus] = useState<TelegramStatus | null>(null)
  const [testResult, setTestResult] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    window.api.autolaunch.get().then(setAutoLaunchState)
    window.api.settings.getOpenAiKey().then(setOpenaiApiKey)
    window.api.telegram.getSettings().then((s) => {
      setTelegramToken(s.botToken)
      setTelegramEnabledState(s.enabled)
    })
    window.api.telegram.status().then(setTelegramStatus)
    return window.api.telegram.onUpdate(setTelegramStatus)
  }, [])

  async function toggleAutoLaunch(): Promise<void> {
    if (autoLaunch == null) return
    const next = !autoLaunch
    setAutoLaunchState(next) // optimistic — this is a thin wrapper around setLoginItemSettings, it doesn't fail in practice
    await window.api.autolaunch.set(next)
  }

  async function saveOpenAiKey(): Promise<void> {
    await window.api.settings.setOpenAiKey(openaiApiKey)
    setKeySaved(true)
    setTimeout(() => setKeySaved(false), 1500)
  }

  async function saveTelegramToken(): Promise<void> {
    const settings = await window.api.telegram.setSettings({ botToken: telegramToken })
    setTelegramEnabledState(settings.enabled)
    setTelegramSaved(true)
    setTimeout(() => setTelegramSaved(false), 1500)
  }

  async function toggleTelegramEnabled(): Promise<void> {
    const next = !telegramEnabled
    setTelegramEnabledState(next)
    await window.api.telegram.setSettings({ enabled: next })
  }

  async function testTelegram(): Promise<void> {
    setTesting(true)
    setTestResult(null)
    const result = await window.api.telegram.test()
    setTesting(false)
    setTestResult(result.ok ? 'SENT' : result.message)
    setTimeout(() => setTestResult(null), 4000)
  }

  async function unlinkTelegram(): Promise<void> {
    const status = await window.api.telegram.unlink()
    setTelegramStatus(status)
  }

  function telegramStatusLine(): string {
    if (!telegramStatus) return ''
    switch (telegramStatus.state) {
      case 'DISABLED':
        return 'Bot is off'
      case 'STARTING':
        return 'Connecting…'
      case 'PAIRING':
        return telegramStatus.pairingCode
          ? `Send "/start ${telegramStatus.pairingCode}" to your bot from Telegram`
          : 'Waiting to pair…'
      case 'CONNECTED':
        return `Connected${telegramStatus.botUsername ? ` as @${telegramStatus.botUsername}` : ''} · chat ${telegramStatus.chatId}`
      case 'ERROR':
        return telegramStatus.lastError ?? 'Connection error'
      default:
        return ''
    }
  }

  return (
    <Modal title="SETTINGS" onClose={onClose} size="md">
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

        <div className={styles.row}>
          <span className={styles.label}>
            <span className={styles.labelTitle}>OpenAI API key</span>
            <span className={styles.labelHint}>Used to parse portfolio screenshots (Import Screenshot)</span>
          </span>
          <div className={styles.keyRow}>
            <input
              className={styles.textInput}
              type="password"
              value={openaiApiKey}
              onChange={(e) => setOpenaiApiKey(e.target.value)}
              placeholder="sk-..."
            />
            <button className={styles.button} onClick={() => void saveOpenAiKey()}>
              {keySaved ? 'SAVED' : 'SAVE'}
            </button>
          </div>
        </div>

        <div className={styles.sectionTitle}>Telegram bot</div>

        <div className={styles.row}>
          <span className={styles.label}>
            <span className={styles.labelTitle}>Bot token</span>
            <span className={styles.labelHint}>From @BotFather — alerts only arrive while this app is running</span>
          </span>
          <div className={styles.keyRow}>
            <input
              className={styles.textInput}
              type="password"
              value={telegramToken}
              onChange={(e) => setTelegramToken(e.target.value)}
              placeholder="123456789:AA..."
            />
            <button className={styles.button} onClick={() => void saveTelegramToken()}>
              {telegramSaved ? 'SAVED' : 'SAVE'}
            </button>
          </div>
        </div>

        <div className={styles.row}>
          <span className={styles.label}>
            <span className={styles.labelTitle}>Enable Telegram bot</span>
            <span className={styles.labelHint}>Call alerts + /portfolio, /calls, /add, /remove commands</span>
          </span>
          <button
            className={`${styles.toggle} ${telegramEnabled ? styles.toggleOn : ''}`}
            role="switch"
            aria-checked={telegramEnabled}
            disabled={!telegramToken}
            onClick={() => void toggleTelegramEnabled()}
          />
        </div>

        {telegramEnabled && (
          <div className={styles.row}>
            <span className={styles.label}>
              <span className={styles.labelTitle}>Status</span>
              <span
                className={`${styles.statusLine} ${
                  telegramStatus?.state === 'ERROR'
                    ? styles.statusErr
                    : telegramStatus?.state === 'CONNECTED'
                      ? styles.statusOk
                      : ''
                }`}
              >
                {telegramStatusLine()}
              </span>
            </span>
            <div className={styles.keyRow}>
              <button className={styles.button} onClick={() => void testTelegram()} disabled={testing}>
                {testing ? 'TESTING…' : (testResult ?? 'TEST')}
              </button>
              {telegramStatus?.chatId && (
                <button className={styles.button} onClick={() => void unlinkTelegram()}>
                  UNLINK
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
