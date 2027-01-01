import type { HandKey } from '../diary/types'

let probe: HTMLTextAreaElement | undefined

/** Answers "does this text fit on one page?" using a hidden copy of the real writing area. */
export function pageFits(hand: HandKey) {
  if (!probe) {
    probe = document.createElement('textarea')
    probe.tabIndex = -1
    probe.setAttribute('aria-hidden', 'true')
    document.body.append(probe)
  }
  const el = probe
  el.className = `writing writing-probe hand-${hand}`
  return (text: string) => {
    el.value = text
    return el.scrollHeight <= el.clientHeight
  }
}

export const loadHands = () =>
  Promise.all(['La Belle Aurore', 'Reenie Beanie', 'Homemade Apple', 'Shadows Into Light'].map((f) => document.fonts.load(`24px "${f}"`))).catch(
    () => undefined,
  )
