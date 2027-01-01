import { MARKS, type Styled } from '../diary/styled'
import type { Run } from '../diary/types'
import type { Gap } from './around'
import type { Letter } from './rub'

/** How one word gets past a photo in the middle of its line. */
export interface Hop {
  /** Where the word starts in the text. */
  at: number
  /** Ends of lines left empty because the word did not fit there. */
  fills: number[]
  /** How far the word is moved along, to the other side of the photo. */
  push: number
}

/**
 * Puts the text on the page, one element for each stretch written with the same pen.
 * Empty blocks go in front, and the browser runs the lines around them.
 * It cannot do that for a photo in the middle of a line, so there the words that `hops` names are moved past it.
 */
export function paintText(el: HTMLElement, { text, runs }: Styled, gaps: Gap[], hops: Hop[] = []) {
  let at = 0
  const parts: Node[] = gaps.filter((g) => g.side !== 'middle').map(({ side, rows, width }) => {
    const gap = document.createElement('i')
    gap.className = `gap ${side}`
    gap.contentEditable = 'false'
    gap.style.width = `${width}px`
    gap.style.height = `${rows * 33}px`
    return gap
  })
  const next = [...hops]
  const write = (r: Run, to: number) => {
    const span = document.createElement('span')
    if (next[0]?.at === at) {
      const { fills, push } = next.shift()!
      for (const width of fills) {
        const fill = document.createElement('i')
        fill.className = 'fill'
        fill.style.width = `${width}px`
        parts.push(fill)
      }
      if (push) span.style.marginLeft = `${push}px`
    }
    span.className = `ink-${r.ink} hand-${r.hand}${r.size ? ` size-${r.size}` : ''}${r.pace ? ` pace-${r.pace}` : ''}${MARKS.map((m) => (r[m] ? ` mark-${m}` : '')).join('')}${typeof r.glow === 'string' ? ` glow-${r.glow}` : ''}${r.rubbed ? ' rubbed' : ''}`
    span.textContent = text.slice(at, to)
    at = to
    parts.push(span)
  }
  for (const r of runs) {
    const end = at + r.n
    while (next.length && (next[0].at === at ? next[1] : next[0])?.at < end) write(r, (next[0].at === at ? next[1] : next[0]).at)
    write(r, end)
  }
  // Browsers only show an empty last line, and a cursor on it, when something follows the line break.
  if (!text || text.endsWith('\n')) parts.push(document.createElement('br'))
  el.replaceChildren(...parts)
}

/** How many characters come before a place on the page. */
export function offsetAt(el: HTMLElement, node: Node, offset: number) {
  const before = document.createRange()
  before.setStart(el, 0)
  before.setEnd(node, offset)
  return before.toString().length
}

export function selectionIn(el: HTMLElement): [number, number] | null {
  const s = getSelection()
  if (!s?.rangeCount) return null
  const r = s.getRangeAt(0)
  if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return null
  return [offsetAt(el, r.startContainer, r.startOffset), offsetAt(el, r.endContainer, r.endOffset)]
}

function place(el: HTMLElement, offset: number): [Node, number] {
  let left = offset
  for (const span of el.children) {
    const text = span.firstChild as Text | null
    if (!text) continue
    if (left < text.length || (left === text.length && !(text.data.endsWith('\n') && !span.nextElementSibling?.firstChild))) return [text, left]
    left -= text.length
  }
  const last = el.lastElementChild
  return [el, last?.nodeName === 'BR' ? el.childNodes.length - 1 : el.childNodes.length]
}

export function select(el: HTMLElement, from: number, to = from) {
  const s = getSelection()
  if (!s) return
  s.setBaseAndExtent(...place(el, from), ...place(el, to))
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** Every visible letter and where it sits on the screen. */
export function lettersOn(el: HTMLElement): Letter[] {
  const out: Letter[] = []
  const range = document.createRange()
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let start = 0
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    for (const { segment, index } of graphemes.segment(node.data)) {
      if (!segment.trim()) continue
      range.setStart(node, index)
      range.setEnd(node, index + segment.length)
      const box = range.getBoundingClientRect()
      out.push({ at: start + index, n: segment.length, left: box.left, right: box.right, middle: (box.top + box.bottom) / 2 })
    }
    start += node.length
  }
  return out
}
