import { describe, expect, it } from 'vitest'
import { blankPage } from '../diary/day'
import { written, type Styled } from '../diary/styled'
import { LINE_W, type PageData, type Photo } from '../diary/types'
import { flowAround, gapsOn, placeForSlip, SLIP_H, SLIP_W } from './around'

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
    expect(solid(withPhotos([photo({ width: 440 })]), 0).every((g) => g.width === LINE_W)).toBe(true))
  it('gives words a straight edge beside a tilted photo', () => {
    expect(solid(withPhotos([photo({ x: 400, tilt: 20 })]), 0)).toHaveLength(1)
    expect(solid(withPhotos([photo({ x: 140, tilt: -6 })]), 0)).toHaveLength(1)
  })
  it('runs words on both sides of a photo in the middle', () => {
    const gaps = solid(withPhotos([photo({ tilt: -3 })]), 0)
    expect(gaps.length).toBeGreaterThan(4)
    expect(new Set(gaps.map((g) => `${g.side} ${g.from} ${g.width}`)).size).toBe(1)
    expect(gaps[0].side).toBe('middle')
    expect(gaps[0].from).toBeGreaterThanOrEqual(76)
    expect(gaps[0].from! + gaps[0].width).toBeLessThanOrEqual(LINE_W - 76)
  })
  it('has room on both sides of a new photo, at any of its tilts', () => {
    for (const tilt of [-4, -2, 2, 4]) expect(solid(withPhotos([photo({ width: 250, ratio: 0.75, tilt })]), 0).every((g) => g.side === 'middle')).toBe(true)
  })
  it('keeps Urdu on one side', () => {
    const pages = withPhotos([photo({ x: 260 })])
    pages[0].text = '\u0622\u062c'
    expect(solid(pages, 0).map((g) => g.side)).toEqual(['left'])
  })
  it('gives photos lying over each other one edge', () =>
    expect(solid(withPhotos([photo({ x: 420, y: 250 }), photo({ id: 'c', x: 390, y: 330 })]), 0)).toHaveLength(1))
  it('comes closer to a picture without a border', () => {
    const [bare] = solid(withPhotos([photo({ x: 400, edge: 'bare' })]), 0)
    const [print] = solid(withPhotos([photo({ x: 400 })]), 0)
    expect(bare.width).toBeLessThan(print.width)
  })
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

describe('where a new recording goes', () => {
  const slip = (at: { x: number; y: number }) => photo({ ...at, width: SLIP_W, ratio: SLIP_H / SLIP_W, tilt: -0.8, voice: { seconds: 1, wave: [] } })
  const page = (...photos: Photo[]): PageData => ({ ...blankPage(), photos })
  it('takes two whole lines and leaves room to write beside it', () => {
    expect(solid([page(slip(placeForSlip(page(), 3)))], 0)).toMatchObject([{ side: 'right', row: 3, rows: 2 }])
  })
  it('goes below one that is already there', () => {
    const first = slip(placeForSlip(page(), 0))
    expect(placeForSlip(page(first), 0).y - first.y).toBe(66)
  })
  it('stays on the page, and looks upwards when the end is taken', () => {
    const last = placeForSlip(page(), 40)
    expect(last.y + SLIP_H / 2).toBeLessThan(620)
    expect(placeForSlip(page(slip(last)), 40).y).toBe(last.y - 66)
  })
})
