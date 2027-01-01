import { expect, it } from 'vitest'
import { join, replace, written, type Styled } from '../diary/styled'
import { holdBelow, keepPlaces } from './hold'

const pen = { ink: 'ink', hand: 'neat' } as const
/** Lines of ten letters. */
const row = (s: Styled) => s.text.split('\n').reduce((n, line) => n + Math.floor(line.length / 10) + 1, -1)
const edit = (old: Styled, from: number, to: number, added: string) =>
  holdBelow(old, replace(old, from, to, added, pen), old.text.length - to, row)
const line = (s: Styled, word: string) => row({ text: s.text.slice(0, s.text.indexOf(word)), runs: [] })

const day = written('top\n\n\n\nnote', pen)

it('uses up empty lines as the writing above grows', () => {
  const s = edit(day, 3, 3, ' grows past the line')
  expect(s.text).toBe('top grows past the line\n\nnote')
  expect(line(s, 'note')).toBe(line(day, 'note'))
})
it('gives the empty lines back when that writing is removed', () => {
  const s = edit(day, 3, 3, ' grows past the line')
  expect(edit(s, 3, 23, '').text).toBe(day.text)
})
it('takes one empty line for each Enter', () => expect(edit(day, 3, 3, '\n').text).toBe(day.text))
it('moves on only when no empty line is left', () => {
  const s = edit(day, 3, 3, '\na\nb\nc\nd\ne')
  expect(s.text).toBe('top\na\nb\nc\nd\ne\nnote')
})
it('still holds after every empty line was used once', () => {
  const full = edit(day, 3, 3, '\na\nb\nc')
  expect(full.text).toBe('top\na\nb\nc\nnote')
  expect(line(edit(full, 3, 9, ''), 'note')).toBe(4)
})
it('lets ordinary paragraphs move down together', () => {
  const s = edit(written('one\n\ntwo', pen), 3, 3, '\nmore')
  expect(s.text).toBe('one\nmore\n\ntwo')
})
it('holds words placed by pressing on the paper, even one line down', () => {
  const placed = join(written('one', pen), written('\n\n', { ...pen, apart: true }), written('two', pen))
  expect(line(edit(placed, 3, 3, '\nx'), 'two')).toBe(2)
})
it('passes on to the next empty lines when the first run out', () => {
  const s = written('a\n\n\nb\n\n\n\nc', pen)
  expect(line(edit(s, 1, 1, '\n1\n2\n3'), 'c')).toBe(line(s, 'c'))
})
it('leaves words above the edit alone', () => expect(edit(day, 11, 11, '\nmore').text).toBe('top\n\n\n\nnote\nmore'))
it('keeps placed words on their spot when a photo takes room above and beside them', () => {
  /** Every letter is one wide. With the photo, the first line holds five letters and the rest start at `left`. */
  const spot = (photo: boolean, left = 4) => (s: Styled) => {
    const lines = s.text.split('\n')
    const above = lines.slice(0, -1).reduce((n, l, i) => n + 1 + (photo && !i ? Math.floor(l.length / 5) : 0), 0)
    return { row: above, x: lines.at(-1)!.length + (photo && above ? left : 0) }
  }
  const page = written('some words\n\n\n\n\n       note\n\n\nend', pen)
  const beside = keepPlaces(page, spot(false), spot(true), () => 1)
  expect(beside.text).toBe('some words\n\n\n   note\n\n\nend')
  expect(keepPlaces(beside, spot(true), spot(false), () => 1).text).toBe(page.text)
  // Even with no room left for spaces, the place is found again.
  const close = keepPlaces(page, spot(false), spot(true, 6), () => 1)
  expect(keepPlaces(close, spot(true, 6), spot(false), () => 1).text).toBe(page.text)
})
