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

// The returned cleanup resets `initialized` so a later re-init re-subscribes.
// Without the reset, React 18 StrictMode's dev-mode mount→cleanup→remount
// cycle would run the cleanup (removing the listener) and then hit the guard
// on remount, leaving the store permanently unsubscribed — no live quotes.
export function initQuotesStore(): () => void {
  if (initialized) return () => {}
  initialized = true
  // Pull whatever's already cached so quotes show immediately on mount,
  // rather than waiting for the next scheduled push.
  window.api.quotes.current().then((p) => useQuotesStore.setState({ quotes: p.quotes, lastError: p.lastError }))
  const unsubscribe = window.api.quotes.onUpdate((payload) => {
    useQuotesStore.setState({ quotes: payload.quotes, lastError: payload.lastError })
  })
  return () => {
    initialized = false
    unsubscribe()
  }
}
