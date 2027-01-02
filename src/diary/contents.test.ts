import { describe, expect, it } from 'vitest'
import { dayBehind, daysOf, entryOf, monthAfter } from './contents'
import { blankDay, blankPage } from './day'
import { join, written } from './styled'
import type { Day, PageData, Pen } from './types'

const pen: Pen = { ink: 'ink', hand: 'neat' }
const head: Pen = { ink: 'blue', hand: 'quick', size: 'huge' }
const day = (...pages: Partial<PageData>[]): Day => ({ ...blankDay('2026-12-05', 'neat', 'ink'), pages: pages.map((p) => ({ ...blankPage(), ...p })) })

describe('what a day is listed as', () => {
  it('goes by its heading, wherever it stands, in the pen it was written with', () => {
    const s = join(written('Woke up late.\n', pen), written('The hills', head), written('\nand back', pen))
    expect(entryOf(day(s))).toEqual({ date: '2026-12-05', title: 'The hills', ink: 'blue', hand: 'quick' })
    expect(entryOf(day({ text: 'Some words' }, written('Later', head))).title).toBe('Later')
  })
  it('keeps a heading together when its ink changes halfway', () => {
    expect(entryOf(day(join(written('A day ', head), written('out', { ...head, ink: 'plum' })))).title).toBe('A day out')
    expect(entryOf(day(join(written('A day ', head), written('out', { ...head, ink: 'plum' }), written(' we had', pen)))).title).toBe('A day out')
  })
  it('goes by the first line without a heading, past the greeting', () => {
    expect(entryOf(day({ text: '\n  Dear diary,\nIt rained.\nAll day.' })).title).toBe('It rained.')
    expect(entryOf(day(join(written('It ', pen), written('rained', { ...pen, ink: 'plum' }), written(' again', pen)))).title).toBe('It rained again')
  })
  it('shortens a long line between words', () => {
    const { title } = entryOf(day({ text: 'We took the early bus up to the hills, and walked until dark' }))
    expect(title).toBe('We took the early bus up to the hills…')
  })
  it('names days without words by what is on them', () => {
    const photo = { id: 'a', blobId: 'b', x: 0, y: 0, width: 1, ratio: 1, tilt: 0, caption: '' }
    expect(entryOf(day({ photos: [photo] })).title).toBe('A photo')
    expect(entryOf(day({ photos: [photo, { ...photo, caption: 'by the sea' }] })).title).toBe('by the sea')
    expect(entryOf(day({})).title).toBe('A drawing')
  })
})

describe('months', () => {
  it('steps over the end of a year', () => {
    expect(monthAfter('2026-12', 1)).toBe('2027-01')
    expect(monthAfter('2027-01', -1)).toBe('2026-12')
  })
  it('knows its days and where the first one falls', () => {
    const { lead, days } = daysOf('2026-12', 1)
    expect([lead, days.length, days.at(-1)]).toEqual([1, 31, '2026-12-31'])
    expect(daysOf('2028-02', 0).days).toHaveLength(29)
  })
})

describe('the day behind the front of the book', () => {
  const entries = ['2026-12-20', '2026-11-03', '2027-01-01', '2027-01-02'].map((date) => ({ date, title: 'x', ink: 'ink', hand: 'neat' }) as const)
  it('is the first one written in the month it lies open at', () => {
    expect(dayBehind({ month: '2027-01', entries }, '2027-01-02')).toBe('2027-01-01')
    expect(dayBehind({ month: '2026-11', entries }, '2027-01-02')).toBe('2026-11-03')
  })
  it('is the next one written when that month is empty', () => {
    expect(dayBehind({ month: '2026-10', entries }, '2027-01-02')).toBe('2026-11-03')
  })
  it('is never later than today', () => {
    expect(dayBehind({ month: '2027-01', entries: [] }, '2027-01-02')).toBe('2027-01-02')
    expect(dayBehind({ month: '2027-01', entries: entries.slice(3) }, '2027-01-01')).toBe('2027-01-01')
  })
})
