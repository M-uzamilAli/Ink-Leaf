import { ChevronLeft, ChevronRight } from 'lucide-react'
import { memo, type CSSProperties } from 'react'
import { daysOf, monthAfter, monthName, monthOf, type Contents, type Entry } from '../diary/contents'
import { fromKey, fullDate, todayKey } from '../diary/day'
import { PAGE_W } from '../diary/types'
import { Rules } from './Page'

const weekStart = (() => {
  try {
    const locale = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number } }
    return (locale.getWeekInfo?.().firstDay ?? 1) % 7
  } catch {
    return 1
  }
})()

/** The ruled lines on a page. More days than this go in two columns. */
const LINES = 16
/** Up to this many, every second line stays empty. */
const AIRY = LINES / 2

interface Props {
  contents: Contents
  /** 0 shows the month, 1 the index. */
  index: number
  left?: number
  /** Opens a day. Without it this is a still picture, used while a sheet is turning. */
  onPick?: (date: string) => void
  onMonth?: (month: string) => void
}

/** The front of the book. It fills itself from what you write: a blot on each written day, and a line for each in the index. */
export const ContentsPage = memo(function ContentsPage({ contents: { month, entries }, index, left = 0, onPick, onMonth }: Props) {
  const side = index % 2 ? 'right' : 'left'
  const listed = entries.filter((e) => monthOf(e.date) === month)
  return (
    <section className={`page ${side}`} style={{ left }} aria-label={side === 'left' ? monthName(month) : `Index of ${monthName(month)}`}>
      <Rules side={side} />
      <header className="page-head hand-neat">{side === 'left' ? <h1>{monthName(month)}</h1> : <h2>Index</h2>}</header>
      <div className="gutter" style={{ left: side === 'left' ? 0 : -PAGE_W, width: 2 * PAGE_W }} aria-hidden="true" />
      {side === 'left' ? (
        <div className="contents">
          <Month month={month} entries={listed} onPick={onPick} />
          <Year month={month} entries={entries} onMonth={onMonth} />
        </div>
      ) : (
        <Index listed={listed} before={entries.filter((e) => monthOf(e.date) < month)} onPick={onPick} />
      )}
    </section>
  )
})

function Month({ month, entries, onPick }: Contents & Pick<Props, 'onPick'>) {
  const today = todayKey()
  const { lead, days } = daysOf(month, weekStart)
  const written = new Map(entries.map((e) => [e.date, e]))
  return (
    <div className="month">
      {Array.from({ length: 7 }, (_, i) => (
        <span key={i} className="weekday" aria-hidden="true">
          {new Date(2024, 8, 1 + weekStart + i).toLocaleDateString(undefined, { weekday: 'short' })}
        </span>
      ))}
      {days.map((date, i) => {
        const entry = written.get(date)
        return (
          <button
            key={date}
            className={entry ? `is-written ink-${entry.ink}` : undefined}
            style={{ gridColumnStart: i ? undefined : lead + 1, '--spin': `${(i * 67) % 360}deg` } as CSSProperties}
            aria-label={`${fullDate(date)}${entry ? `: ${entry.title}` : ''}`}
            title={entry?.title}
            aria-current={date === today ? 'date' : undefined}
            disabled={date > today}
            onClick={() => onPick?.(date)}
          >
            <span>{i + 1}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Every month of the year. The stroke under each grows with the days written in it. */
function Year({ month, entries, onMonth }: Contents & Pick<Props, 'onMonth'>) {
  const now = monthOf(todayKey())
  const year = month.slice(0, 4)
  const count = (m: string) => entries.filter((e) => monthOf(e.date) === m).length
  const here = count(month)
  const before = monthAfter(month, -12)
  const after = monthAfter(month, 12)
  return (
    <div className="year">
      <p>{here ? `${here} ${here === 1 ? 'day' : 'days'} written` : null}</p>
      <div className="year-turn">
        <button aria-label="Year before" title="Year before" onClick={() => onMonth?.(before)}>
          <ChevronLeft aria-hidden="true" />
        </button>
        <span>{year}</span>
        <button aria-label="Year after" title="Year after" disabled={year >= now.slice(0, 4)} onClick={() => onMonth?.(after > now ? now : after)}>
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
      {Array.from({ length: 12 }, (_, i) => {
        const m = `${year}-${String(i + 1).padStart(2, '0')}`
        const n = count(m)
        return (
          <button
            key={m}
            className="month-name"
            style={{ '--share': n && 0.2 + (0.8 * n) / daysOf(m, 0).days.length } as CSSProperties}
            aria-label={`${monthName(m)}, ${n} ${n === 1 ? 'day' : 'days'} written`}
            aria-current={m === month ? 'true' : undefined}
            disabled={m > now}
            onClick={() => m !== month && onMonth?.(m)}
          >
            {fromKey(`${m}-01`).toLocaleDateString(undefined, { month: 'short' })}
          </button>
        )
      })}
    </div>
  )
}

function Index({ listed, before, onPick }: { listed: Entry[]; before: Entry[] } & Pick<Props, 'onPick'>) {
  const full = listed.length > LINES
  const airy = listed.length <= AIRY
  // What is left of the page goes to the last days written before this month. One place is for their heading.
  const spare = AIRY - Math.max(1, listed.length) - 1
  const earlier = spare > 0 ? before.slice(-spare).reverse() : []
  const lines = (entries: Entry[], when: Intl.DateTimeFormatOptions) => (
    <ol>
      {entries.map(({ date, title, ink, hand }) => (
        <li key={date}>
          <button onClick={() => onPick?.(date)}>
            <span className="title" dir="auto">
              <span className={`hand-${hand} ink-${ink}`}>{title}</span>
            </span>
            <i aria-hidden="true" />
            <time dateTime={date}>{fromKey(date).toLocaleDateString(undefined, when)}</time>
          </button>
        </li>
      ))}
    </ol>
  )
  return (
    <div className={`contents index${full ? ' is-full' : airy ? ' is-airy' : ''}`}>
      {listed.length ? lines(listed, { day: 'numeric', weekday: full ? undefined : 'short' }) : <p>Days you write on are listed here.</p>}
      {earlier.length ? (
        <>
          <h3>Before that</h3>
          {lines(earlier, { day: 'numeric', month: 'short' })}
        </>
      ) : null}
    </div>
  )
}
