import Store from 'electron-store'

/**
 * Telegram bot runtime state — distinct from user-editable config
 * (`settingsStore.ts`'s `telegramBotToken`/`telegramChatId`/`telegramEnabled`).
 * Separate `electron-store` instance (`telegram.json`), same one-file-per-concern
 * pattern as `cache.ts`/`portfolioStore.ts`/`callsService.ts`'s persisted store.
 */

interface SentCallKey {
  key: string
  at: number
}

interface TelegramPersisted {
  /** Highest processed Telegram update_id; next getUpdates uses offset = lastUpdateId + 1. */
  lastUpdateId: number
  /** Stable identity keys of calls already alerted on (see telegramService.ts's dedup key). */
  sentCallKeys: SentCallKey[]
  /** False until the first calls snapshot has been absorbed without alerting (avoids a
   *  launch-time alert blast off the cached last-good snapshot callsService re-emits). */
  bootstrapped: boolean
  /** 6-digit code the user sends as `/start <code>` to claim the chat. */
  pairingCode: string
}

const MAX_SENT_KEYS = 500
const SENT_KEY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000 // 30 days

const store = new Store<TelegramPersisted>({
  name: 'telegram',
  defaults: { lastUpdateId: 0, sentCallKeys: [], bootstrapped: false, pairingCode: '' }
})

export function getLastUpdateId(): number {
  return store.get('lastUpdateId', 0)
}

export function setLastUpdateId(id: number): void {
  store.set('lastUpdateId', id)
}

export function isBootstrapped(): boolean {
  return store.get('bootstrapped', false)
}

export function setBootstrapped(value: boolean): void {
  store.set('bootstrapped', value)
}

export function getSentCallKeySet(): Set<string> {
  return new Set(store.get('sentCallKeys', []).map((k) => k.key))
}

/** Merge new keys in, then prune by age and cap, in one write. */
export function addSentCallKeys(keys: string[]): void {
  if (keys.length === 0) return
  const now = Date.now()
  const existing = store.get('sentCallKeys', [])
  const merged = [...existing, ...keys.map((key) => ({ key, at: now }))]
  const pruned = merged.filter((k) => now - k.at <= SENT_KEY_MAX_AGE_MS)
  const capped = pruned.length > MAX_SENT_KEYS ? pruned.slice(pruned.length - MAX_SENT_KEYS) : pruned
  store.set('sentCallKeys', capped)
}

export function getPairingCode(): string {
  return store.get('pairingCode', '')
}

/** Generate and persist a fresh 6-digit pairing code (called whenever the chat is unlinked). */
export function regeneratePairingCode(): string {
  const code = String(Math.floor(100000 + Math.random() * 900000))
  store.set('pairingCode', code)
  return code
}

/** Reset runtime state when the paired chat is cleared — a stale offset/dedup set from a
 *  previous pairing shouldn't leak into a new one. */
export function resetForUnpair(): void {
  store.set('bootstrapped', false)
  store.set('sentCallKeys', [])
  regeneratePairingCode()
}
