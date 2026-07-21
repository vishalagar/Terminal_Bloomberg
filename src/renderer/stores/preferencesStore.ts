import { create } from 'zustand'

/**
 * Local-only UI preferences — no backend persistence (out of scope per
 * ARCHITECTURE.md's Portfolio Model, which explicitly defers FX-normalized
 * totals). `baseCurrency` doesn't convert anything; it just controls which
 * per-currency subtotal is listed first in the Portfolio Table footer, so
 * the Settings control has a real, visible effect rather than being inert.
 * Persisted to localStorage so it survives an app restart even without a
 * main-process store.
 */

const STORAGE_KEY = 'terminal:baseCurrency'

function loadInitial(): 'USD' | 'INR' {
  const stored = localStorage.getItem(STORAGE_KEY)
  return stored === 'INR' ? 'INR' : 'USD'
}

interface PreferencesState {
  baseCurrency: 'USD' | 'INR'
  setBaseCurrency: (currency: 'USD' | 'INR') => void
}

export const usePreferencesStore = create<PreferencesState>((set) => ({
  baseCurrency: loadInitial(),
  setBaseCurrency: (currency) => {
    localStorage.setItem(STORAGE_KEY, currency)
    set({ baseCurrency: currency })
  }
}))
