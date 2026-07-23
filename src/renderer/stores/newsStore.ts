import { create } from 'zustand'
import type { NewsItem } from '@shared/types'

interface NewsState {
  items: NewsItem[]
  lastError: string | null
}

export const useNewsStore = create<NewsState>(() => ({
  items: [],
  lastError: null
}))

let initialized = false

// Reset `initialized` on cleanup so StrictMode's dev remount re-subscribes;
// see the note in quotesStore.ts for the full rationale.
export function initNewsStore(): () => void {
  if (initialized) return () => {}
  initialized = true
  // Pull the already-cached news immediately — news re-polls only every few
  // minutes, so a late subscriber that relied on the push would otherwise sit
  // on the empty "Waiting for the first news fetch…" state for minutes.
  window.api.news.current().then((p) => useNewsStore.setState({ items: p.items, lastError: p.lastError }))
  const unsubscribe = window.api.news.onUpdate((payload) => {
    useNewsStore.setState({ items: payload.items, lastError: payload.lastError })
  })
  return () => {
    initialized = false
    unsubscribe()
  }
}
