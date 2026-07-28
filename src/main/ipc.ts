import { ipcMain, shell } from 'electron'
import type {
  AddHoldingInput,
  CallsUpdatePayload,
  DetailRange,
  EditHoldingPatch,
  Exchange,
  MarketUpdatePayload,
  NewsItem,
  NewsUpdatePayload,
  PortfolioHistoryRequest,
  Quote,
  QuotesUpdatePayload
} from '@shared/types'
import { getMainWindow } from './window'
import { schedulerEvents, refreshNow, subscribeSymbols, getSymbols, DEFAULT_SYMBOLS } from './services/scheduler'
import { getMarketSessions } from './services/marketHours'
import { callsEvents, getCurrentCalls, refreshCalls } from './services/callsService'
import * as cache from './services/cache'
import * as portfolioStore from './store/portfolioStore'
import { searchSymbols } from './services/symbolsService'
import { fetchStockDetail } from './services/stockDetailService'
import { getPortfolioHistory } from './services/portfolioHistoryService'
import { parsePortfolioScreenshot } from './services/aiService'
import { getAutoLaunch, setAutoLaunch } from './autolaunch'
import { refreshTrayMenu } from './tray'
import * as settingsStore from './store/settingsStore'
import {
  telegramEvents,
  getStatus as getTelegramStatus,
  testTelegramConnection,
  restartTelegramBot,
  unpairTelegram
} from './services/telegramService'
import type { TelegramSettings, TelegramStatus } from '@shared/types'

/**
 * Wires the scheduler's push events to `webContents.send` and registers
 * invoke handlers, including Phase C's portfolio/watchlist CRUD.
 *
 * Payload shapes live in `@shared/types` rather than being defined here:
 * `preload/index.ts` needs them too, and `src/renderer/env.d.ts` pulls
 * preload's types in via `import type { Api } from '../preload'` — if
 * preload imported them from this file instead, that type-only import
 * chain would drag `main/window.ts` and the whole service layer into the
 * renderer's (`tsconfig.web.json`) project boundary, which tsc's project
 * references reject.
 */

function broadcast(channel: string, payload: unknown): void {
  const win = getMainWindow()
  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, payload)
  }
}

/**
 * Re-point the scheduler at Phase B's test symbols plus whatever the
 * portfolio/watchlist now hold. `subscribeSymbols` only replaces the polled
 * set, so any symbol dropped from it also has its now-orphaned cached quote
 * removed here — otherwise it'd sit in `cache.ts` forever, never refreshed
 * and never marked stale.
 *
 * `previous` must include both the scheduler's in-memory set *and* whatever
 * `cache.ts` already has cached — the in-memory set alone resets to
 * `DEFAULT_SYMBOLS` on every process start, so a symbol removed from the
 * watchlist/portfolio in an earlier run (before this process existed) would
 * never be in `getSymbols()` and so'd never be diffed out here, leaving a
 * permanently `stale: true` quote sitting in the cache — which in turn trips
 * `MarketStatusBar`'s global "STALE" indicator forever, even though every
 * symbol actually being tracked is updating live.
 */
function resyncScheduler(): void {
  const previous = new Set([...getSymbols(), ...cache.getQuotes().map((q) => q.yahooSymbol)])
  const next = [...DEFAULT_SYMBOLS, ...portfolioStore.allSymbols()]
  subscribeSymbols(next)
  const nextSet = new Set(next)
  for (const symbol of previous) {
    if (!nextSet.has(symbol)) cache.removeQuote(symbol)
  }
}

/** Push fresh P&L to the renderer — called on portfolio mutation and on every quotes refresh. */
function broadcastPortfolio(): void {
  broadcast('portfolio:update', portfolioStore.computePortfolio(cache.getQuotes()))
}

export function registerIpc(): void {
  // Seed the scheduler with whatever was persisted from a previous run.
  resyncScheduler()

  schedulerEvents.on('quotes', (quotes: Quote[]) => {
    broadcast('quotes:update', { quotes, lastError: cache.getLastQuotesError() } satisfies QuotesUpdatePayload)
    broadcastPortfolio()
  })

  schedulerEvents.on('news', (items: NewsItem[]) => {
    broadcast('news:update', { items, lastError: cache.getLastNewsError() } satisfies NewsUpdatePayload)
  })

  schedulerEvents.on('market', (sessions: MarketUpdatePayload) => {
    broadcast('market:update', sessions)
  })

  // Trade calls (advisory F&O signals) — own service/emitter, same push pattern.
  callsEvents.on('calls', (payload: CallsUpdatePayload) => {
    broadcast('calls:update', payload)
  })

  // Telegram bot — status pushes to Settings UI; portfolio mutations made via
  // bot commands need the same resync + broadcast a renderer-driven mutation
  // gets, otherwise a bot-added symbol never starts getting quotes and the
  // open desktop UI shows a stale portfolio.
  telegramEvents.on('status', (status: TelegramStatus) => {
    broadcast('telegram:update', status)
  })
  telegramEvents.on('portfolio:changed', () => {
    resyncScheduler()
    broadcastPortfolio()
  })

  ipcMain.handle('quotes:refreshNow', async () => {
    await refreshNow()
    return { quotes: cache.getQuotes(), news: cache.getNews() }
  })

  // Snapshot getters so a freshly-loaded renderer can PULL the current
  // cached state on mount instead of relying on catching the next push.
  // Without these, a renderer that subscribes after the scheduler's initial
  // emit misses it — and since news only re-polls every few minutes, the
  // news panel would sit on "Waiting for the first news fetch…" long after
  // main already has 90 items cached. (Quotes hid this by re-polling every
  // ~17s; news didn't.) Mirrors how `portfolio:list` is pulled on init.
  ipcMain.handle('quotes:current', () => {
    return { quotes: cache.getQuotes(), lastError: cache.getLastQuotesError() } satisfies QuotesUpdatePayload
  })

  ipcMain.handle('news:current', () => {
    return { items: cache.getNews(), lastError: cache.getLastNewsError() } satisfies NewsUpdatePayload
  })

  ipcMain.handle('market:current', () => getMarketSessions() satisfies MarketUpdatePayload)

  // Trade-calls pull + manual refresh (force re-pulls daily history).
  ipcMain.handle('calls:current', () => getCurrentCalls())

  ipcMain.handle('calls:refreshNow', async () => {
    await refreshCalls(true)
    return getCurrentCalls()
  })

  ipcMain.handle('portfolio:list', () => portfolioStore.computePortfolio(cache.getQuotes()))

  ipcMain.handle('portfolio:add', (_event, input: AddHoldingInput) => {
    const result = portfolioStore.add(input)
    resyncScheduler()
    broadcastPortfolio()
    return result
  })

  ipcMain.handle('portfolio:edit', (_event, id: string, patch: EditHoldingPatch) => {
    const holding = portfolioStore.edit(id, patch)
    broadcastPortfolio()
    return holding
  })

  ipcMain.handle('portfolio:remove', (_event, id: string) => {
    portfolioStore.remove(id)
    resyncScheduler()
    broadcastPortfolio()
  })

  ipcMain.handle('watchlist:add', (_event, symbol: string, exchange: Exchange) => {
    const entry = portfolioStore.addToWatchlist(symbol, exchange)
    resyncScheduler()
    return entry
  })

  ipcMain.handle('watchlist:remove', (_event, symbol: string) => {
    portfolioStore.removeFromWatchlist(symbol)
    resyncScheduler()
  })

  ipcMain.handle('watchlist:list', () => portfolioStore.listWatchlist())

  ipcMain.handle('symbols:search', (_event, query: string) => searchSymbols(query))

  ipcMain.handle('stock:detail', (_event, yahooSymbol: string, range: DetailRange) =>
    fetchStockDetail(yahooSymbol, range)
  )

  // Phase D additions below: renderer needs to read/set launch-at-login
  // (Settings panel) and open news links in the OS browser (news items are
  // plain anchors, not window.open, so window.ts's setWindowOpenHandler
  // doesn't cover them).
  ipcMain.handle('autolaunch:get', () => getAutoLaunch())

  ipcMain.handle('autolaunch:set', (_event, enabled: boolean) => {
    setAutoLaunch(enabled)
    refreshTrayMenu()
  })

  ipcMain.handle('shell:openExternal', (_event, url: string) => shell.openExternal(url))

  ipcMain.handle('settings:getOpenAiKey', () => settingsStore.getOpenAiKey())

  ipcMain.handle('settings:setOpenAiKey', (_event, key: string) => settingsStore.setOpenAiKey(key))

  ipcMain.handle('ai:parseScreenshot', (_event, imageDataUrl: string) => parsePortfolioScreenshot(imageDataUrl))

  ipcMain.handle('settings:getTelegram', () => settingsStore.getTelegramSettings())

  ipcMain.handle('settings:setTelegram', (_event, patch: Partial<TelegramSettings>) => {
    const settings = settingsStore.setTelegramSettings(patch)
    restartTelegramBot()
    return settings
  })

  ipcMain.handle('telegram:status', () => getTelegramStatus())

  ipcMain.handle('telegram:test', () => testTelegramConnection())

  ipcMain.handle('telegram:unlink', () => {
    unpairTelegram()
    return getTelegramStatus()
  })

  ipcMain.handle('portfolio:history', (_event, req: PortfolioHistoryRequest) => getPortfolioHistory(req))
}
