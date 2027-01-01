import type { Styled } from '../diary/styled'
import type { Gap } from './around'
import { paintText } from './editing'

let probe: HTMLDivElement | undefined

/** Answers "does this text fit on one page?" using a hidden copy of the real writing area. */
export function pageFits(text: Styled, gaps: Gap[]) {
  if (!probe) {
    probe = document.createElement('div')
    probe.className = 'writing writing-probe'
    probe.setAttribute('aria-hidden', 'true')
    document.body.append(probe)
  }
  paintText(probe, text, gaps)
  // Tails of letters on the last line may hang a little lower, but never as far as another line.
  return probe.scrollHeight <= probe.clientHeight + 10
}

export const loadHands = () =>
  Promise.all(
    ['La Belle Aurore', 'Reenie Beanie', 'Homemade Apple', 'Shadows Into Light'].map((f) => document.fonts.load(`24px "${f}"`)),
  ).catch(() => undefined)
