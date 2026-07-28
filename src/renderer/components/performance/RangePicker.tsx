import { useState } from 'react'
import type { PerformanceRangePreset } from '@shared/types'
import styles from './RangePicker.module.css'

/**
 * Preset pills + a CUSTOM option revealing two native `<input type="date">`
 * (CSP-safe, no dependency) — the user's literal ask was "track the whole
 * portfolio from a particular date", so a custom start date is a first-class
 * option here, not buried behind the presets.
 */

const PRESETS: { value: PerformanceRangePreset; label: string }[] = [
  { value: '1M', label: '1M' },
  { value: '3M', label: '3M' },
  { value: '6M', label: '6M' },
  { value: 'YTD', label: 'YTD' },
  { value: '1Y', label: '1Y' },
  { value: '2Y', label: '2Y' },
  { value: '5Y', label: '5Y' },
  { value: 'MAX', label: 'MAX' }
]

function toDateInputValue(ms: number | null): string {
  if (ms == null) return ''
  return new Date(ms).toISOString().slice(0, 10)
}

function fromDateInputValue(s: string): number | undefined {
  if (!s) return undefined
  return new Date(`${s}T00:00:00`).getTime()
}

interface RangePickerProps {
  preset: PerformanceRangePreset
  customStart: number | null
  customEnd: number | null
  onChange: (preset: PerformanceRangePreset, start?: number, end?: number) => void
}

export function RangePicker({ preset, customStart, customEnd, onChange }: RangePickerProps): JSX.Element {
  const [draftStart, setDraftStart] = useState(toDateInputValue(customStart))
  const [draftEnd, setDraftEnd] = useState(toDateInputValue(customEnd))

  function applyCustom(): void {
    const start = fromDateInputValue(draftStart)
    const end = fromDateInputValue(draftEnd)
    if (start == null) return
    onChange('CUSTOM', start, end)
  }

  return (
    <div className={styles.picker}>
      <div className={styles.pills}>
        {PRESETS.map((p) => (
          <button
            key={p.value}
            type="button"
            className={`${styles.pill} ${preset === p.value ? styles.pillActive : ''}`}
            onClick={() => onChange(p.value)}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          className={`${styles.pill} ${preset === 'CUSTOM' ? styles.pillActive : ''}`}
          onClick={() => preset !== 'CUSTOM' && applyCustom()}
        >
          CUSTOM
        </button>
      </div>

      {preset === 'CUSTOM' && (
        <div className={styles.customRow}>
          <input
            className={styles.dateInput}
            type="date"
            value={draftStart}
            max={draftEnd || toDateInputValue(Date.now())}
            onChange={(e) => setDraftStart(e.target.value)}
          />
          <span className={styles.customSep}>to</span>
          <input
            className={styles.dateInput}
            type="date"
            value={draftEnd}
            min={draftStart}
            max={toDateInputValue(Date.now())}
            onChange={(e) => setDraftEnd(e.target.value)}
          />
          <button type="button" className={styles.applyButton} onClick={applyCustom} disabled={!draftStart}>
            APPLY
          </button>
        </div>
      )}
    </div>
  )
}
