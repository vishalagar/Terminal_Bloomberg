import { useState } from 'react'
import type { MouseEvent } from 'react'
import type { NewsItem } from '@shared/types'
import { useNewsStore } from '@renderer/stores/newsStore'
import styles from './NewsFeed.module.css'

/**
 * Merged US+IN headlines, region filter, opens externally via
 * `window.api.shell.openExternal` rather than letting Electron navigate the
 * app window itself. No ticker-strip flourish here — `TickerTape` is
 * already the app's one scrolling/animated element; a second marquee would
 * just compete with it.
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

function NewsRow({ item }: { item: NewsItem }): JSX.Element {
  function handleClick(e: MouseEvent): void {
    e.preventDefault()
    void window.api.shell.openExternal(item.link)
  }

  return (
    <a href={item.link} className={styles.item} onClick={handleClick}>
      <span className={styles.meta}>
        <span className={styles.source}>{item.source}</span>
        <span className={styles.region}>{item.region}</span>
        <span className={styles.time}>{relativeTime(item.pubDate)}</span>
      </span>
      <span className={styles.headline}>{item.title}</span>
    </a>
  )
}

export function NewsFeed(): JSX.Element {
  const items = useNewsStore((s) => s.items)
  const [region, setRegion] = useState<Region>('ALL')

  const filtered = region === 'ALL' ? items : items.filter((i) => i.region === region)

  return (
    <section className={styles.panel}>
      <div className={styles.header}>
        <span className={styles.title}>NEWS</span>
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
        <p className={styles.empty}>Waiting for the first news fetch…</p>
      ) : (
        <div className={styles.scroll}>
          <ul className={styles.list}>
            {filtered.map((item) => (
              <li key={item.link}>
                <NewsRow item={item} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
