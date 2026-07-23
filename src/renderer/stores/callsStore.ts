import { create } from 'zustand'
import type { CallsUpdatePayload, RegimeContext, TradeCall } from '@shared/types'

/**
 * Advisory trade-calls state, mirrored from main's `calls:update` push. Same
 * init pattern as `quotesStore`: pull the current snapshot on mount (so the
 * table shows the last-computed calls instantly), then subscribe for pushes.
 * The `initialized` latch is reset on cleanup so StrictMode's dev remount
 * re-subscribes — see `quotesStore.ts` for the full rationale.
 */

interface CallsState {
  calls: TradeCall[]
  regime: RegimeContext | null
  computedAt: number | null
  stale: boolean
  lastError: string | null
  refreshing: boolean
  refreshNow: () => Promise<void>
}

function applyPayload(payload: CallsUpdatePayload): Partial<CallsState> {
  return {
    calls: payload.calls,
    regime: payload.regime,
    computedAt: payload.computedAt,
    stale: payload.stale,
    lastError: payload.lastError
  }
}

export const useCallsStore = create<CallsState>((set) => ({
  calls: [],
  regime: null,
  computedAt: null,
  stale: false,
  lastError: null,
  refreshing: false,
  refreshNow: async () => {
    set({ refreshing: true })
    try {
      const payload = await window.api.calls.refreshNow()
      set(applyPayload(payload))
    } finally {
      set({ refreshing: false })
    }
  }
}))

let initialized = false

export function initCallsStore(): () => void {
  if (initialized) return () => {}
  initialized = true
  window.api.calls.current().then((p) => useCallsStore.setState(applyPayload(p)))
  const unsubscribe = window.api.calls.onUpdate((payload) => {
    useCallsStore.setState(applyPayload(payload))
  })
  return () => {
    initialized = false
    unsubscribe()
  }
}
