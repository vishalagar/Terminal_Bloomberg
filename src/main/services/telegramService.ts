import { EventEmitter } from 'events'
import { powerMonitor } from 'electron'
import type { CallsUpdatePayload, Exchange, TelegramStatus, TradeCall } from '@shared/types'
import * as settingsStore from '../store/settingsStore'
import * as telegramStore from '../store/telegramStore'
import * as portfolioStore from '../store/portfolioStore'
import * as cache from './cache'
import { callsEvents, getCurrentCalls } from './callsService'
import {
  chunkMessage,
  escapeHtml,
  formatCallAlert,
  formatCallsList,
  formatHelp,
  formatPortfolio,
  formatStatus
} from './telegramFormat'

/**
 * Telegram bot: long-polls the Bot API from inside the main process (no
 * inbound port, no separate server — alive only while this app is running,
 * see tasks/plan-telegram-bot.md §10). Pushes an alert on genuinely new F&O
 * calls and answers slash commands for portfolio + calls. Locked to a single
 * paired chat (`settingsStore`'s `telegramChatId`), claimed via a one-time
 * `/start <code>` pairing code rather than "first chat to message us wins".
 *
 * Raw `fetch` against api.telegram.org, no SDK — same convention as
 * `aiService.ts`'s OpenAI call. Every Bot API method is called as a POST with
 * a JSON body (Telegram accepts this uniformly, including `getUpdates`).
 */

const API_BASE = 'https://api.telegram.org'
const MAX_BACKOFF_MS = 60_000
const GET_UPDATES_TIMEOUT_S = 25
const ABORT_MS = 35_000
const ALERT_GAP_MS = 350
const MAX_ALERTS_PER_CYCLE = 5

interface TelegramMessage {
  message_id: number
  chat: { id: number | string }
  text?: string
}

interface TelegramUpdate {
  update_id: number
  message?: TelegramMessage
}

interface TelegramApiResponse<T> {
  ok: boolean
  result?: T
  description?: string
  error_code?: number
  parameters?: { retry_after?: number }
}

type TelegramApiError = Error & { statusCode?: number; retryAfter?: number }

export const telegramEvents = new EventEmitter()

let running = false
let botUsername: string | null = null
let lastError: string | null = null
let lastPollAt: number | null = null
let lastAlertAt: number | null = null
let currentState: TelegramStatus['state'] = 'DISABLED'
let backoffMs = 0
let pollTimeoutHandle: NodeJS.Timeout | null = null
let abortController: AbortController | null = null
let callsListenerAttached = false

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function callApi<T>(
  token: string,
  method: string,
  params: Record<string, unknown> = {},
  signal?: AbortSignal
): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal
    })
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : String(err))
  }

  let json: TelegramApiResponse<T> | null = null
  try {
    json = (await res.json()) as TelegramApiResponse<T>
  } catch {
    // fall through to the status-based error below
  }

  if (!json || !json.ok) {
    const err = new Error(json?.description ?? `Telegram API ${method} failed (HTTP ${res.status})`) as TelegramApiError
    err.statusCode = json?.error_code ?? res.status
    err.retryAfter = json?.parameters?.retry_after
    throw err
  }
  return json.result as T
}

async function sendMessage(token: string, chatId: string, text: string): Promise<void> {
  const chunks = chunkMessage(text)
  for (let i = 0; i < chunks.length; i++) {
    if (i > 0) await sleep(ALERT_GAP_MS)
    try {
      await callApi(token, 'sendMessage', {
        chat_id: chatId,
        text: chunks[i],
        parse_mode: 'HTML',
        disable_web_page_preview: true
      })
    } catch (err) {
      console.error('[telegram] sendMessage failed:', err instanceof Error ? err.message : err)
      return
    }
  }
}

function emitStatus(): void {
  telegramEvents.emit('status', getStatus())
}

export function getStatus(): TelegramStatus {
  const settings = settingsStore.getTelegramSettings()
  return {
    state: currentState,
    botUsername,
    chatId: settings.chatId || null,
    pairingCode: settings.chatId ? null : telegramStore.getPairingCode() || null,
    lastError,
    lastPollAt,
    lastAlertAt
  }
}

function nextBackoff(): number {
  backoffMs = backoffMs === 0 ? 2000 : Math.min(backoffMs * 2, MAX_BACKOFF_MS)
  return backoffMs
}

function handlePollError(err: unknown): void {
  const statusCode = (err as TelegramApiError)?.statusCode
  const retryAfter = (err as TelegramApiError)?.retryAfter
  lastError = err instanceof Error ? err.message : String(err)
  currentState = 'ERROR'
  emitStatus()

  if (statusCode === 401) {
    console.error('[telegram] invalid bot token — stopping poll loop until settings change')
    running = false
    return
  }

  const delay = retryAfter ? retryAfter * 1000 : statusCode === 409 ? Math.max(nextBackoff(), 30_000) : nextBackoff()
  if (running) pollTimeoutHandle = setTimeout(() => void pollUpdates(), delay)
}

function callKey(call: TradeCall): string {
  return `${call.strategy}|${call.yahooSymbol}|${call.side}|${call.entry.toFixed(2)}`
}

async function handleCallsUpdate(payload: CallsUpdatePayload): Promise<void> {
  const settings = settingsStore.getTelegramSettings()
  if (!settings.enabled || !settings.botToken || !settings.chatId) return
  if (payload.calls.length === 0 || payload.stale) return

  if (!telegramStore.isBootstrapped()) {
    // First snapshot after launch/pairing is callsService's cached last-good
    // data re-emitted verbatim — absorb it silently rather than blasting an
    // alert per existing call.
    telegramStore.addSentCallKeys(payload.calls.map(callKey))
    telegramStore.setBootstrapped(true)
    return
  }

  const sentKeys = telegramStore.getSentCallKeySet()
  const newCalls = payload.calls.filter((c) => !sentKeys.has(callKey(c)))
  if (newCalls.length === 0) return

  const toSend = newCalls.slice(0, MAX_ALERTS_PER_CYCLE)
  for (let i = 0; i < toSend.length; i++) {
    if (i > 0) await sleep(ALERT_GAP_MS)
    await sendMessage(settings.botToken, settings.chatId, formatCallAlert(toSend[i], payload.regime))
  }
  if (newCalls.length > toSend.length) {
    await sleep(ALERT_GAP_MS)
    await sendMessage(
      settings.botToken,
      settings.chatId,
      `…and ${newCalls.length - toSend.length} more new calls — send /calls to see them`
    )
  }
  lastAlertAt = Date.now()
  telegramStore.addSentCallKeys(newCalls.map(callKey))
  emitStatus()
}

function parseCommand(text: string): { cmd: string; args: string[] } {
  const [rawCmd, ...args] = text.trim().split(/\s+/)
  return { cmd: rawCmd.replace(/@\w+$/, '').toLowerCase(), args }
}

const ADD_USAGE = 'Usage: /add &lt;SYMBOL&gt; &lt;NSE|BSE|US&gt; &lt;QTY&gt; &lt;AVG_PRICE&gt;'
const REMOVE_USAGE = 'Usage: /remove &lt;id|SYMBOL&gt;'
const VALID_EXCHANGES: ReadonlySet<string> = new Set(['NSE', 'BSE', 'US'])

function handleAdd(args: string[]): string {
  if (args.length !== 4) return `⚠️ ${ADD_USAGE}`
  const [symbolRaw, exchangeRaw, qtyRaw, priceRaw] = args
  const exchange = exchangeRaw.toUpperCase()
  if (!VALID_EXCHANGES.has(exchange)) return `⚠️ Exchange must be NSE, BSE, or US.\n${ADD_USAGE}`

  const quantity = Number(qtyRaw)
  const avgBuyPrice = Number(priceRaw)
  if (!Number.isFinite(quantity) || !Number.isFinite(avgBuyPrice)) {
    return `⚠️ QTY and AVG_PRICE must be numbers.\n${ADD_USAGE}`
  }

  const { holding, merged } = portfolioStore.add({
    symbol: symbolRaw,
    exchange: exchange as Exchange,
    quantity,
    avgBuyPrice
  })
  telegramEvents.emit('portfolio:changed')
  if (merged) {
    return (
      `✅ Merged into existing <b>${escapeHtml(holding.symbol)}</b> (${holding.exchange}) — now ${holding.quantity} @ ${(holding.avgBuyPrice ?? 0).toFixed(2)}\n` +
      `id: <code>${holding.id}</code>`
    )
  }
  return (
    `✅ Added <b>${escapeHtml(holding.symbol)}</b> (${holding.exchange}) — ${holding.quantity} @ ${avgBuyPrice.toFixed(2)}\n` +
    `id: <code>${holding.id}</code>`
  )
}

function handleRemove(args: string[]): string {
  if (args.length !== 1) return `⚠️ ${REMOVE_USAGE}`
  const arg = args[0]
  const holdings = portfolioStore.list()

  const byId = holdings.find((h) => h.id === arg)
  const target =
    byId ??
    (() => {
      const symbol = arg.toUpperCase()
      const matches = holdings.filter((h) => h.symbol === symbol)
      if (matches.length > 1) return matches
      return matches[0]
    })()

  if (!target) return `No holding matching "${escapeHtml(arg)}". Send /portfolio to see ids.`

  if (Array.isArray(target)) {
    const lines = target.map((h) => `<code>${h.id}</code> — ${h.quantity} @ ${h.avgBuyPrice?.toFixed(2) ?? '—'}`)
    return `Multiple holdings match ${escapeHtml(arg.toUpperCase())}:\n${lines.join('\n')}\nRe-send /remove with the id.`
  }

  portfolioStore.remove(target.id)
  telegramEvents.emit('portfolio:changed')
  return `🗑 Removed <b>${escapeHtml(target.symbol)}</b> (${target.exchange}) — ${target.quantity} @ ${target.avgBuyPrice?.toFixed(2) ?? '—'}`
}

async function dispatchCommand(text: string): Promise<string | null> {
  const { cmd, args } = parseCommand(text)
  try {
    switch (cmd) {
      case '/help':
        return formatHelp()
      case '/status': {
        const calls = getCurrentCalls()
        return formatStatus({
          botUsername,
          callsComputedAt: calls.computedAt,
          callsStale: calls.stale,
          callsLastError: calls.lastError,
          holdingCount: portfolioStore.list().length
        })
      }
      case '/portfolio':
        return formatPortfolio(portfolioStore.computePortfolio(cache.getQuotes()))
      case '/calls': {
        const n = args[0] ? Number(args[0]) : 10
        const limit = Number.isFinite(n) && n > 0 ? Math.min(25, Math.floor(n)) : 10
        return formatCallsList(getCurrentCalls(), limit)
      }
      case '/add':
        return handleAdd(args)
      case '/remove':
        return handleRemove(args)
      case '/start':
        return null // already paired at this point — no-op
      default:
        return `Unknown command.\n\n${formatHelp()}`
    }
  } catch (err) {
    return `⚠️ ${err instanceof Error ? err.message : String(err)}`
  }
}

async function handleUpdate(update: TelegramUpdate, token: string): Promise<void> {
  const message = update.message
  if (!message?.text) return
  const chatId = String(message.chat.id)
  const settings = settingsStore.getTelegramSettings()

  if (!settings.chatId) {
    const match = /^\/start\s+(\d{6})\b/.exec(message.text.trim())
    if (match && match[1] === telegramStore.getPairingCode()) {
      settingsStore.setTelegramChatId(chatId)
      currentState = 'CONNECTED'
      emitStatus()
      await sendMessage(token, chatId, '✅ Paired. This chat now receives F&O call alerts. Send /help for commands.')
    }
    // Any other message while unpaired is dropped silently — no reply reveals
    // whether the bot exists for that chat.
    return
  }

  if (chatId !== settings.chatId) {
    console.warn(`[telegram] ignored message from chat ${chatId}`)
    return
  }

  const reply = await dispatchCommand(message.text)
  if (reply) await sendMessage(token, chatId, reply)
}

async function pollUpdates(): Promise<void> {
  if (!running) return
  const settings = settingsStore.getTelegramSettings()
  if (!settings.enabled || !settings.botToken) {
    currentState = 'DISABLED'
    emitStatus()
    return
  }

  abortController = new AbortController()
  const abortTimer = setTimeout(() => abortController?.abort(), ABORT_MS)
  try {
    const offset = telegramStore.getLastUpdateId() + 1
    const updates = await callApi<TelegramUpdate[]>(
      settings.botToken,
      'getUpdates',
      { offset, timeout: GET_UPDATES_TIMEOUT_S, allowed_updates: ['message'] },
      abortController.signal
    )
    clearTimeout(abortTimer)
    backoffMs = 0
    lastPollAt = Date.now()
    lastError = null
    currentState = settings.chatId ? 'CONNECTED' : 'PAIRING'

    for (const update of updates) {
      telegramStore.setLastUpdateId(update.update_id)
      try {
        await handleUpdate(update, settings.botToken)
      } catch (err) {
        console.error('[telegram] handleUpdate failed:', err instanceof Error ? err.message : err)
      }
    }
    emitStatus()
    if (running) pollTimeoutHandle = setTimeout(() => void pollUpdates(), 0)
  } catch (err) {
    clearTimeout(abortTimer)
    handlePollError(err)
  }
}

export async function testTelegramConnection(): Promise<{ ok: boolean; message: string }> {
  const settings = settingsStore.getTelegramSettings()
  if (!settings.botToken) return { ok: false, message: 'No bot token set.' }
  try {
    const me = await callApi<{ username: string }>(settings.botToken, 'getMe')
    botUsername = me.username
    if (settings.chatId) {
      await sendMessage(settings.botToken, settings.chatId, '✅ Test message from Terminal.')
    }
    lastError = null
    emitStatus()
    return {
      ok: true,
      message: settings.chatId
        ? `Sent to @${me.username}`
        : `Bot @${me.username} is reachable — pair a chat to receive messages.`
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    lastError = message
    currentState = 'ERROR'
    emitStatus()
    return { ok: false, message }
  }
}

export function startTelegramBot(): void {
  if (running) return
  const settings = settingsStore.getTelegramSettings()
  if (!settings.enabled || !settings.botToken) {
    currentState = 'DISABLED'
    return
  }

  running = true
  backoffMs = 0
  lastError = null
  currentState = 'STARTING'
  if (!settings.chatId && !telegramStore.getPairingCode()) {
    telegramStore.regeneratePairingCode()
  }

  if (!callsListenerAttached) {
    callsListenerAttached = true
    callsEvents.on('calls', (payload: CallsUpdatePayload) => {
      void handleCallsUpdate(payload).catch((err) => {
        console.error('[telegram] alert handling failed:', err instanceof Error ? err.message : err)
      })
    })
    // A frozen long-poll across laptop sleep won't fire until it times out on
    // its own; force an immediate re-poll on resume, same pattern as scheduler.ts.
    powerMonitor.on('resume', () => {
      if (!running) return
      if (pollTimeoutHandle) clearTimeout(pollTimeoutHandle)
      backoffMs = 0
      void pollUpdates()
    })
  }

  void callApi<{ username: string }>(settings.botToken, 'getMe')
    .then((me) => {
      botUsername = me.username
      currentState = settings.chatId ? 'CONNECTED' : 'PAIRING'
      emitStatus()
      void pollUpdates()
    })
    .catch((err) => handlePollError(err))
}

export function stopTelegramBot(): void {
  running = false
  if (pollTimeoutHandle) clearTimeout(pollTimeoutHandle)
  if (abortController) abortController.abort()
  currentState = 'DISABLED'
}

export function restartTelegramBot(): void {
  stopTelegramBot()
  startTelegramBot()
  emitStatus()
}

/** Clear the paired chat and reset dedup/bootstrap state, then restart into PAIRING. */
export function unpairTelegram(): void {
  settingsStore.setTelegramChatId('')
  telegramStore.resetForUnpair()
  restartTelegramBot()
}
