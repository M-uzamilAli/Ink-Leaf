import { fromKey, toKey } from './day'
import { styledOf } from './styled'
import type { Day, HandKey, InkKey } from './types'

/** One written day, as the front of the book lists it. */
export interface Entry {
  date: string
  title: string
  /** The pen its title was written with. */
  ink: InkKey
  hand: HandKey
}

/** The two pages at the front of the book, open at one month. */
export interface Contents {
  /** YYYY-MM */
  month: string
  entries: Entry[]
}

/** Longer than this, and only the first words are listed. */
const LONG = 42
/** Opens many a page, but says nothing about the day. */
const GREETING = /^dear diary\W*$/i

function short(line: string) {
  if (line.length <= LONG) return line
  const cut = line.slice(0, LONG)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), LONG / 2)).replace(/[\s,.;:-]+$/, '')}…`
}

const says = (line: string) => !!line.trim() && !GREETING.test(line.trim())

/** A day goes by its first heading. Without one, by the first words on it. */
export function entryOf(day: Day): Entry {
  const { date, ink, hand } = day
  let words: Entry | undefined
  for (const page of day.pages) {
    const { text, runs } = styledOf(page, day)
    /** Heading letters kept, all others blanked, so a heading reads as one line even where its ink changes. */
    let headings = ''
    for (const r of runs) {
      const part = text.slice(headings.length, headings.length + r.n)
      headings += r.size === 'huge' ? part : '\n'.repeat(r.n)
    }
    const named = (source: string): Entry | undefined => {
      const line = source.split('\n').find(says)
      if (!line) return
      const at = source.indexOf(line) + line.search(/\S/)
      let end = 0
      const pen = runs.find((r) => (end += r.n) > at)!
      return { date, title: short(line.trim()), ink: pen.ink, hand: pen.hand }
    }
    const heading = named(headings)
    if (heading) return heading
    words ??= named(text)
  }
  if (words) return words
  const photos = day.pages.flatMap((p) => p.photos)
  const caption = photos.find((p) => p.caption.trim())?.caption.trim()
  return { date, title: caption ? short(caption) : photos.length ? (photos.every((p) => p.voice) ? 'A recording' : 'A photo') : 'A drawing', ink, hand }
}

/** Where the book can lie open other than at a day: the page with the name for its cover, its front, or its very last page. */
export type Apart = 'name' | Contents | 'end'

export const monthOf = (date: string) => date.slice(0, 7)

const firstOf = (month: string) => fromKey(`${month}-01`)

export function monthAfter(month: string, by: number) {
  const d = firstOf(month)
  return monthOf(toKey(new Date(d.getFullYear(), d.getMonth() + by, 1)))
}

/** The day that follows the front of the book when it lies open at `month`: the first one written from there on, or else today. */
export const dayBehind = ({ month, entries }: Contents, today: string) =>
  entries
    .map((e) => e.date)
    .filter((date) => monthOf(date) >= month && date < today)
    .sort()[0] ?? today

export const monthName = (month: string) => firstOf(month).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

/** Every day of a month, and how many places stay empty before the first. Weeks begin on `weekStart`, 0 for Sunday. */
export function daysOf(month: string, weekStart: number) {
  const d = firstOf(month)
  const count = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  return {
    lead: (d.getDay() - weekStart + 7) % 7,
    days: Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`),
  }
}
