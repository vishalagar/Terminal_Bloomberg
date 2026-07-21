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

export function initNewsStore(): () => void {
  if (initialized) return () => {}
  initialized = true
  return window.api.news.onUpdate((payload) => {
    useNewsStore.setState({ items: payload.items, lastError: payload.lastError })
  })
}
