import { expect, it } from 'vitest'
import { blankPage } from './day'
import { placePhoto } from './place'
import type { PageData, Photo } from './types'

const photo: Photo = { id: 'a', blobId: 'b', x: 500, y: 300, width: 200, ratio: 1, tilt: 0, caption: 'hi' }
const pages = (): PageData[] => [blankPage(), blankPage(), { ...blankPage(), photos: [photo] }, blankPage()]

it('moves a photo to the facing page and back', () => {
  const there = placePhoto(pages(), 'a', { x: 700 })
  expect(there[2].photos).toHaveLength(0)
  expect(there[3].photos[0]).toMatchObject({ x: 160, caption: 'hi' })
  const back = placePhoto(there, 'a', { x: 300 })
  expect(back[2].photos[0].x).toBe(300)
  expect(back[3].photos).toHaveLength(0)
})
it('keeps its place when only the size changes', () =>
  expect(placePhoto(pages(), 'a', { width: 250 })[2].photos[0]).toMatchObject({ x: 500, width: 250 }))
