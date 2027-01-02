import { join, part, written, type Styled } from '../diary/styled'
import { holdBelow } from './hold'

/** One letter on the page, and where the screen shows it. */
export interface Letter {
  at: number
  /** Most letters are 1 long, but an emoji or a letter with its accents can be more. */
  n: number
  left: number
  right: number
  middle: number
}

const blank = (s: string) => !s.trim()

/** Rubbed letters next to each other, or with only spaces between them, go in one piece. */
function stretches(text: string, letters: Iterable<number>) {
  const out: [number, number][] = []
  for (const at of [...letters].sort((a, b) => a - b)) {
    const last = out.at(-1)
    if (last && /^ *$/.test(text.slice(last[1], at))) last[1] = at + 1
    else out.push([at, at + 1])
  }
  return out
}

/**
 * Takes rubbed-out letters off the page. The rest of the sentence closes up,
 * but words written apart, on the same line or lower down, stay where they are.
 * `spot` tells where the next letter would go after some text, `space` how wide one space is.
 */
export function rubOut(s: Styled, letters: Iterable<number>, spot: (text: Styled) => { row: number; x: number }, space: (pen: Styled['runs'][number]) => number): Styled {
  let out = s
  for (let [from, to] of stretches(s.text, letters).reverse()) {
    const { text } = out
    const rest = text.slice(to).split('\n', 1)[0]
    const ahead = rest.length - rest.trimStart().length
    let fill = 0
    if (blank(rest)) {
      to += rest.length
      while (text[from - 1] === ' ') from--
    } else if (ahead > 1) {
      const a = spot(part(out, 0, from))
      const b = spot(part(out, 0, to))
      if (a.row === b.row) fill = Math.max(0, Math.round(Math.abs(b.x - a.x) / space(part(out, from, to).runs[0])))
    } else if (ahead === 1 && (!from || /\s/.test(text[from - 1]))) to++
    const { ink, hand, size } = part(out, from, to).runs[0]
    const next = join(part(out, 0, from), written(' '.repeat(fill), { ink, hand, size }), part(out, to))
    const tail = text.length - to
    // Nothing is left below, so the empty lines that led there go too.
    if (blank(next.text.slice(from)) && s.runsOn === undefined) out = part(next, 0, next.text.trimEnd().length)
    else out = holdBelow(out, next, tail, (t) => spot(t).row)
  }
  return { ...out, runsOn: s.runsOn }
}
