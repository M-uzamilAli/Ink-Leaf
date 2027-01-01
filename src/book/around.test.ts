import { describe, expect, it } from 'vitest'
import { blankPage } from '../diary/day'
import { written, type Styled } from '../diary/styled'
import type { PageData, Photo } from '../diary/types'
import { flowAround, gapsOn } from './around'

const photo = (p: Partial<Photo>): Photo => ({ id: 'a', blobId: 'b', x: 270, y: 300, width: 200, ratio: 0.7, tilt: 0, caption: '', ...p })
const withPhotos = (left: Photo[], right: Photo[] = []): PageData[] => [
  { ...blankPage(), photos: left },
  { ...blankPage(), photos: right },
]
const solid = (pages: PageData[], page: number) => gapsOn(pages, page).filter((g) => g.width)

describe('gaps that photos leave', () => {
  it('leaves pages without photos alone', () => expect(gapsOn(withPhotos([]), 0)).toEqual([]))
  it('keeps words on the roomier side', () => {
    expect(solid(withPhotos([photo({ x: 150 })]), 0).map((g) => g.side)).toEqual(['left'])
    expect(solid(withPhotos([photo({ x: 400 })]), 0).map((g) => g.side)).toEqual(['right'])
  })
  it('only touches lines beside the photo', () => {
    const [gap] = solid(withPhotos([photo({ x: 400 })]), 0)
    expect(gap.row).toBeGreaterThan(2)
    expect(gap.row + gap.rows).toBeLessThan(12)
  })
  it('counts a photo lying over the spine on both pages', () => {
    const pages = withPhotos([photo({ x: 530 })])
    expect(solid(pages, 0)[0].side).toBe('right')
    expect(solid(pages, 1)[0].side).toBe('left')
  })
  it('leaves lines empty beside a very wide photo', () =>
    expect(solid(withPhotos([photo({ width: 440 })]), 0).every((g) => g.width === 452)).toBe(true))
  it('follows the slant of a tilted photo', () =>
    expect(new Set(solid(withPhotos([photo({ x: 400, tilt: 20 })]), 0).map((g) => g.width)).size).toBeGreaterThan(2))
})

describe('words making room', () => {
  const pen = { ink: 'ink', hand: 'neat' } as const
  const texts = ['one two three four', '', 'later', ''].map((t) => written(t, pen))
  const room = (...sizes: number[]) => (page: number, s: Styled) => s.text.trimEnd().length <= (sizes[page] ?? 99)
  const read = (all: Styled[]) => all.map((s) => s.text)

  it('moves on when a photo lands and comes back when it leaves', () => {
    const moved = flowAround(texts, [0], room(8))
    expect(read(moved)).toEqual(['one two ', 'three four', 'later', ''])
    expect(read(flowAround(moved, [0], room()))).toEqual(read(texts))
  })
  it('comes back from several pages on', () => {
    const moved = flowAround([written('one two three four five', pen), written('', pen)], [0], room(8, 8, 8))
    expect(read(moved)).toEqual(['one two ', 'three ', 'four ', 'five'])
    expect(read(flowAround(moved, [0], room()))).toEqual(['one two three four five', '', '', ''])
  })
  it('passes over a page with no room at all', () => {
    const moved = flowAround(texts, [0, 1], room(8, 0))
    expect(read(moved)).toEqual(['one two ', '', 'three four\nlater', ''])
  })
  it('keeps line breaks through a round trip', () => {
    const lines = [written('one\ntwo\nthree', pen), written('', pen)]
    const moved = flowAround(lines, [0], room(7))
    expect(read(moved)).toEqual(['one\ntwo', 'three'])
    expect(read(flowAround(moved, [0], room()))).toEqual(['one\ntwo\nthree', ''])
  })
  it('gives the same pages when nothing changed', () => {
    const moved = flowAround(texts, [0], room(8))
    expect(flowAround(moved, [0], room(8))).toEqual(moved)
  })
})
