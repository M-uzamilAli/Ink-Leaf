import type { Day, Mark, Marks, PageData, Pen, Run } from './types'

/** Text in which every stretch remembers the pen it was written with. */
export interface Styled {
  text: string
  runs: Run[]
  runsOn?: PageData['runsOn']
}

/** A pen, and how it was used. */
type Stroke = Omit<Run, 'n'>

export const MARKS: Mark[] = ['bold', 'under', 'glow', 'strike']
const EXTRAS = [...MARKS, 'size', 'pace', 'apart', 'rubbed'] as const

const samePen = (a: Stroke, b: Stroke) => a.ink === b.ink && a.hand === b.hand && EXTRAS.every((k) => (a[k] || undefined) === (b[k] || undefined))

/** Joins neighbours written with the same pen and drops empty stretches. */
function tidy(runs: Run[]): Run[] {
  const out: Run[] = []
  for (const r of runs) {
    const last = out.at(-1)
    if (r.n <= 0) continue
    if (last && samePen(last, r)) last.n += r.n
    else out.push({ ...r })
  }
  return out
}

/** Urdu, Arabic and Hebrew letters. */
export const rightToLeft = (text: string) => /[\u0590-\u08ff]/.test(text)

export const written = (text: string, pen: Stroke): Styled => ({
  text,
  runs: text ? [{ n: text.length, ink: pen.ink, hand: pen.hand, ...Object.fromEntries(EXTRAS.filter((k) => pen[k]).map((k) => [k, pen[k]])) }] : [],
})

/** Pages from before each word kept its own pen use the day's. */
export function styledOf(page: PageData, day: Pen): Styled {
  const { text, runs, runsOn } = page
  if (!runs || runs.reduce((t, r) => t + r.n, 0) !== text.length) return { ...written(text, day), runsOn }
  return { text, runs, runsOn }
}

export function part({ text, runs }: Styled, from: number, to = text.length): Styled {
  let at = 0
  const kept = runs.map((r) => {
    const n = Math.min(at + r.n, to) - Math.max(at, from)
    at += r.n
    return { ...r, n }
  })
  return { text: text.slice(from, to), runs: tidy(kept) }
}

export const join = (...parts: Styled[]): Styled => ({
  text: parts.map((p) => p.text).join(''),
  runs: tidy(parts.flatMap((p) => p.runs)),
})

/** The marks that every chosen word already has, in the same colour. */
export const marksOf = (s: Styled, from: number, to: number): Marks => {
  const { runs } = part(s, from, to)
  return Object.fromEntries(MARKS.map((m) => [m, runs.every((r) => r[m] === runs[0][m]) && runs[0]?.[m]]).filter(([, on]) => on))
}

/** Writing in the middle of bold words is bold too, and as large as they are. */
function marksAround(s: Styled, from: number, to: number): Marks & Pick<Pen, 'size'> {
  if (!from || to >= s.text.length) return {}
  const before = part(s, from - 1, from).runs[0]
  const after = part(s, to, to + 1).runs[0]
  const marks = Object.fromEntries(MARKS.filter((m) => before[m] && after[m]).map((m) => [m, before[m]]))
  return before.size && before.size === after.size ? { ...marks, size: before.size } : marks
}

export const replace = (s: Styled, from: number, to: number, text: string, pen: Pen & Marks) =>
  join(part(s, 0, from), written(text, { ...pen, ...marksAround(s, from, to) }), part(s, to))

/** Goes over words already written with another ink, handwriting or size. */
export function rewrite(s: Styled, from: number, to: number, change: Partial<Stroke>): Styled {
  const middle = part(s, from, to)
  return join(part(s, 0, from), { ...middle, runs: middle.runs.map((r) => ({ ...r, ...change })) }, part(s, to))
}

/** Splits letters off into stretches of their own, marked as rubbed out. They keep their room until the eraser lifts. */
export function veil(s: Styled, letters: Set<number>): Styled {
  let at = 0
  return { ...s, runs: tidy(s.runs.flatMap((r) => Array.from({ length: r.n }, () => ({ ...r, n: 1, rubbed: letters.has(at++) || undefined })))) }
}

/** Works out what changed when a keyboard edits the page by itself, as phone and Chinese keyboards do. */
export function catchUp(old: Styled, now: string, pen: Pen & Marks): Styled {
  let start = 0
  while (start < old.text.length && start < now.length && old.text[start] === now[start]) start++
  let end = 0
  while (end < old.text.length - start && end < now.length - start && old.text.at(-1 - end) === now.at(-1 - end)) end++
  return replace(old, start, old.text.length - end, now.slice(start, now.length - end), pen)
}

export const withStyled = (day: Day, blank: () => PageData, pages: Styled[]): Day => {
  const next: PageData[] = pages.map((s, i) => ({ ...(day.pages[i] ?? blank()), text: s.text, runs: s.runs, runsOn: s.runsOn }))
  if (next.length % 2) next.push(blank())
  return { ...day, pages: next }
}
