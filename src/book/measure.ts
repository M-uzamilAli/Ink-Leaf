import { written, type Styled } from '../diary/styled'
import { LINE_W, type Pen } from '../diary/types'
import type { Gap } from './around'
import { paintText, type Hop } from './editing'

let probe: HTMLDivElement | undefined

/** Empties the hidden page words are measured on. */
export const forgetWords = () => probe?.replaceChildren()

/** A hidden copy of the real writing area. */
function copy(wide: number) {
  if (!probe) {
    probe = document.createElement('div')
    probe.className = 'writing writing-probe'
    probe.setAttribute('aria-hidden', 'true')
    document.body.append(probe)
  }
  probe.style.width = `${wide}px`
  return probe
}

const ROW = 33
const known = new WeakMap<Styled, { key: string; hops: Hop[] }>()

/** Works out on the hidden copy which words have to get past a photo in the middle of a line. */
function lay(text: Styled, gaps: Gap[], wide = LINE_W): Hop[] {
  const probe = copy(wide)
  const middles = gaps.filter((g) => g.side === 'middle').sort((a, b) => a.row - b.row || a.from! - b.from!)
  const key = wide + JSON.stringify(gaps)
  const before = known.get(text)
  const hops = before?.key === key ? before.hops : []
  paintText(probe, text, gaps, hops)
  if (hops === before?.hops || !middles.length || !text.text.trim()) return hops

  // Pieces a line can break between.
  const words = [...text.text.matchAll(/[^\s-]*-+|[^\s-]+/g)].map((m) => ({ at: m.index, end: m.index + m[0].length }))
  const box = probe.getBoundingClientRect()
  let nodes: { node: Text; start: number }[] = []
  const index = () => {
    nodes = []
    let start = 0
    const walk = document.createTreeWalker(probe, NodeFilter.SHOW_TEXT)
    for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
      nodes.push({ node, start })
      start += node.length
    }
  }
  const range = document.createRange()
  const point = (at: number, end: boolean): [Text, number] => {
    const { node, start } = nodes.findLast((n) => (end ? n.start < at : n.start <= at))!
    return [node, at - start]
  }
  const look = ({ at, end }: { at: number; end: number }) => {
    range.setStart(...point(at, false))
    range.setEnd(...point(end, true))
    const rects = [...range.getClientRects()].filter((r) => r.width)
    const row = (r: DOMRect) => Math.floor(((r.top + r.bottom) / 2 - box.top) / ROW)
    const [a, z] = [rects[0], rects.at(-1)]
    if (!a || !z) return { row: -1, left: 0, right: 0 }
    return { row: row(a), left: a.left - box.left, right: row(z) === row(a) ? z.right - box.left : Infinity }
  }
  index()
  middles.forEach(({ row, from, width }, i) => {
    const to = from! + width
    const next = middles[i + 1]
    const lineEnd = wide - gaps.reduce((w, g) => (g.side === 'right' && g.row <= row && row < g.row + g.rows ? g.width : w), 0)
    // The first word on or after this line that reaches the photo.
    let low = 0
    let high = words.length
    while (low < high) {
      const mid = (low + high) >> 1
      const w = look(words[mid])
      if (w.row < row || (w.row === row && w.right <= from!)) low = mid + 1
      else high = mid
    }
    if (low === words.length) return
    const word = look(words[low])
    if (word.row !== row || word.left >= to) return
    let hop = hops.find((h) => h.at === words[low].at)
    if (!hop) hops.push((hop = { at: words[low].at, fills: [], push: 0 }))
    if (to + word.right - word.left <= (next?.row === row ? next.from! : lineEnd)) hop.push += to - word.left
    else {
      hop.fills.push(Math.floor(lineEnd - word.left) - 1)
      hop.push = 0
    }
    paintText(probe, text, gaps, hops)
    index()
  })
  known.set(text, { key, hops })
  return hops
}

/** Puts text on the page, around its photos. */
export const paint = (el: HTMLElement, text: Styled, gaps: Gap[]) => paintText(el, text, gaps, lay(text, gaps))

/** Answers "does this text fit on one page?" */
export function pageFits(text: Styled, gaps: Gap[]) {
  lay(text, gaps)
  const probe = copy(LINE_W)
  // Tails of letters on the last line may hang lower, large ones most of all, but never as far as another line.
  return probe.scrollHeight <= probe.clientHeight + 20
}

/** The line and distance from the left where the next letter after this text would go. */
export function spotAfter(text: Styled, gaps: Gap[], wide = LINE_W) {
  lay(text, gaps, wide)
  const probe = copy(wide)
  if (probe.lastChild?.nodeName === 'BR') probe.lastChild.remove()
  const mark = document.createElement('b')
  mark.style.cssText = 'display: inline-block; width: 0; height: 1px'
  probe.append(mark)
  const box = probe.getBoundingClientRect()
  const at = mark.getBoundingClientRect()
  return { row: Math.floor((at.top - box.top) / ROW), x: at.left - box.left }
}

export const spaceWidth = (pen: Pen) => (spotAfter(written(`x${' '.repeat(20)}`, pen), []).x - spotAfter(written('x', pen), []).x) / 20

export const loadHands = () =>
  Promise.all(
    ['La Belle Aurore', 'Reenie Beanie', 'Homemade Apple', 'Shadows Into Light'].map((f) => document.fonts.load(`24px "${f}"`)),
  ).catch(() => undefined)
