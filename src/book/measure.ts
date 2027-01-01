import type { Styled } from '../diary/styled'
import { paintText } from './editing'

let probe: HTMLDivElement | undefined

/** Answers "does this text fit on one page?" using a hidden copy of the real writing area. */
export function pageFits(text: Styled) {
  if (!probe) {
    probe = document.createElement('div')
    probe.className = 'writing writing-probe'
    probe.setAttribute('aria-hidden', 'true')
    document.body.append(probe)
  }
  paintText(probe, text)
  return probe.scrollHeight <= probe.clientHeight
}

export const loadHands = () =>
  Promise.all(
    ['La Belle Aurore', 'Reenie Beanie', 'Homemade Apple', 'Shadows Into Light'].map((f) => document.fonts.load(`24px "${f}"`)),
  ).catch(() => undefined)
