import { create } from 'zustand'
import type { MarketSession } from '@shared/types'

interface MarketState {
  US: MarketSession | null
  IN: MarketSession | null
}

export const useMarketStore = create<MarketState>(() => ({
  US: null,
  IN: null
}))

let initialized = false

// Reset `initialized` on cleanup so StrictMode's dev remount re-subscribes;
// see the note in quotesStore.ts for the full rationale.
export function initMarketStore(): () => void {
  if (initialized) return () => {}
  initialized = true
  // Pull current sessions so the clocks/phase badges render immediately.
  window.api.market.current().then((s) => useMarketStore.setState({ US: s.US, IN: s.IN }))
  const unsubscribe = window.api.market.onUpdate((payload) => {
    useMarketStore.setState({ US: payload.US, IN: payload.IN })
  })
  return () => {
    initialized = false
    unsubscribe()
  }
}
