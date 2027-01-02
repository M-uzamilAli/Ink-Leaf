import { acrossX } from '../diary/place'
import { join, rightToLeft, written, type Styled } from '../diary/styled'
import { LINE_W, LINE_X, type PageData, type Photo } from '../diary/types'
import { flowText, type Fits } from './flow'

/** Where typed lines sit on the page. */
const TOP = 70
const ROW = 33
const ROWS = 16
/** Where the letters of a line stand within its row. */
const INK_TOP = 6
const INK_BOTTOM = 31
/** Clear paper kept on both sides of a photo. */
const AIR = 12
/** Room narrower than this holds hardly a word, so it is left empty. Just wide enough beside a new photo in the middle. */
const LEAST = 76

/** Part of some lines that words must keep out of. */
export interface Gap {
  side: 'left' | 'right' | 'middle'
  row: number
  rows: number
  width: number
  /** Where a gap in the middle starts. */
  from?: number
}

/** Corners of a photo with its border and caption, turned by its tilt. */
function corners({ x, y, width, ratio, tilt, edge, voice }: Photo) {
  // Without a border, the picture itself is the edge.
  const border = edge === 'bare' ? 10 : 0
  const w = width / 2 - border
  const h = (voice ? width * ratio : (width - 20) * ratio + 46) / 2
  const sin = Math.sin((tilt * Math.PI) / 180)
  const cos = Math.cos((tilt * Math.PI) / 180)
  return [[-w, border - h], [w, border - h], [w, h], [-w, h]].map(([a, b]) => [x + a * cos - b * sin, y + a * sin + b * cos])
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

/** The size of a recording's slip: two lines high. */
export const SLIP_W = 232
export const SLIP_H = 60

/** Where a new slip can lie on a page, from this line down: by the right margin, and not on top of something else. */
export function placeForSlip({ photos }: PageData, row: number) {
  const last = ROWS - 2
  const x = LINE_X + LINE_W - SLIP_W / 2
  const at = (r: number) => TOP + (r + 1) * ROW
  const free = (r: number) =>
    !photos.some((p) => {
      const shape = corners(p)
      const [xs, ys] = [shape.map(([a]) => a), shape.map(([, b]) => b)]
      return Math.max(...xs) > x - SLIP_W / 2 && Math.min(...xs) < x + SLIP_W / 2 && Math.max(...ys) > at(r) - SLIP_H / 2 && Math.min(...ys) < at(r) + SLIP_H / 2
    })
  const from = Math.min(row, last)
  // Below the words if there is room, or else as near to them as it can be.
  for (let r = from; r <= last; r++) if (free(r)) return { x, y: at(r) }
  for (let r = from; r >= 0; r--) if (free(r)) return { x, y: at(r) }
  return { x, y: at(last) }
}

/** What a photo takes from the lines beside it, all cut off at the same place so the words keep a straight edge. */
interface Band {
  first: number
  last: number
  from: number
  to: number
}

/** Gives up the room beside a band when it is too narrow for words. */
const trimmed = (band: Band, wide: number): Band => ({ ...band, from: band.from < LEAST ? 0 : band.from, to: wide - band.to < LEAST ? wide : band.to })

function bandOf(photo: Photo, wide: number): Band | null {
  const shape = corners(photo)
  const rows = Array.from({ length: ROWS }, (_, r) => r).filter((r) => {
    const hit = reach(shape, r * ROW + INK_TOP, r * ROW + INK_BOTTOM)
    return hit && hit[1] + AIR > 0 && hit[0] - AIR < wide
  })
  if (!rows.length) return null
  const xs = shape.map(([x]) => x)
  // Whole steps, so words hold still while a photo moves by a hair.
  const from = Math.floor((Math.min(...xs) - AIR) / 8) * 8
  const to = Math.ceil((Math.max(...xs) + AIR) / 8) * 8
  return trimmed({ first: rows[0], last: rows.at(-1)!, from, to }, wide)
}

const fills = (b: Band, wide: number) => b.from === 0 && b.to === wide

/** Photos lying over each other share one edge. */
function merged(bands: Band[], wide: number): Band[] {
  const out: Band[] = []
  for (let band of bands) {
    for (let i = 0; i < out.length; ) {
      const other = out[i]
      const touch = other.first <= band.last && band.first <= other.last && other.from < band.to && band.from < other.to
      const both = trimmed({
        first: Math.min(band.first, other.first),
        last: Math.max(band.last, other.last),
        from: Math.min(band.from, other.from),
        to: Math.max(band.to, other.to),
      }, wide)
      // Not when that would take away all the room either of them leaves.
      if (!touch || (fills(both, wide) && !(fills(band, wide) && fills(other, wide)))) {
        i++
        continue
      }
      band = both
      out.splice(i, 1)
      i = 0
    }
    out.push(band)
  }
  return out
}

/**
 * The gaps that photos leave in a page's lines, including photos reaching over from the facing page.
 * Words run on both sides of a photo wherever there is room for them.
 */
export function gapsOn(pages: PageData[], page: number, wide = LINE_W): Gap[] {
  const left = Array<number>(ROWS).fill(0)
  const right = Array<number>(ROWS).fill(0)
  const gaps: Gap[] = []
  // These scripts only go around one side, the roomier one.
  const oneSide = rightToLeft(pages[page]?.text ?? '')
  const bands = [page & ~1, page | 1].flatMap((i) =>
    (pages[i]?.photos ?? []).flatMap((photo) => {
      const band = bandOf({ ...photo, x: acrossX(i, photo.x) - acrossX(page, 0) - LINE_X, y: photo.y - TOP }, wide)
      if (!band) return []
      if (!oneSide) return band
      return band.from >= wide - band.to ? { ...band, to: wide } : { ...band, from: 0 }
    }),
  )
  const shared = merged(bands, wide).sort((a, b) => a.from - b.from)
  for (let row = 0; row < ROWS; row++) {
    const taken: [number, number][] = []
    for (const { first, last, from, to } of shared) {
      if (row < first || row > last) continue
      const before = taken.at(-1)
      if (before && from - before[1] < LEAST) before[1] = Math.max(before[1], to)
      else taken.push([from, to])
    }
    for (const [from, to] of taken) {
      if (!from) left[row] = to
      else if (to === wide) right[row] = wide - from
      else gaps.push({ side: 'middle', row, rows: 1, from, width: to - from })
    }
  }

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

/**
 * Lays the words of the given pages out again after the photos on them changed.
 * `keep` holds words that were put somewhere on purpose in their place.
 */
export function flowAround(texts: Styled[], changed: number[], fits: Fits, keep = (_: number, text: Styled) => text) {
  const kept = texts.map((t, i) => (changed.includes(i) ? { ...keep(i, t), runsOn: t.runsOn } : t))
  return changed.reduce((all, page) => flowText(gather(all, page), page, 0, fits).pages, kept)
}
