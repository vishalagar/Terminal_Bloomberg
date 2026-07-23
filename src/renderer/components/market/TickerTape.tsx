import { useMemo } from 'react'
import type { Quote } from '@shared/types'
import { useQuotesStore } from '@renderer/stores/quotesStore'
import { usePortfolioStore } from '@renderer/stores/portfolioStore'
import styles from './TickerTape.module.css'

/**
 * Signature element. The one deliberately animated flourish in the app —
 * a scrolling marquee of every symbol currently tracked (holdings +
 * watchlist), the way a real trading floor's ticker tape works. Everything
 * else in the UI stays static; this is where the "trading desk instrument"
 * identity gets spent. Pauses on hover (so a symbol can actually be read)
 * and respects prefers-reduced-motion via the CSS module.
 */

function directionClass(changePercent: number): string {
  if (changePercent === 0) return styles.flat
  return changePercent > 0 ? styles.up : styles.down
}

function TapeItem({
  quote,
  onOpenDetail
}: {
  quote: Quote
  onOpenDetail?: (yahooSymbol: string) => void
}): JSX.Element {
  const sign = quote.changePercent > 0 ? '+' : ''
  return (
    <button
      type="button"
      className={styles.item}
      onClick={() => onOpenDetail?.(quote.yahooSymbol)}
      title={`Open ${quote.symbol} detail`}
    >
      <span className={styles.symbol}>{quote.symbol}</span>
      <span className={directionClass(quote.changePercent)}>
        {quote.price.toFixed(2)} {sign}
        {quote.changePercent.toFixed(2)}%
      </span>
    </button>
  )
}

export function TickerTape({ onOpenDetail }: { onOpenDetail?: (yahooSymbol: string) => void }): JSX.Element {
  const quotes = useQuotesStore((s) => s.quotes)
  const holdings = usePortfolioStore((s) => s.holdings)
  const watchlist = usePortfolioStore((s) => s.watchlist)

  const tapeQuotes = useMemo(() => {
    const symbols = new Set<string>([...holdings.map((h) => h.yahooSymbol), ...watchlist.map((w) => w.yahooSymbol)])
    return quotes.filter((q) => symbols.has(q.yahooSymbol))
  }, [quotes, holdings, watchlist])

  if (tapeQuotes.length === 0) {
    return (
      <div className={styles.strip}>
        <span className={styles.empty}>ADD A HOLDING OR WATCHLIST SYMBOL TO POPULATE THE TAPE</span>
      </div>
    )
  }

  const duration = Math.min(60, Math.max(18, tapeQuotes.length * 4))

  return (
    <div className={styles.strip}>
      <div className={styles.track} style={{ '--duration': `${duration}s` } as React.CSSProperties}>
        {tapeQuotes.map((q) => (
          <TapeItem key={`a-${q.yahooSymbol}`} quote={q} onOpenDetail={onOpenDetail} />
        ))}
        {tapeQuotes.map((q) => (
          <TapeItem key={`b-${q.yahooSymbol}`} quote={q} onOpenDetail={onOpenDetail} />
        ))}
      </div>
    </div>
  )
}
