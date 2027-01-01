import { rewrite, type Styled } from '../diary/styled'
import type { Pace } from '../diary/types'

/** Average time between letters, in milliseconds, below which writing looks brisk or rushed. */
const BRISK = 165
const RUSHED = 110
/** A pause this long, and the hand has calmed down. */
const PAUSE = 900

/** Listens to the rhythm of typing, so hurried words can look hurried. */
export function rhythm() {
  let beats: number[] = []
  let last = -Infinity
  let next = -1
  let began = 0

  const pace = (): Pace | undefined => {
    if (beats.length < 4) return undefined
    const mean = beats.reduce((a, b) => a + b) / beats.length
    return mean < RUSHED ? 2 : mean < BRISK ? 1 : undefined
  }

  /** Call after a letter was added at `at`. The whole word takes the pace, so it never changes halfway through. */
  return (text: Styled, at: number, length: number, now: number): Styled => {
    const beat = now - last
    if (at !== next || beat > PAUSE) {
      beats = []
      began = at
    } else beats = [...beats.slice(-7), beat]
    last = now
    next = at + length
    let from = at
    if (/\S/.test(text.text[at])) while (from > began && /\S/.test(text.text[from - 1])) from--
    return rewrite(text, from, next, { pace: pace() })
  }
}
