import type { Styled } from '../diary/styled'
import type { Gap } from './around'

/**
 * Puts the text on the page, one element for each stretch written with the same pen.
 * Empty blocks go in front, and the browser runs the lines around them.
 */
export function paintText(el: HTMLElement, { text, runs }: Styled, gaps: Gap[]) {
  let at = 0
  const parts: Node[] = gaps.map(({ side, rows, width }) => {
    const gap = document.createElement('i')
    gap.className = `gap ${side}`
    gap.contentEditable = 'false'
    gap.style.width = `${width}px`
    gap.style.height = `${rows * 33}px`
    return gap
  })
  for (const r of runs) {
    const span = document.createElement('span')
    span.className = `ink-${r.ink} hand-${r.hand}${r.pace ? ` pace-${r.pace}` : ''}`
    span.textContent = text.slice(at, at + r.n)
    at += r.n
    parts.push(span)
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
