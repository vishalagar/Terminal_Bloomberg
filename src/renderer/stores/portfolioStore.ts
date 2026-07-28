import { create } from 'zustand'
import type {
  AddHoldingInput,
  AddHoldingResult,
  CurrencyTotals,
  EditHoldingPatch,
  EnrichedHolding,
  Exchange,
  WatchlistEntry
} from '@shared/types'

/**
 * Holdings + P&L mirror main's `portfolio:update` push (fired on every
 * mutation and on every quotes refresh, so this stays live without polling
 * here). Watchlist has no push channel — it carries no live P&L, so each
 * mutation just re-fetches the list via `watchlist:list` and sets it
 * directly; simpler than adding a second push channel for something this
 * small.
 *
 * Mutation actions call straight through to `window.api.*` and let
 * rejections propagate — Phase C's `portfolioStore` (main process) already
 * throws descriptive validation errors (e.g. "Holding requires
 * avgBuyPrice or amountInvested"); callers (the Add/Edit form) catch and
 * display them rather than this store re-implementing validation.
 */

const EMPTY_TOTALS: CurrencyTotals = { positionValue: 0, unrealizedPnL: 0, dayChange: 0 }

interface PortfolioState {
  holdings: EnrichedHolding[]
  totals: { USD: CurrencyTotals; INR: CurrencyTotals }
  watchlist: WatchlistEntry[]
  addHolding: (input: AddHoldingInput) => Promise<AddHoldingResult>
  editHolding: (id: string, patch: EditHoldingPatch) => Promise<void>
  removeHolding: (id: string) => Promise<void>
  addToWatchlist: (symbol: string, exchange: Exchange) => Promise<void>
  removeFromWatchlist: (symbol: string) => Promise<void>
}

async function refreshWatchlist(): Promise<void> {
  const watchlist = await window.api.watchlist.list()
  usePortfolioStore.setState({ watchlist })
}

export const usePortfolioStore = create<PortfolioState>(() => ({
  holdings: [],
  totals: { USD: { ...EMPTY_TOTALS }, INR: { ...EMPTY_TOTALS } },
  watchlist: [],
  addHolding: async (input) => {
    return window.api.portfolio.add(input)
  },
  editHolding: async (id, patch) => {
    await window.api.portfolio.edit(id, patch)
  },
  removeHolding: async (id) => {
    await window.api.portfolio.remove(id)
  },
  addToWatchlist: async (symbol, exchange) => {
    await window.api.watchlist.add(symbol, exchange)
    await refreshWatchlist()
  },
  removeFromWatchlist: async (symbol) => {
    await window.api.watchlist.remove(symbol)
    await refreshWatchlist()
  }
}))

let initialized = false

// Reset `initialized` on cleanup so StrictMode's dev remount re-subscribes;
// see the note in quotesStore.ts for the full rationale.
export function initPortfolioStore(): () => void {
  if (initialized) return () => {}
  initialized = true

  window.api.portfolio.list().then((payload) => usePortfolioStore.setState(payload))
  void refreshWatchlist()

  const unsubscribe = window.api.portfolio.onUpdate((payload) => {
    usePortfolioStore.setState({ holdings: payload.holdings, totals: payload.totals })
  })
  return () => {
    initialized = false
    unsubscribe()
  }
}
