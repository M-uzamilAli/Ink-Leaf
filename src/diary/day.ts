import { LINE_W, type Day, type HandKey, type InkKey, type PageData } from './types'

export const newId = () => crypto.randomUUID()

export const blankPage = (): PageData => ({ id: newId(), text: '', strokes: [], photos: [] })

export const blankDay = (date: string, hand: HandKey, ink: InkKey): Day => ({
  date,
  hand,
  ink,
  pages: [blankPage(), blankPage()],
  lines: LINE_W,
  updatedAt: 0,
})

export const isBlankPage = (p: PageData) => !p.text.trim() && !p.strokes.length && !p.photos.length

export const isBlankDay = (d: Day) => d.pages.every(isBlankPage)

/** Drops unused sheets from the end. A day always keeps its first left and right page. */
export function trimDay(day: Day): Day {
  const pages = [...day.pages]
  while (pages.length > 2 && pages.slice(-2).every(isBlankPage)) pages.splice(-2)
  return { ...day, pages }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Uses the local clock: a UTC date would file late-night writing under the wrong day. */
export const toKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export const todayKey = () => toKey(new Date())

export function fromKey(key: string) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export const longDate = (key: string) =>
  fromKey(key).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

export const fullDate = (key: string) =>
  fromKey(key).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
