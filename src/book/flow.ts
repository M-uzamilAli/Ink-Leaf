import { join, part, written, type Styled } from '../diary/styled'

export interface Flowed {
  pages: Styled[]
  /** Where the typing cursor ends up. */
  page: number
  caret: number
  changed: boolean
}

/** Whether this text fits on this page, beside the photos there. */
export type Fits = (page: number, text: Styled) => boolean

/** Splits text where it stops fitting, at the last space or line break before that point. `fits` takes a length. */
export function splitToFit(text: string, fits: (length: number) => boolean) {
  if (fits(text.length)) return null
  // Photos fill the page: all of it moves on.
  if (!fits(1)) return { kept: 0, start: 0 }
  let low = 0
  let high = text.length
  while (low < high - 1) {
    const mid = (low + high) >> 1
    if (fits(mid)) low = mid
    else high = mid
  }
  for (let i = low; i > 0; i--) {
    if (text[i] === '\n') return { kept: i, start: i + 1 }
    if (/\s/.test(text[i])) return { kept: i + 1, start: i + 1 }
  }
  // One unbroken word fills the page. Cut it, but never through the middle of an emoji.
  let cut = Math.max(low, 1)
  if (/[\uDC00-\uDFFF]/.test(text[cut])) cut = cut > 1 ? cut - 1 : cut + 1
  return { kept: cut, start: cut }
}

/** Moves whatever no longer fits on a page to the top of the next one, adding pages when needed. */
export function flowText(input: Styled[], from: number, caret: number, fits: Fits): Flowed {
  const pages = [...input]
  let page = from
  let changed = false
  for (let i = from; i < pages.length; i++) {
    const whole = pages[i]
    const split = splitToFit(whole.text, (n) => !n || fits(i, part(whole, 0, n)))
    if (!split) break
    changed = true
    const moved = part(whole, split.start)
    const next = pages[i + 1] ?? { text: '', runs: [] }
    // A page that ends in a space continues mid-sentence; otherwise the next page is a new line.
    const gap = !next.text || /\s$/.test(moved.text) ? '' : '\n'
    pages[i] = { ...part(whole, 0, split.kept), runsOn: split.start > split.kept ? '\n' : '' }
    pages[i + 1] = { ...join(moved, written(gap, next.runs[0] ?? whole.runs[0]), next), runsOn: next.runsOn }
    if (page === i && (caret > split.kept || !split.kept)) {
      page = i + 1
      caret -= split.start
    }
  }
  return { pages, page, caret, changed }
}
