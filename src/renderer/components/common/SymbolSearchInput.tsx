import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { SymbolSearchResult } from '@shared/types'
import styles from './SymbolSearchInput.module.css'

/**
 * Debounced symbol/company-name autocomplete backed by `symbols:search`
 * (Yahoo's search endpoint). Added post-launch per user report: "there
 * should be a dropdown because I don't know if the symbol is correct or
 * wrong and there should be search by name too."
 *
 * Purely additive on top of the existing plain symbol `<input>` — callers
 * keep owning `symbol`/`exchange` state and their own exchange `<select>`
 * for manual entry (Yahoo's search won't have every obscure ticker);
 * `onSelect` just fills both in when the user picks a suggestion.
 */

interface SymbolSearchInputProps {
  value: string
  onChange: (value: string) => void
  onSelect: (result: SymbolSearchResult) => void
  placeholder?: string
  disabled?: boolean
  autoFocus?: boolean
  className?: string
}

const DEBOUNCE_MS = 275
const MIN_QUERY_LENGTH = 2

export function SymbolSearchInput({
  value,
  onChange,
  onSelect,
  placeholder,
  disabled,
  autoFocus,
  className
}: SymbolSearchInputProps): JSX.Element {
  const [results, setResults] = useState<SymbolSearchResult[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [highlighted, setHighlighted] = useState(-1)
  const requestIdRef = useRef(0)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const query = value.trim()
    if (query.length < MIN_QUERY_LENGTH) {
      requestIdRef.current++
      setResults([])
      setLoading(false)
      setOpen(false)
      return
    }
    setLoading(true)
    const requestId = ++requestIdRef.current
    const timer = setTimeout(() => {
      window.api.symbols
        .search(query)
        .then((res) => {
          if (requestIdRef.current !== requestId) return
          setResults(res)
          setOpen(true)
          setHighlighted(-1)
        })
        .catch(() => {
          if (requestIdRef.current !== requestId) return
          setResults([])
        })
        .finally(() => {
          if (requestIdRef.current !== requestId) return
          setLoading(false)
        })
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [value])

  useEffect(() => {
    function onDocMouseDown(e: MouseEvent): void {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocMouseDown)
    return () => document.removeEventListener('mousedown', onDocMouseDown)
  }, [])

  function pick(result: SymbolSearchResult): void {
    onSelect(result)
    setResults([])
    setOpen(false)
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>): void {
    if (!open || results.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlighted((i) => (i + 1) % results.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlighted((i) => (i <= 0 ? results.length - 1 : i - 1))
    } else if (e.key === 'Enter') {
      if (highlighted >= 0) {
        e.preventDefault()
        pick(results[highlighted])
      }
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div className={styles.container} ref={containerRef}>
      <input
        className={className ?? styles.input}
        value={value}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        onFocus={() => results.length > 0 && setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        disabled={disabled}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
      />
      {open && (
        <div className={styles.dropdown} role="listbox">
          {loading && <div className={styles.status}>Searching…</div>}
          {!loading && results.length === 0 && <div className={styles.status}>No matches</div>}
          {!loading &&
            results.map((r, i) => (
              <button
                type="button"
                key={`${r.exchange}:${r.symbol}`}
                role="option"
                aria-selected={i === highlighted}
                className={`${styles.option} ${i === highlighted ? styles.optionActive : ''}`}
                onMouseEnter={() => setHighlighted(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(r)}
              >
                <span className={styles.optionSymbol}>{r.symbol}</span>
                <span className={styles.optionName}>{r.name}</span>
                <span className={styles.optionExchange}>{r.exchange}</span>
              </button>
            ))}
        </div>
      )}
    </div>
  )
}
