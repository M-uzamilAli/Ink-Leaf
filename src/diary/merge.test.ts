import { expect, it } from 'vitest'
import { blankPage } from './day'
import { mergeDays } from './merge'
import type { Day, PageData } from './types'

const page = (text: string, more: Partial<PageData> = {}): PageData => ({ ...blankPage(), text, ...more })
const day = (updatedAt: number, ...pages: PageData[]): Day => ({ date: '2027-01-02', hand: 'neat', ink: 'ink', pages: pages.length % 2 ? [...pages, blankPage()] : pages, updatedAt })
const words = (d: Day) => d.pages.map((p) => p.text)

it('keeps the writing of both, the newest first', () => {
  const [a, b] = [day(1, page('from the phone')), day(2, page('from the laptop'))]
  for (const both of [mergeDays(a, b), mergeDays(b, a)]) {
    expect(words(both)).toEqual(['from the laptop', '', 'from the phone', ''])
    expect(both.updatedAt).toBeGreaterThan(2)
  }
})
it('adds nothing that is there already', () => {
  const stroke = { id: 's', ink: 'ink', size: 4, pressed: false, points: [] } as const
  const newest = day(2, page('Rain all morning, then tea', { strokes: [{ ...stroke, points: [] }] }))
  expect(mergeDays(day(1, page('Rain all morning', { strokes: [{ ...stroke, points: [] }] })), newest)).toBe(newest)
})
it('keeps a page with the same words but another drawing', () => {
  const drawn = page('', { strokes: [{ id: 's', ink: 'ink', size: 4, pressed: false, points: [] }] })
  expect(mergeDays(day(1, drawn), day(2, page('words'))).pages.some((p) => p.strokes.length)).toBe(true)
})
it('keeps the handwriting each was written in', () => {
  const both = mergeDays({ ...day(1, page('looped words')), hand: 'looped' }, day(2, page('neat words')))
  expect(both.pages[2].runs).toEqual([{ n: 12, ink: 'ink', hand: 'looped' }])
})
