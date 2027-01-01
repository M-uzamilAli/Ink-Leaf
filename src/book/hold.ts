import { join, part, rightToLeft, written, type Styled } from '../diary/styled'
import type { Pen } from '../diary/types'

/** Three line breaks in a row leave two empty lines: what follows was put there on purpose. */
const APART = 3

/**
 * Keeps words written further down on the line where they were put.
 * The empty lines above them are used up as the writing above grows, and given back as it shrinks.
 * `tail` is how many letters follow the edit. `row` tells which line comes next after some text.
 */
export function holdBelow(old: Styled, next: Styled, tail: number, row: (text: Styled) => number): Styled {
  /** Measured from the end, which the edit did not touch. */
  const edit = next.text.length - tail
  const shift = next.text.length - old.text.length
  let out = next
  /** How much longer `out` has become than `next`. */
  let grown = 0

  for (const { index, 0: breaks } of next.text.matchAll(/\n+/g)) {
    const end = index + breaks.length
    const start = Math.max(index, edit)
    if (end <= edit || !next.text.slice(end).trim()) continue
    const whole = part(next, index, end)
    if (!whole.runs.some((r) => r.apart) && breaks.length < APART) continue

    const moved = row(part(out, 0, end + grown)) - row(part(old, 0, end - shift))
    if (!moved) break
    const had = end - start
    // One break always stays, or the two would become one line.
    const keep = Math.max(1, had - moved)
    const room = written('\n'.repeat(keep), { ...part(next, start, end).runs[0], pace: undefined, apart: true })
    out = join(part(out, 0, start + grown), room, part(out, end + grown))
    grown += keep - had
  }
  return out
}

type Spot = (text: Styled) => { row: number; x: number }

/** The start of every line with words on it: the line breaks before it, and the spaces in front of its first word. */
const STARTS = /(^|\n+)( *)(?=\S)/g

/**
 * After a photo moved, words placed on their own stay where they were on the paper,
 * both down the page and across it. `before` and `after` measure against the old and new photos.
 */
export function keepPlaces(text: Styled, before: Spot, after: Spot, space: (pen: Pen) => number): Styled {
  let out = part(text, 0, 0)
  let done = 0
  for (const { index, 1: breaks, 2: spaces } of text.text.matchAll(STARTS)) {
    const line = index + breaks.length
    const word = line + spaces.length
    out = join(out, part(text, done, index))
    done = word

    let down = part(text, index, line)
    if (down.runs.some((r) => r.apart) || breaks.length >= APART) {
      const moved = after(join(out, down)).row - before(part(text, 0, line)).row
      // One break always stays, or the two would become one line.
      const keep = Math.max(1, breaks.length - moved)
      if (moved) down = written('\n'.repeat(keep), { ...down.runs[0], pace: undefined, apart: true })
    }
    out = join(out, down)

    let along = part(text, line, word)
    // Spaces run the other way in scripts like Urdu.
    if ((spaces.length > 1 || along.runs[0]?.apart) && !rightToLeft(text.text)) {
      const pen = along.runs[0]
      const count = Math.round((before(part(text, 0, word)).x - after(out).x) / space(pen))
      // One space stays as a sign that these words have a place of their own.
      if (count !== spaces.length) along = written(' '.repeat(Math.max(1, count)), { ...pen, apart: true })
    }
    out = join(out, along)
  }
  return join(out, part(text, done))
}
