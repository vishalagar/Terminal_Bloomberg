import { useState } from 'react'
import type { FormEvent } from 'react'
import type { EnrichedHolding, Exchange } from '@shared/types'
import { usePortfolioStore } from '@renderer/stores/portfolioStore'
import { Modal } from '@renderer/components/common/Modal'
import { SymbolSearchInput } from '@renderer/components/common/SymbolSearchInput'
import styles from './AddStockModal.module.css'

/**
 * Add/edit holding form. Symbol + exchange are immutable once created (per
 * `EditHoldingPatch`'s type in shared/types.ts), so they're disabled in
 * edit mode rather than silently ignored on submit.
 *
 * Only basic required-field checks happen here (symbol present, quantity a
 * positive number, price/amount present). The real validation — e.g.
 * "Holding requires avgBuyPrice or amountInvested" — lives in main's
 * `portfolioStore.ts` and its thrown `Error` messages are surfaced
 * verbatim below the form, per the brief: don't re-implement that logic
 * client-side.
 */

type PriceMode = 'avg' | 'amount'

interface AddStockModalProps {
  holding: EnrichedHolding | null
  onClose: () => void
}

export function AddStockModal({ holding, onClose }: AddStockModalProps): JSX.Element {
  const addHolding = usePortfolioStore((s) => s.addHolding)
  const editHolding = usePortfolioStore((s) => s.editHolding)
  const isEdit = holding != null

  const [symbol, setSymbol] = useState(holding?.symbol ?? '')
  const [exchange, setExchange] = useState<Exchange>(holding?.exchange ?? 'US')
  const [quantity, setQuantity] = useState(holding ? String(holding.quantity) : '')
  const [priceMode, setPriceMode] = useState<PriceMode>('avg')
  const [priceValue, setPriceValue] = useState(holding?.avgBuyPrice != null ? String(holding.avgBuyPrice) : '')
  const [purchaseDate, setPurchaseDate] = useState(holding?.purchaseDate ?? '')
  const [note, setNote] = useState(holding?.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault()
    setError(null)

    if (!isEdit && !symbol.trim()) {
      setError('Symbol is required.')
      return
    }
    const qty = Number(quantity)
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('Quantity must be a positive number.')
      return
    }
    const price = Number(priceValue)
    if (!priceValue.trim() || !Number.isFinite(price) || price <= 0) {
      setError(priceMode === 'avg' ? 'Average buy price is required.' : 'Amount invested is required.')
      return
    }

    const priceFields = priceMode === 'avg' ? { avgBuyPrice: price } : { amountInvested: price }

    setSubmitting(true)
    try {
      if (isEdit) {
        await editHolding(holding.id, {
          quantity: qty,
          ...priceFields,
          purchaseDate: purchaseDate || undefined,
          note: note || undefined
        })
      } else {
        await addHolding({
          symbol: symbol.trim(),
          exchange,
          quantity: qty,
          ...priceFields,
          purchaseDate: purchaseDate || undefined,
          note: note || undefined
        })
      }
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setSubmitting(false)
    }
  }

  return (
    <Modal title={isEdit ? 'EDIT HOLDING' : 'ADD HOLDING'} onClose={onClose} size="sm">
      <form className={styles.form} onSubmit={(e) => void handleSubmit(e)}>
        <div className={styles.row}>
          <label className={styles.field}>
            <span className={styles.label}>SYMBOL</span>
            <SymbolSearchInput
              className={styles.input}
              value={symbol}
              onChange={setSymbol}
              onSelect={(r) => {
                setSymbol(r.symbol)
                setExchange(r.exchange)
              }}
              placeholder="AAPL or company name"
              disabled={isEdit}
              autoFocus={!isEdit}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>EXCHANGE</span>
            <select
              className={styles.select}
              value={exchange}
              onChange={(e) => setExchange(e.target.value as Exchange)}
              disabled={isEdit}
            >
              <option value="US">US</option>
              <option value="NSE">NSE</option>
              <option value="BSE">BSE</option>
            </select>
          </label>
        </div>

        <label className={styles.field}>
          <span className={styles.label}>QUANTITY</span>
          <input
            className={styles.input}
            type="number"
            step="any"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="10"
          />
        </label>

        <div className={styles.field}>
          <span className={styles.label}>COST BASIS</span>
          <div className={styles.modeToggle}>
            <button
              type="button"
              className={`${styles.modeButton} ${priceMode === 'avg' ? styles.modeButtonActive : ''}`}
              onClick={() => setPriceMode('avg')}
            >
              AVG BUY PRICE
            </button>
            <button
              type="button"
              className={`${styles.modeButton} ${priceMode === 'amount' ? styles.modeButtonActive : ''}`}
              onClick={() => setPriceMode('amount')}
            >
              AMOUNT INVESTED
            </button>
          </div>
          <input
            className={styles.input}
            type="number"
            step="any"
            value={priceValue}
            onChange={(e) => setPriceValue(e.target.value)}
            placeholder={priceMode === 'avg' ? 'per-share price' : 'total amount'}
          />
        </div>

        <div className={styles.row}>
          <label className={styles.field}>
            <span className={styles.label}>PURCHASE DATE (OPTIONAL)</span>
            <input
              className={styles.input}
              type="date"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>NOTE (OPTIONAL)</span>
            <input className={styles.input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="" />
          </label>
        </div>

        {error && <div className={styles.error}>{error}</div>}

        <div className={styles.actions}>
          <button type="button" className={styles.cancelButton} onClick={onClose}>
            CANCEL
          </button>
          <button type="submit" className={styles.submitButton} disabled={submitting}>
            {isEdit ? 'SAVE CHANGES' : 'ADD HOLDING'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
