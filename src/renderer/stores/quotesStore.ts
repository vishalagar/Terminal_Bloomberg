import { create } from 'zustand'
import type { Quote } from '@shared/types'

/**
 * Live quote cache mirrored from main's `quotes:update` push. `init()`
 * subscribes exactly once (AppShell calls it on mount); the returned
 * unsubscribe is for symmetry with React's effect cleanup, though in
 * practice this store lives for the app's whole lifetime.
 */

interface QuotesState {
  quotes: Quote[]
  lastError: string | null
  refreshing: boolean
  refreshNow: () => Promise<void>
}

export const useQuotesStore = create<QuotesState>((set) => ({
  quotes: [],
  lastError: null,
  refreshing: false,
  refreshNow: async () => {
    set({ refreshing: true })
    try {
      await window.api.quotes.refreshNow()
    } finally {
      set({ refreshing: false })
    }
  }
}))

let initialized = false

export function initQuotesStore(): () => void {
  if (initialized) return () => {}
  initialized = true
  return window.api.quotes.onUpdate((payload) => {
    useQuotesStore.setState({ quotes: payload.quotes, lastError: payload.lastError })
  })
}
