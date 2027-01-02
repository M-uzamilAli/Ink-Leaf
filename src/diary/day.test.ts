import { describe, expect, it } from 'vitest'
import { blankDay, blankPage, fromKey, toKey, trimDay } from './day'

describe('days', () => {
  it('uses the local date just before midnight', () => expect(toKey(new Date(2027, 0, 1, 23, 59))).toBe('2027-01-01'))
  it('turns a key back into the same day', () => expect(toKey(fromKey('2028-02-29'))).toBe('2028-02-29'))
  it('drops empty sheets but keeps the first', () => {
    const day = blankDay('2027-01-01', 'quick', 'ink')
    expect(trimDay({ ...day, pages: [...day.pages, blankPage(), blankPage()] }).pages).toHaveLength(2)
    expect(trimDay({ ...day, pages: [...day.pages, blankPage(), { ...blankPage(), text: 'x' }] }).pages).toHaveLength(4)
  })
})
