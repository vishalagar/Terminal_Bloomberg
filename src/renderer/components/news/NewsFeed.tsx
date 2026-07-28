import { useMemo, useState } from 'react'
import type { MouseEvent } from 'react'
import type { NewsItem } from '@shared/types'
import { useNewsStore } from '@renderer/stores/newsStore'
import { usePortfolioStore } from '@renderer/stores/portfolioStore'
import { useQuotesStore } from '@renderer/stores/quotesStore'
import styles from './NewsFeed.module.css'

/**
 * Merged US+IN headlines, region filter, opens externally via
 * `window.api.shell.openExternal` rather than letting Electron navigate the
 * app window itself.
 */

type Region = 'ALL' | 'US' | 'IN'

function relativeTime(pubDate: number): string {
  const diffMs = Date.now() - pubDate
  const minutes = Math.round(diffMs / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  return `${days}d ago`
}

/** A tracked symbol and the case-insensitive whole-word patterns that mark a headline as about it. */
interface TrackedTerm {
  label: string
  patterns: RegExp[]
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * `item.symbol` (set only for items from a per-symbol Yahoo feed, see
 * `newsService.ts`'s `fetchSymbolFeed`) is an exact tag — trust it over the
 * keyword-regex fallback, which general-feed items still rely on since they
 * carry no ticker from source at all.
 */
function matchTracked(item: NewsItem, terms: TrackedTerm[]): string | null {
  if (item.symbol) {
    const exact = terms.find((t) => t.label === item.symbol)
    if (exact) return exact.label
  }
  for (const term of terms) {
    if (term.patterns.some((re) => re.test(item.title))) return term.label
  }
  return null
}

function NewsRow({ item, tracked }: { item: NewsItem; tracked: string | null }): JSX.Element {
  function handleClick(e: MouseEvent): void {
    e.preventDefault()
    void window.api.shell.openExternal(item.link)
  }

  return (
    <a href={item.link} className={`${styles.item} ${tracked ? styles.tracked : ''}`} onClick={handleClick}>
      <span className={styles.meta}>
        <span className={styles.source}>{item.source}</span>
        <span className={styles.region}>{item.region}</span>
        {tracked && <span className={styles.trackedChip}>{tracked}</span>}
        <span className={styles.time}>{relativeTime(item.pubDate)}</span>
      </span>
      <span className={styles.headline}>{item.title}</span>
    </a>
  )
}

export function NewsFeed(): JSX.Element {
  const items = useNewsStore((s) => s.items)
  const holdings = usePortfolioStore((s) => s.holdings)
  const watchlist = usePortfolioStore((s) => s.watchlist)
  const quotes = useQuotesStore((s) => s.quotes)
  const [region, setRegion] = useState<Region>('ALL')
  const [trackedOnly, setTrackedOnly] = useState(false)

  // Build match terms once per tracked-symbol/quote change: each tracked
  // symbol contributes its bare ticker and, when a quote is cached, the
  // significant words of its company shortName. Whole-word, case-insensitive.
  // Tickers/words shorter than 3–4 chars are skipped to avoid false hits.
  const terms = useMemo<TrackedTerm[]>(() => {
    const quoteBySymbol = new Map(quotes.map((q) => [q.yahooSymbol, q]))
    const seen = new Set<string>()
    const out: TrackedTerm[] = []
    for (const yahooSymbol of [...holdings.map((h) => h.yahooSymbol), ...watchlist.map((w) => w.yahooSymbol)]) {
      if (seen.has(yahooSymbol)) continue
      seen.add(yahooSymbol)
      const bare = yahooSymbol.replace(/\.(NS|BO)$/, '')
      const patterns: RegExp[] = []
      if (bare.length >= 3) patterns.push(new RegExp(`\\b${escapeRegExp(bare)}\\b`, 'i'))
      const name = quoteBySymbol.get(yahooSymbol)?.shortName
      if (name) {
        for (const word of name.split(/\s+/)) {
          const clean = word.replace(/[^A-Za-z]/g, '')
          // Skip generic corporate-suffix noise that would over-match.
          if (clean.length >= 4 && !/^(LTD|LIMITED|INC|CORP|CO|INDUSTRIES|GROUP|COMPANY)$/i.test(clean)) {
            patterns.push(new RegExp(`\\b${escapeRegExp(clean)}\\b`, 'i'))
          }
        }
      }
      if (patterns.length > 0) out.push({ label: bare, patterns })
    }
    return out
  }, [holdings, watchlist, quotes])

  const regionFiltered = region === 'ALL' ? items : items.filter((i) => i.region === region)
  const decorated = regionFiltered.map((item) => ({ item, tracked: matchTracked(item, terms) }))
  const trackedCount = decorated.filter((d) => d.tracked).length
  const filtered = trackedOnly ? decorated.filter((d) => d.tracked) : decorated

  return (
    <section className={styles.panel}>
      <div className={styles.header}>
        <span className={styles.title}>NEWS</span>
        <button
          className={`${styles.tab} ${trackedOnly ? styles.tabActive : ''}`}
          onClick={() => setTrackedOnly((v) => !v)}
          disabled={trackedCount === 0 && !trackedOnly}
          title="Show only headlines about your holdings/watchlist"
        >
          ★ MINE {trackedCount > 0 ? trackedCount : ''}
        </button>
        <div className={styles.tabs}>
          {(['ALL', 'US', 'IN'] as Region[]).map((r) => (
            <button
              key={r}
              className={`${styles.tab} ${region === r ? styles.tabActive : ''}`}
              onClick={() => setRegion(r)}
            >
              {r === 'IN' ? 'INDIA' : r}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className={styles.empty}>
          {items.length === 0
            ? 'Waiting for the first news fetch…'
            : trackedOnly
              ? 'No headlines about your holdings or watchlist right now.'
              : 'No headlines for this filter.'}
        </p>
      ) : (
        <div className={styles.scroll}>
          <ul className={styles.list}>
            {filtered.map(({ item, tracked }) => (
              <li key={item.link}>
                <NewsRow item={item} tracked={tracked} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
