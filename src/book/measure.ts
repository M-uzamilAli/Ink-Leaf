import { written, type Styled } from '../diary/styled'
import type { Pen } from '../diary/types'
import type { Gap } from './around'
import { paintText } from './editing'

let probe: HTMLDivElement | undefined

/** A hidden copy of the real writing area. */
function copy() {
  if (!probe) {
    probe = document.createElement('div')
    probe.className = 'writing writing-probe'
    probe.setAttribute('aria-hidden', 'true')
    document.body.append(probe)
  }
  return probe
}

/** Answers "does this text fit on one page?" */
export function pageFits(text: Styled, gaps: Gap[]) {
  const probe = copy()
  paintText(probe, text, gaps)
  // Tails of letters on the last line may hang a little lower, but never as far as another line.
  return probe.scrollHeight <= probe.clientHeight + 10
}

/** The line and distance from the left where the next letter after this text would go. */
export function spotAfter(text: Styled, gaps: Gap[]) {
  const probe = copy()
  paintText(probe, text, gaps)
  if (probe.lastChild?.nodeName === 'BR') probe.lastChild.remove()
  const mark = document.createElement('b')
  mark.style.cssText = 'display: inline-block; width: 0; height: 1px'
  probe.append(mark)
  const box = probe.getBoundingClientRect()
  const at = mark.getBoundingClientRect()
  return { row: Math.floor((at.top - box.top) / 33), x: at.left - box.left }
}

export const spaceWidth = (pen: Pen) => (spotAfter(written(`x${' '.repeat(20)}`, pen), []).x - spotAfter(written('x', pen), []).x) / 20

export const loadHands = () =>
  Promise.all(
    ['La Belle Aurore', 'Reenie Beanie', 'Homemade Apple', 'Shadows Into Light'].map((f) => document.fonts.load(`24px "${f}"`)),
  ).catch(() => undefined)
