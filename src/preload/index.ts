import { contextBridge, ipcRenderer } from 'electron'
import type {
  AddHoldingInput,
  EditHoldingPatch,
  Exchange,
  Holding,
  MarketUpdatePayload,
  NewsUpdatePayload,
  PortfolioUpdatePayload,
  QuotesUpdatePayload,
  SymbolSearchResult,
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
 * don't hit `window.ts`'s `setWindowOpenHandler`).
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
    onUpdate: (callback: (payload: QuotesUpdatePayload) => void): Unsubscribe =>
      onUpdate('quotes:update', callback)
  },

  news: {
    onUpdate: (callback: (payload: NewsUpdatePayload) => void): Unsubscribe => onUpdate('news:update', callback)
  },

  market: {
    onUpdate: (callback: (payload: MarketUpdatePayload) => void): Unsubscribe =>
      onUpdate('market:update', callback)
  },

  portfolio: {
    list: (): Promise<PortfolioUpdatePayload> => ipcRenderer.invoke('portfolio:list'),
    add: (input: AddHoldingInput): Promise<Holding> => ipcRenderer.invoke('portfolio:add', input),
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

  autolaunch: {
    get: (): Promise<boolean> => ipcRenderer.invoke('autolaunch:get'),
    set: (enabled: boolean): Promise<void> => ipcRenderer.invoke('autolaunch:set', enabled)
  },

  shell: {
    openExternal: (url: string): Promise<void> => ipcRenderer.invoke('shell:openExternal', url)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api
