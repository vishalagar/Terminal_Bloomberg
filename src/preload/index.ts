import { contextBridge, ipcRenderer } from 'electron'
import type {
  AddHoldingInput,
  AddHoldingResult,
  CallsUpdatePayload,
  DetailRange,
  EditHoldingPatch,
  Exchange,
  Holding,
  MarketUpdatePayload,
  NewsUpdatePayload,
  ParsedHolding,
  PortfolioHistoryRequest,
  PortfolioHistoryResponse,
  PortfolioUpdatePayload,
  QuotesUpdatePayload,
  StockDetail,
  SymbolSearchResult,
  TelegramSettings,
  TelegramStatus,
  WatchlistEntry
} from '@shared/types'

/**
 * `contextIsolation: true` + `nodeIntegration: false` are set in
 * `src/main/window.ts`'s webPreferences; this file is the only thing
 * allowed to reach into Node/Electron internals from the renderer's
 * perspective. Phase B added the quotes/news/market data-layer bridge on
 * top of Phase A's `ping()` smoke test; Phase C adds portfolio/watchlist
 * invokes per ARCHITECTURE.md's full IPC contract. Phase D adds
 * `watchlist:list` (Settings/Watchlist UI needs to read the current list,
 * not just mutate it), `autolaunch:get/set` (Settings panel toggle), and
 * `shell:openExternal` (News Feed link clicks are plain anchors, so they
 * don't hit `window.ts`'s `setWindowOpenHandler`). The `calls` bridge
 * (advisory F&O trade signals) follows the same current()+onUpdate() shape
 * as quotes/news/market.
 */

type Unsubscribe = () => void

function onUpdate<T>(channel: string, callback: (payload: T) => void): Unsubscribe {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api = {
  ping: (): string => 'pong',

  quotes: {
    /** Ask main to refresh quotes+news immediately instead of waiting for the next scheduled poll. */
    refreshNow: (): Promise<{ quotes: unknown; news: unknown }> => ipcRenderer.invoke('quotes:refreshNow'),
    /** Pull the current cached quotes on mount (so a late subscriber doesn't wait for the next push). */
    current: (): Promise<QuotesUpdatePayload> => ipcRenderer.invoke('quotes:current'),
    onUpdate: (callback: (payload: QuotesUpdatePayload) => void): Unsubscribe => onUpdate('quotes:update', callback)
  },

  news: {
    /** Pull the current cached news on mount (news re-polls only every few minutes, so catching the push is unreliable). */
    current: (): Promise<NewsUpdatePayload> => ipcRenderer.invoke('news:current'),
    onUpdate: (callback: (payload: NewsUpdatePayload) => void): Unsubscribe => onUpdate('news:update', callback)
  },

  market: {
    /** Pull the current market sessions on mount. */
    current: (): Promise<MarketUpdatePayload> => ipcRenderer.invoke('market:current'),
    onUpdate: (callback: (payload: MarketUpdatePayload) => void): Unsubscribe => onUpdate('market:update', callback)
  },

  calls: {
    /** Pull the current computed calls + regime on mount. */
    current: (): Promise<CallsUpdatePayload> => ipcRenderer.invoke('calls:current'),
    /** Force a full recompute (re-pulls daily history). */
    refreshNow: (): Promise<CallsUpdatePayload> => ipcRenderer.invoke('calls:refreshNow'),
    onUpdate: (callback: (payload: CallsUpdatePayload) => void): Unsubscribe => onUpdate('calls:update', callback)
  },

  portfolio: {
    list: (): Promise<PortfolioUpdatePayload> => ipcRenderer.invoke('portfolio:list'),
    add: (input: AddHoldingInput): Promise<AddHoldingResult> => ipcRenderer.invoke('portfolio:add', input),
    edit: (id: string, patch: EditHoldingPatch): Promise<Holding> => ipcRenderer.invoke('portfolio:edit', id, patch),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('portfolio:remove', id),
    onUpdate: (callback: (payload: PortfolioUpdatePayload) => void): Unsubscribe =>
      onUpdate('portfolio:update', callback)
  },

  watchlist: {
    list: (): Promise<WatchlistEntry[]> => ipcRenderer.invoke('watchlist:list'),
    add: (symbol: string, exchange: Exchange): Promise<WatchlistEntry> =>
      ipcRenderer.invoke('watchlist:add', symbol, exchange),
    remove: (symbol: string): Promise<void> => ipcRenderer.invoke('watchlist:remove', symbol)
  },

  symbols: {
    search: (query: string): Promise<SymbolSearchResult[]> => ipcRenderer.invoke('symbols:search', query)
  },

  stock: {
    /** Price history + stats + best-effort fundamentals/earnings/events for a symbol. */
    detail: (yahooSymbol: string, range: DetailRange): Promise<StockDetail> =>
      ipcRenderer.invoke('stock:detail', yahooSymbol, range)
  },

  autolaunch: {
    get: (): Promise<boolean> => ipcRenderer.invoke('autolaunch:get'),
    set: (enabled: boolean): Promise<void> => ipcRenderer.invoke('autolaunch:set', enabled)
  },

  shell: {
    openExternal: (url: string): Promise<void> => ipcRenderer.invoke('shell:openExternal', url)
  },

  settings: {
    getOpenAiKey: (): Promise<string> => ipcRenderer.invoke('settings:getOpenAiKey'),
    setOpenAiKey: (key: string): Promise<void> => ipcRenderer.invoke('settings:setOpenAiKey', key)
  },

  ai: {
    parseScreenshot: (imageDataUrl: string): Promise<ParsedHolding[]> =>
      ipcRenderer.invoke('ai:parseScreenshot', imageDataUrl)
  },

  performance: {
    history: (req: PortfolioHistoryRequest): Promise<PortfolioHistoryResponse> =>
      ipcRenderer.invoke('portfolio:history', req)
  },

  telegram: {
    getSettings: (): Promise<TelegramSettings> => ipcRenderer.invoke('settings:getTelegram'),
    setSettings: (patch: Partial<TelegramSettings>): Promise<TelegramSettings> =>
      ipcRenderer.invoke('settings:setTelegram', patch),
    status: (): Promise<TelegramStatus> => ipcRenderer.invoke('telegram:status'),
    test: (): Promise<{ ok: boolean; message: string }> => ipcRenderer.invoke('telegram:test'),
    unlink: (): Promise<TelegramStatus> => ipcRenderer.invoke('telegram:unlink'),
    onUpdate: (callback: (payload: TelegramStatus) => void): Unsubscribe => onUpdate('telegram:update', callback)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api
