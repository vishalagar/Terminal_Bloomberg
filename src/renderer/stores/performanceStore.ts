import { create } from 'zustand'
import type { PerformanceRangePreset, PortfolioHistoryRequest, PortfolioHistoryResponse } from '@shared/types'

/**
 * Portfolio Performance state — request/response, not a push feed. Unlike
 * `callsStore`/`quotesStore`, a historical curve for a user-picked range has
 * no live aspect beyond the response's own optional trailing live point, so
 * there's no `init*`/subscription here — `PerformanceView` calls `load()` on
 * mount and whenever the range or the portfolio's holdings change.
 */

interface PerformanceState {
  preset: PerformanceRangePreset
  customStart: number | null
  customEnd: number | null
  currency: 'USD' | 'INR' | null
  data: PortfolioHistoryResponse | null
  loading: boolean
  error: string | null
  setRange: (preset: PerformanceRangePreset, start?: number, end?: number) => void
  setCurrency: (currency: 'USD' | 'INR') => void
  load: (force?: boolean) => Promise<void>
}

// Monotonic counter guards against an earlier, slower request's response
// landing after a later one (e.g. rapid preset clicks) and clobbering it.
let requestId = 0

export const usePerformanceStore = create<PerformanceState>((set, get) => ({
  preset: '1Y',
  customStart: null,
  customEnd: null,
  currency: null,
  data: null,
  loading: false,
  error: null,

  setRange: (preset, start, end) => {
    set({ preset, customStart: start ?? null, customEnd: end ?? null })
    void get().load()
  },

  setCurrency: (currency) => set({ currency }),

  load: async (force = false) => {
    const { preset, customStart, customEnd } = get()
    const myRequestId = ++requestId
    set({ loading: true, error: null })

    const req: PortfolioHistoryRequest = {
      preset,
      startDate: preset === 'CUSTOM' ? (customStart ?? undefined) : undefined,
      endDate: preset === 'CUSTOM' ? (customEnd ?? undefined) : undefined,
      force
    }

    try {
      const data = await window.api.performance.history(req)
      if (myRequestId !== requestId) return // superseded by a newer request

      set((state) => {
        const currencies = data.series.map((s) => s.currency)
        const currency =
          state.currency && currencies.includes(state.currency) ? state.currency : (currencies[0] ?? null)
        return { data, currency, loading: false, error: data.error }
      })
    } catch (err) {
      if (myRequestId !== requestId) return
      set({ loading: false, error: err instanceof Error ? err.message : String(err) })
    }
  }
}))
