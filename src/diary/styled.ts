import type { Day, PageData, Pen, Run } from './types'

/** Text in which every stretch remembers the pen it was written with. */
export interface Styled {
  text: string
  runs: Run[]
  runsOn?: PageData['runsOn']
}

/** A pen, and how it was used. */
type Stroke = Omit<Run, 'n'>

const samePen = (a: Stroke, b: Stroke) => a.ink === b.ink && a.hand === b.hand && a.pace === b.pace && a.apart === b.apart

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

export const written = (text: string, pen: Stroke): Styled => ({
  text,
  runs: text ? [{ n: text.length, ink: pen.ink, hand: pen.hand, ...(pen.pace && { pace: pen.pace }), ...(pen.apart && { apart: true }) }] : [],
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

export const replace = (s: Styled, from: number, to: number, text: string, pen: Pen) =>
  join(part(s, 0, from), written(text, pen), part(s, to))

/** Goes over words already written with another ink or handwriting. */
export function rewrite(s: Styled, from: number, to: number, change: Partial<Stroke>): Styled {
  const middle = part(s, from, to)
  return join(part(s, 0, from), { ...middle, runs: middle.runs.map((r) => ({ ...r, ...change })) }, part(s, to))
}

/** Works out what changed when a keyboard edits the page by itself, as phone and Chinese keyboards do. */
export function catchUp(old: Styled, now: string, pen: Pen): Styled {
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
