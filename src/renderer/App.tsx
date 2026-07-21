import { AppShell } from '@renderer/components/layout/AppShell'

/**
 * Phase D replaces the Phase B/C placeholder demo (inline styles, one flat
 * list of everything) with the real dashboard. All the data-fetching/IPC
 * wiring that placeholder proved out now lives in `src/renderer/stores/*`
 * instead of directly in this component tree — see `AppShell` for how it's
 * subscribed.
 */
export default function App(): JSX.Element {
  return <AppShell />
}
