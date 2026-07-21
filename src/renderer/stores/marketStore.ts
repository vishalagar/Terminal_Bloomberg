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

export function initMarketStore(): () => void {
  if (initialized) return () => {}
  initialized = true
  return window.api.market.onUpdate((payload) => {
    useMarketStore.setState({ US: payload.US, IN: payload.IN })
  })
}
