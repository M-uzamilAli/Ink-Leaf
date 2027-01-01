import { acrossX } from '../diary/place'
import { join, written, type Styled } from '../diary/styled'
import type { PageData, Photo } from '../diary/types'
import { flowText, type Fits } from './flow'

/** Where typed lines sit on the page. */
const LEFT = 44
const TOP = 70
const WIDTH = 452
const ROW = 33
const ROWS = 16
/** Clear paper kept around a photo. */
const AIR = 12
/** A gap narrower than this holds no readable words, so the line is left empty. */
const LEAST = 120

/** Part of some lines that words must keep out of, measured from one side. */
export interface Gap {
  side: 'left' | 'right'
  row: number
  rows: number
  width: number
}

/** Corners of a photo with its white border, caption and some air, turned by its tilt. */
function corners({ x, y, width, ratio, tilt }: Photo) {
  const w = width / 2 + AIR
  const h = ((width - 20) * ratio + 46) / 2 + AIR / 2
  const sin = Math.sin((tilt * Math.PI) / 180)
  const cos = Math.cos((tilt * Math.PI) / 180)
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([a, b]) => [x + a * cos - b * sin, y + a * sin + b * cos])
}

/** How far a shape reaches left and right between two heights. */
function reach(shape: number[][], top: number, bottom: number): [number, number] | null {
  const xs: number[] = []
  shape.forEach(([x1, y1], i) => {
    const [x2, y2] = shape[(i + 1) % shape.length]
    if (y1 > top && y1 < bottom) xs.push(x1)
    for (const y of [top, bottom]) if (y1 < y !== y2 < y) xs.push(x1 + ((x2 - x1) * (y - y1)) / (y2 - y1))
  })
  return xs.length ? [Math.min(...xs), Math.max(...xs)] : null
}

/**
 * The gaps that photos leave in a page's lines, including photos reaching over from the facing page.
 * Words go on the roomier side of each photo only, so a sentence never has to jump across a picture.
 */
export function gapsOn(pages: PageData[], page: number): Gap[] {
  const left = Array<number>(ROWS).fill(0)
  const right = Array<number>(ROWS).fill(0)
  for (const i of [page & ~1, page | 1]) {
    for (const photo of pages[i]?.photos ?? []) {
      const shape = corners({ ...photo, x: acrossX(i, photo.x) - acrossX(page, 0) - LEFT, y: photo.y - TOP })
      const xs = shape.map(([x]) => x)
      const onRight = Math.min(...xs) >= WIDTH - Math.max(...xs)
      for (let r = 0; r < ROWS; r++) {
        const hit = reach(shape, r * ROW, (r + 1) * ROW)
        if (!hit || hit[1] <= 0 || hit[0] >= WIDTH) continue
        // Whole steps, so words hold still while a photo moves by a hair.
        const width = Math.min(WIDTH, Math.ceil((onRight ? WIDTH - hit[0] : hit[1]) / 8) * 8)
        const side = onRight ? right : left
        side[r] = Math.max(side[r], width)
      }
    }
  }
  for (let r = 0; r < ROWS; r++) if (WIDTH - left[r] - right[r] < LEAST) [left[r], right[r]] = [WIDTH, 0]

  const gaps: Gap[] = []
  for (const [side, widths] of [['left', left], ['right', right]] as const) {
    for (let row = 0; row <= widths.findLastIndex((w) => w > 0); ) {
      let rows = 1
      while (row + rows < ROWS && widths[row + rows] === widths[row]) rows++
      gaps.push({ side, row, rows, width: widths[row] })
      row += rows
    }
  }
  return gaps.sort((a, b) => a.row - b.row)
}

export const sameGaps = (a: PageData[], b: PageData[], page: number) =>
  JSON.stringify(gapsOn(a, page)) === JSON.stringify(gapsOn(b, page))

/** Gathers words that had run on from this page, so they can come back if there is room again. */
function gather(texts: Styled[], page: number) {
  const next = [...texts]
  let last = page
  let whole = next[page]
  let { runsOn } = whole
  while (runsOn !== undefined && next[last + 1]) {
    const more = next[++last]
    const pen = more.runs[0] ?? whole.runs[0]
    whole = pen ? join(whole, written(runsOn, pen), more) : more
    runsOn = more.runsOn
    next[last] = { text: '', runs: [] }
  }
  next[page] = { ...whole, runsOn: undefined }
  return next
}

/** Lays the words of the given pages out again after the photos on them changed. */
export function flowAround(texts: Styled[], changed: number[], fits: Fits) {
  return changed.reduce((all, page) => flowText(gather(all, page), page, 0, fits).pages, texts)
}
