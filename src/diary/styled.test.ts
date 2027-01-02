import { describe, expect, it } from 'vitest'
import { blankPage } from './day'
import { catchUp, join, marksOf, part, replace, rewrite, styledOf, written } from './styled'
import type { Pen } from './types'

const dark: Pen = { ink: 'ink', hand: 'neat' }
const red: Pen = { ink: 'ribbon', hand: 'neat' }
const curly: Pen = { ink: 'ribbon', hand: 'flowing' }

describe('words keep the pen they were written with', () => {
  it('leaves old words alone when the pen changes', () => {
    const s = replace(written('hello ', dark), 6, 6, 'world', red)
    expect(s).toEqual({ text: 'hello world', runs: [{ n: 6, ...dark }, { n: 5, ...red }] })
  })
  it('splits a stretch when writing in the middle of it', () =>
    expect(replace(written('abcd', dark), 2, 2, 'X', red).runs.map((r) => r.n)).toEqual([2, 1, 2]))
  it('changes only the chosen words', () => {
    const s = rewrite(written('one two three', dark), 4, 7, { ink: 'ribbon', hand: 'flowing' })
    expect(s.runs).toEqual([{ n: 4, ...dark }, { n: 3, ...curly }, { n: 6, ...dark }])
  })
  it('changing ink keeps the handwriting', () =>
    expect(rewrite(written('ab', curly), 0, 2, { ink: 'ink' }).runs).toEqual([{ n: 2, ink: 'ink', hand: 'flowing' }]))
  it('changes the size of chosen words, and back to normal leaves no trace', () => {
    const s = rewrite(written('one two', dark), 4, 7, { size: 'huge' })
    expect(s.runs).toEqual([{ n: 4, ...dark }, { n: 3, ...dark, size: 'huge' }])
    expect(rewrite(s, 4, 7, { size: undefined }).runs).toHaveLength(1)
  })
  it('writing inside large words is as large, after them it is not', () => {
    const s = written('title', { ...dark, size: 'large' })
    expect(replace(s, 2, 2, 'X', dark).runs).toEqual([{ n: 6, ...dark, size: 'large' }])
    expect(replace(s, 5, 5, 'X', dark).runs).toEqual([{ n: 5, ...dark, size: 'large' }, { n: 1, ...dark }])
  })
  it('can be cut anywhere and joined again', () => {
    const s = replace(replace(written('hello ', dark), 6, 6, 'world', red), 3, 3, '!', curly)
    for (let i = 0; i <= s.text.length; i++) expect(join(part(s, 0, i), part(s, i))).toEqual(s)
  })
  it('uses the day\'s pen for older pages and for damaged records', () => {
    expect(styledOf({ ...blankPage(), text: 'old' }, red).runs).toEqual([{ n: 3, ...red }])
    expect(styledOf({ ...blankPage(), text: 'old', runs: [{ n: 9, ...dark }] }, red).runs).toEqual([{ n: 3, ...red }])
  })
  it('finds what a phone keyboard changed', () => {
    const s = catchUp(replace(written('I am ', dark), 5, 5, 'hapy', red), 'I am happy', curly)
    expect(s.text).toBe('I am happy')
    expect(s.runs[0]).toEqual({ n: 5, ...dark })
    expect(s.runs.reduce((t, r) => t + r.n, 0)).toBe(10)
  })
})

describe('words that stand out', () => {
  const bold = rewrite(written('one two three', dark), 4, 7, { bold: true })
  it('marks only the chosen words', () => {
    expect(marksOf(bold, 4, 7).bold).toBe(true)
    expect(marksOf(bold, 3, 7).bold).toBeFalsy()
  })
  it('joins up again when the mark is taken off', () => expect(rewrite(bold, 4, 7, { bold: undefined }).runs).toHaveLength(1))
  it('writes bold inside a bold word, and plain after it', () => {
    expect(marksOf(replace(bold, 5, 5, 'x', dark), 4, 8).bold).toBe(true)
    expect(marksOf(replace(bold, 7, 7, 'x', dark), 7, 8).bold).toBeFalsy()
  })
  it('keeps highlights of different colours apart, and lets one be changed', () => {
    const pink = rewrite(written('one two three', dark), 4, 7, { glow: 'pink' })
    const both = rewrite(pink, 7, 13, { glow: 'blue' })
    expect(marksOf(both, 4, 7).glow).toBe('pink')
    expect(marksOf(both, 4, 13).glow).toBeFalsy()
    expect(marksOf(replace(both, 5, 5, 'x', dark), 4, 8).glow).toBe('pink')
    expect(rewrite(both, 4, 7, { glow: 'blue' }).runs).toHaveLength(2)
  })
})
