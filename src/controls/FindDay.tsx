import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { fromKey, fullDate, toKey, todayKey } from '../diary/day'
import { Sheet } from './Sheet'

interface Props {
  open: string
  dates: string[]
  onPick: (date: string) => void
  onClose: () => void
}

const weekStart = (() => {
  try {
    const locale = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number } }
    return (locale.getWeekInfo?.().firstDay ?? 1) % 7
  } catch {
    return 1
  }
})()

export function FindDay({ open, dates, onPick, onClose }: Props) {
  const [month, setMonth] = useState(() => {
    const d = fromKey(open)
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const today = todayKey()
  const written = new Set(dates)
  const year = month.getFullYear()
  const m = month.getMonth()
  const lead = (month.getDay() - weekStart + 7) % 7
  const count = new Date(year, m + 1, 0).getDate()
  const move = (by: number) => setMonth(new Date(year, m + by, 1))
  const isThisMonth = toKey(month).slice(0, 7) >= today.slice(0, 7)

  return (
    <Sheet title="Find a day" onClose={onClose}>
      <div className="month-nav">
        <button className="plain icon" aria-label="Month before" onClick={() => move(-1)}>
          <ChevronLeft aria-hidden="true" />
        </button>
        <strong aria-live="polite">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</strong>
        <button className="plain icon" aria-label="Month after" onClick={() => move(1)} disabled={isThisMonth}>
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
      <div className="month">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className="weekday" aria-hidden="true">
            {new Date(2024, 8, 1 + weekStart + i).toLocaleDateString(undefined, { weekday: 'short' })}
          </span>
        ))}
        {Array.from({ length: count }, (_, i) => {
          const key = toKey(new Date(year, m, i + 1))
          return (
            <button
              key={key}
              className={`date${written.has(key) ? ' is-written' : ''}`}
              style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
              aria-label={`${fullDate(key)}${written.has(key) ? ', has an entry' : ''}`}
              aria-current={key === open ? 'date' : undefined}
              disabled={key > today}
              onClick={() => onPick(key)}
            >
              {i + 1}
            </button>
          )
        })}
      </div>
      {open === today ? null : (
        <button className="plain" onClick={() => onPick(today)}>
          Go to today
        </button>
      )}
      <p className="note">
        {dates.length ? (
          <>
            <span className="written-mark" aria-hidden="true" /> Days you have written on
          </>
        ) : (
          'No entries yet. Your written days will be marked here.'
        )}
      </p>
    </Sheet>
  )
}
