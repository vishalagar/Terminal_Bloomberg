import Store from 'electron-store'
import type { TelegramSettings } from '@shared/types'

/**
 * App-level settings that aren't portfolio data. Separate `electron-store`
 * instance (`settings.json`) from `portfolioStore.ts`'s `portfolio.json` and
 * Phase B's `cache.json`, same pattern of one file per concern.
 */

interface SettingsSnapshot {
  openaiApiKey: string
  telegramBotToken: string
  /** '' until a chat has been paired via `/start <code>`. */
  telegramChatId: string
  telegramEnabled: boolean
}

const store = new Store<SettingsSnapshot>({
  name: 'settings',
  defaults: { openaiApiKey: '', telegramBotToken: '', telegramChatId: '', telegramEnabled: false }
})

export function getOpenAiKey(): string {
  return store.get('openaiApiKey', '')
}

export function setOpenAiKey(key: string): void {
  store.set('openaiApiKey', key.trim())
}

export function getTelegramSettings(): TelegramSettings {
  return {
    botToken: store.get('telegramBotToken', ''),
    chatId: store.get('telegramChatId', ''),
    enabled: store.get('telegramEnabled', false)
  }
}

export function setTelegramSettings(patch: Partial<TelegramSettings>): TelegramSettings {
  if (patch.botToken !== undefined) store.set('telegramBotToken', patch.botToken.trim())
  if (patch.chatId !== undefined) store.set('telegramChatId', patch.chatId.trim())
  if (patch.enabled !== undefined) store.set('telegramEnabled', patch.enabled)
  return getTelegramSettings()
}

export function setTelegramChatId(chatId: string): void {
  store.set('telegramChatId', chatId)
}
