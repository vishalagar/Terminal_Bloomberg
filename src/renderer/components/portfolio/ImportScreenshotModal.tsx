import { useRef, useState } from 'react'
import type { ChangeEvent, ClipboardEvent, DragEvent } from 'react'
import type { EnrichedHolding, Exchange, ParsedHolding } from '@shared/types'
import { usePortfolioStore } from '@renderer/stores/portfolioStore'
import { Modal } from '@renderer/components/common/Modal'
import { SymbolSearchInput } from '@renderer/components/common/SymbolSearchInput'
import styles from './ImportScreenshotModal.module.css'

/**
 * Up to `MAX_IMAGES` screenshots -> OpenAI vision (one call per image, run
 * in parallel) -> a single merged editable review table -> bulk
 * `portfolioStore.addHolding`. Mirrors `AddStockModal`'s error-surfacing
 * (thrown `Error` messages shown verbatim) and reuses `SymbolSearchInput`
 * so a user can correct a misread ticker the same way they'd type one in
 * manually.
 *
 * Duplicate symbol+exchange rows are never allowed to become two portfolio
 * lines: `portfolioStore.add` (main process) merges quantity/cost into the
 * existing holding instead of creating a second one. This modal flags that
 * ahead of submit — both against what's already in the portfolio and against
 * earlier rows in the same batch (two screenshots showing the same stock) —
 * so it's not a silent surprise when the row disappears into an existing one.
 */

const MAX_IMAGES = 10

type Stage = 'capture' | 'parsing' | 'review'

interface CapturedImage {
  id: string
  dataUrl: string
}

interface ReviewRow {
  key: string
  included: boolean
  symbol: string
  exchange: Exchange
  quantity: string
  avgBuyPrice: string
  addError?: string
}

function dedupeKey(symbol: string, exchange: Exchange): string {
  return `${exchange}:${symbol.trim().toUpperCase()}`
}

/** Live duplicate check — recomputed on every render so editing a row's symbol/exchange
 *  (e.g. correcting a misread ticker) immediately updates the flag. */
function findDuplicateNote(
  row: ReviewRow,
  index: number,
  rows: ReviewRow[],
  holdings: EnrichedHolding[]
): string | null {
  if (!row.symbol.trim()) return null
  const key = dedupeKey(row.symbol, row.exchange)

  const existing = holdings.find((h) => dedupeKey(h.symbol, h.exchange) === key)
  if (existing) {
    const price = existing.avgBuyPrice != null ? existing.avgBuyPrice.toFixed(2) : '—'
    return `Already in portfolio (${existing.quantity} @ ${price}) — adding will merge quantities, not duplicate`
  }

  const earlier = rows.findIndex((r, i) => i < index && r.included && dedupeKey(r.symbol, r.exchange) === key)
  if (earlier !== -1) {
    return 'Same stock as a row above — both will merge into one holding'
  }

  return null
}

function toReviewRow(h: ParsedHolding, key: string): ReviewRow {
  return {
    key,
    included: true,
    symbol: h.symbol,
    exchange: h.exchange,
    quantity: String(h.quantity),
    avgBuyPrice: h.avgBuyPrice != null ? String(h.avgBuyPrice) : ''
  }
}

function readImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error ?? new Error('Could not read image'))
    reader.readAsDataURL(file)
  })
}

export function ImportScreenshotModal({ onClose }: { onClose: () => void }): JSX.Element {
  const addHolding = usePortfolioStore((s) => s.addHolding)
  const holdings = usePortfolioStore((s) => s.holdings)

  const [stage, setStage] = useState<Stage>('capture')
  const [images, setImages] = useState<CapturedImage[]>([])
  const [error, setError] = useState<string | null>(null)
  const [parseErrors, setParseErrors] = useState<string[]>([])
  const [rows, setRows] = useState<ReviewRow[]>([])
  const [adding, setAdding] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const remainingSlots = MAX_IMAGES - images.length

  async function loadImages(files: FileList | File[] | null | undefined): Promise<void> {
    if (!files) return
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'))
    if (imageFiles.length === 0) return

    setError(null)
    const toLoad = imageFiles.slice(0, remainingSlots)
    if (imageFiles.length > toLoad.length) {
      setError(
        `Only ${remainingSlots} more screenshot${remainingSlots === 1 ? '' : 's'} can be added (max ${MAX_IMAGES}).`
      )
    }

    try {
      const loaded = await Promise.all(
        toLoad.map(async (file) => ({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          dataUrl: await readImageFile(file)
        }))
      )
      setImages((prev) => [...prev, ...loaded])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  function handleFileInput(e: ChangeEvent<HTMLInputElement>): void {
    void loadImages(e.target.files)
    e.target.value = ''
  }

  function handleDrop(e: DragEvent<HTMLDivElement>): void {
    e.preventDefault()
    void loadImages(e.dataTransfer.files)
  }

  function handlePaste(e: ClipboardEvent<HTMLDivElement>): void {
    const items = Array.from(e.clipboardData.items).filter((i) => i.type.startsWith('image/'))
    const files = items.map((i) => i.getAsFile()).filter((f): f is File => f != null)
    if (files.length > 0) void loadImages(files)
  }

  function removeImage(id: string): void {
    setImages((prev) => prev.filter((img) => img.id !== id))
  }

  async function parse(): Promise<void> {
    if (images.length === 0) return
    setStage('parsing')
    setError(null)
    setParseErrors([])

    const results = await Promise.allSettled(images.map((img) => window.api.ai.parseScreenshot(img.dataUrl)))

    const nextRows: ReviewRow[] = []
    const failures: string[] = []
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        result.value.forEach((h, i) => nextRows.push(toReviewRow(h, `${index}-${i}-${h.symbol}`)))
      } else {
        const message = result.reason instanceof Error ? result.reason.message : String(result.reason)
        failures.push(images.length > 1 ? `Screenshot ${index + 1}: ${message}` : message)
      }
    })

    setParseErrors(failures)
    if (nextRows.length === 0 && failures.length > 0) {
      setError(failures.join('\n'))
      setStage('capture')
      return
    }

    setRows(nextRows)
    setStage('review')
  }

  function updateRow(key: string, patch: Partial<ReviewRow>): void {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  function removeRow(key: string): void {
    setRows((prev) => prev.filter((r) => r.key !== key))
  }

  async function addAll(): Promise<void> {
    setAdding(true)
    const toAdd = rows.filter((r) => r.included)
    let anySucceeded = false

    for (const row of toAdd) {
      const quantity = Number(row.quantity)
      const avgBuyPrice = Number(row.avgBuyPrice)
      if (!row.symbol.trim() || !Number.isFinite(quantity) || quantity <= 0) {
        updateRow(row.key, { addError: 'Symbol and a positive quantity are required.' })
        continue
      }
      if (!Number.isFinite(avgBuyPrice) || avgBuyPrice <= 0) {
        updateRow(row.key, { addError: 'Average buy price is required.' })
        continue
      }
      try {
        await addHolding({ symbol: row.symbol.trim(), exchange: row.exchange, quantity, avgBuyPrice })
        anySucceeded = true
        removeRow(row.key)
      } catch (err) {
        updateRow(row.key, { addError: err instanceof Error ? err.message : String(err) })
      }
    }

    setAdding(false)
    if (anySucceeded && rows.every((r) => !r.included || r.addError == null)) {
      onClose()
    }
  }

  return (
    <Modal title="IMPORT SCREENSHOTS" onClose={onClose} size="md">
      {stage !== 'review' && (
        <div className={styles.captureStage}>
          <div
            className={styles.dropzone}
            onClick={() => remainingSlots > 0 && fileInputRef.current?.click()}
            onDrop={handleDrop}
            onDragOver={(e) => e.preventDefault()}
            onPaste={handlePaste}
            tabIndex={0}
          >
            {images.length > 0 ? (
              <div className={styles.thumbGrid}>
                {images.map((img) => (
                  <div key={img.id} className={styles.thumb}>
                    <img className={styles.thumbImg} src={img.dataUrl} alt="Screenshot preview" />
                    <button
                      type="button"
                      className={styles.thumbRemove}
                      onClick={(e) => {
                        e.stopPropagation()
                        removeImage(img.id)
                      }}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                {remainingSlots > 0 && <div className={styles.thumbAdd}>+ ADD</div>}
              </div>
            ) : (
              <span className={styles.dropzoneHint}>
                Click to browse, drag files in, or paste (Ctrl+V) — up to {MAX_IMAGES} screenshots
              </span>
            )}
          </div>
          <input
            ref={fileInputRef}
            className={styles.hiddenInput}
            type="file"
            accept="image/*"
            multiple
            onChange={handleFileInput}
          />

          <div className={styles.counter}>
            {images.length}/{MAX_IMAGES} screenshots
          </div>

          {error && <div className={styles.error}>{error}</div>}

          <div className={styles.actions}>
            <button type="button" className={styles.cancelButton} onClick={onClose}>
              CANCEL
            </button>
            <button
              type="button"
              className={styles.submitButton}
              disabled={images.length === 0 || stage === 'parsing'}
              onClick={() => void parse()}
            >
              {stage === 'parsing' ? 'PARSING…' : `PARSE ${images.length || ''} WITH AI`}
            </button>
          </div>
        </div>
      )}

      {stage === 'review' && (
        <div className={styles.reviewStage}>
          {parseErrors.length > 0 && (
            <div className={styles.error}>
              Some screenshots couldn&apos;t be read:
              <br />
              {parseErrors.join('\n')}
            </div>
          )}

          {rows.length === 0 ? (
            <p className={styles.empty}>No holdings detected — try a clearer screenshot.</p>
          ) : (
            <div className={styles.rows}>
              {rows.map((row, index) => {
                const dupNote = findDuplicateNote(row, index, rows, holdings)
                return (
                  <div key={row.key} className={styles.row}>
                    <input
                      type="checkbox"
                      checked={row.included}
                      onChange={(e) => updateRow(row.key, { included: e.target.checked })}
                    />
                    <SymbolSearchInput
                      className={styles.symbolInput}
                      value={row.symbol}
                      onChange={(v) => updateRow(row.key, { symbol: v })}
                      onSelect={(r) => updateRow(row.key, { symbol: r.symbol, exchange: r.exchange })}
                      placeholder="SYMBOL"
                    />
                    <select
                      className={styles.select}
                      value={row.exchange}
                      onChange={(e) => updateRow(row.key, { exchange: e.target.value as Exchange })}
                    >
                      <option value="US">US</option>
                      <option value="NSE">NSE</option>
                      <option value="BSE">BSE</option>
                    </select>
                    <input
                      className={styles.numberInput}
                      type="number"
                      step="any"
                      value={row.quantity}
                      onChange={(e) => updateRow(row.key, { quantity: e.target.value })}
                      placeholder="QTY"
                    />
                    <input
                      className={styles.numberInput}
                      type="number"
                      step="any"
                      value={row.avgBuyPrice}
                      onChange={(e) => updateRow(row.key, { avgBuyPrice: e.target.value })}
                      placeholder="AVG PRICE"
                    />
                    <button type="button" className={styles.removeButton} onClick={() => removeRow(row.key)}>
                      ✕
                    </button>
                    {dupNote && !row.addError && <div className={styles.rowNotice}>{dupNote}</div>}
                    {row.addError && <div className={styles.rowError}>{row.addError}</div>}
                  </div>
                )
              })}
            </div>
          )}

          <div className={styles.actions}>
            <button type="button" className={styles.cancelButton} onClick={onClose}>
              CLOSE
            </button>
            <button
              type="button"
              className={styles.submitButton}
              disabled={adding || rows.filter((r) => r.included).length === 0}
              onClick={() => void addAll()}
            >
              {adding ? 'ADDING…' : `ADD ${rows.filter((r) => r.included).length} HOLDINGS`}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
