import { expect, it } from 'vitest'
import { LINE_W, LINE_X } from '../diary/types'
import { dip } from './curve'

it('lies flat away from the spine and sinks towards it, alike on both pages', () => {
  for (const x of [0, 200, 430]) expect(dip(0, x)).toBe(0)
  for (const x of [540, 340, 110]) expect(dip(1, x)).toBe(0)
  expect(dip(0, LINE_X + LINE_W)).toBeGreaterThan(5)
  expect(dip(0, 500)).toBeGreaterThan(dip(0, 470))
  expect(dip(0, 500)).toBeCloseTo(dip(1, 40))
  expect(dip(0, 560)).toBe(dip(0, 540))
})
