import { describe, expect, it } from 'vitest'
import { flowText, splitToFit } from './flow'

// Like a real page, a space at the very end of a line takes no room.
const fits = (t: string) => t.replace(/ $/, '').length <= 10 && t.split('\n').length <= 3

describe('splitToFit', () => {
  it('leaves text that fits alone', () => expect(splitToFit('short', fits)).toBeNull())
  it('breaks at a space and keeps the space', () =>
    expect(splitToFit('hello brave world', fits)).toEqual({ kept: 'hello ', start: 6 }))
  it('breaks at a line break', () => expect(splitToFit('a\nb\nc\nd', fits)).toEqual({ kept: 'a\nb\nc', start: 6 }))
  it('cuts one very long word', () => expect(splitToFit('abcdefghijklmn', fits)?.kept).toBe('abcdefghij'))
  it('never cuts an emoji in half', () => expect(splitToFit('abcdefghi😀xyz', fits)?.kept).toBe('abcdefghi'))
})

describe('flowText', () => {
  it('moves the cursor with the word being typed', () => {
    const r = flowText(['hello brave', ''], 0, 11, fits)
    expect(r).toMatchObject({ texts: ['hello ', 'brave'], page: 1, caret: 5 })
  })
  it('keeps the cursor when editing earlier text', () => {
    const r = flowText(['hello brave', ''], 0, 2, fits)
    expect(r).toMatchObject({ page: 0, caret: 2 })
  })
  it('moves to the next page on Enter at the bottom', () => {
    const r = flowText(['a\nb\nc\n', ''], 0, 6, fits)
    expect(r).toMatchObject({ texts: ['a\nb\nc', ''], page: 1, caret: 0 })
  })
  it('adds pages for a long paste and loses nothing', () => {
    const words = 'one two three four five six seven eight nine ten'
    const r = flowText([words, ''], 0, words.length, fits)
    expect(r.texts.every(fits)).toBe(true)
    expect(r.texts.join('')).toBe(words)
    expect(r.page).toBe(r.texts.length - 1)
    expect(r.caret).toBe(r.texts[r.page].length)
  })
})
