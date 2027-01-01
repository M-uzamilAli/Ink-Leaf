import { join, part, written, type Styled } from '../diary/styled'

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
