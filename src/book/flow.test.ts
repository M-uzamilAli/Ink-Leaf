import { describe, expect, it } from 'vitest'
import { join, written, type Styled } from '../diary/styled'
import { flowText, splitToFit } from './flow'

// Like a real page, a space at the very end of a line takes no room.
const roomy = (t: string) => t.replace(/ $/, '').length <= 10 && t.split('\n').length <= 3
const split = (t: string) => splitToFit(t, (n) => roomy(t.slice(0, n)))
const fits = (_page: number, s: Styled) => roomy(s.text)
const dark = (t: string) => written(t, { ink: 'ink', hand: 'neat' })
const red = (t: string) => written(t, { ink: 'ribbon', hand: 'flowing' })
const run = (texts: string[], caret: number) => {
  const r = flowText(texts.map(dark), 0, caret, fits)
  return { ...r, texts: r.pages.map((p) => p.text) }
}

describe('splitToFit', () => {
  it('leaves text that fits alone', () => expect(split('short')).toBeNull())
  it('breaks at a space and keeps the space', () => expect(split('hello brave world')).toEqual({ kept: 6, start: 6 }))
  it('breaks at a line break', () => expect(split('a\nb\nc\nd')).toEqual({ kept: 5, start: 6 }))
  it('cuts one very long word', () => expect(split('abcdefghijklmn')?.kept).toBe(10))
  it('never cuts an emoji in half', () => expect(split('abcdefghi😀xyz')?.kept).toBe(9))
})

describe('flowText', () => {
  it('moves the cursor with the word being typed', () =>
    expect(run(['hello brave', ''], 11)).toMatchObject({ texts: ['hello ', 'brave'], page: 1, caret: 5 }))
  it('keeps the cursor when editing earlier text', () =>
    expect(run(['hello brave', ''], 2)).toMatchObject({ page: 0, caret: 2 }))
  it('moves to the next page on Enter at the bottom', () =>
    expect(run(['a\nb\nc\n', ''], 6)).toMatchObject({ texts: ['a\nb\nc', ''], page: 1, caret: 0 }))
  it('adds pages for a long paste and loses nothing', () => {
    const words = 'one two three four five six seven eight nine ten'
    const r = run([words, ''], words.length)
    expect(r.pages.every((p, i) => fits(i, p))).toBe(true)
    expect(r.texts.join('')).toBe(words)
    expect(r.page).toBe(r.texts.length - 1)
    expect(r.caret).toBe(r.texts[r.page].length)
  })
  it('carries each word\'s ink to the next page', () => {
    const r = flowText([join(dark('hello '), red('brave')), dark('')], 0, 11, fits)
    expect(r.pages[0].runs).toEqual([{ n: 6, ink: 'ink', hand: 'neat' }])
    expect(r.pages[1].runs).toEqual([{ n: 5, ink: 'ribbon', hand: 'flowing' }])
  })
})
