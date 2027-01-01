export interface Flowed {
  texts: string[]
  /** Where the typing cursor ends up. */
  page: number
  caret: number
  changed: boolean
}

/** Splits text where it stops fitting, at the last space or line break before that point. */
export function splitToFit(text: string, fits: (t: string) => boolean) {
  if (fits(text)) return null
  let low = 0
  let high = text.length
  while (low < high - 1) {
    const mid = (low + high) >> 1
    if (fits(text.slice(0, mid))) low = mid
    else high = mid
  }
  for (let i = low; i > 0; i--) {
    if (text[i] === '\n') return { kept: text.slice(0, i), start: i + 1 }
    if (/\s/.test(text[i])) return { kept: text.slice(0, i + 1), start: i + 1 }
  }
  // One unbroken word fills the page. Cut it, but never through the middle of an emoji.
  let cut = Math.max(low, 1)
  if (/[\uDC00-\uDFFF]/.test(text[cut])) cut = cut > 1 ? cut - 1 : cut + 1
  return { kept: text.slice(0, cut), start: cut }
}

/** Moves whatever no longer fits on a page to the top of the next one, adding pages when needed. */
export function flowText(input: string[], from: number, caret: number, fits: (t: string) => boolean): Flowed {
  const texts = [...input]
  let page = from
  let changed = false
  for (let i = from; i < texts.length; i++) {
    const split = splitToFit(texts[i], fits)
    if (!split) break
    changed = true
    const moved = texts[i].slice(split.start)
    const next = texts[i + 1] ?? ''
    // A page that ends in a space continues mid-sentence; otherwise the next page is a new line.
    const gap = !next || /\s$/.test(moved) ? '' : '\n'
    texts[i] = split.kept
    texts[i + 1] = moved + gap + next
    if (page === i && caret > split.kept.length) {
      page = i + 1
      caret -= split.start
    }
  }
  return { texts, page, caret, changed }
}
