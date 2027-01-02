import { describe, expect, it } from 'vitest'
import { clock, waveOf } from './recorder'

describe('the picture of a recording', () => {
  it('always has the same number of lines', () => {
    for (const n of [0, 1, 7, 36, 37, 18_000]) expect(waveOf(Array(n).fill(0.5))).toHaveLength(36)
  })
  it('makes the loudest moment full height, also in a soft voice', () => {
    expect(Math.max(...waveOf([0.05, 0.1, 0.05], 3))).toBe(9)
    expect(waveOf([0, 1, 0], 3)).toEqual([0, 9, 0])
  })
  it('keeps silence flat', () => expect(waveOf([0, 0.0001, 0], 3).every((x) => x < 2)).toBe(true))
  it('shows a short shout in a long recording', () => {
    const levels = Array(6000).fill(0.01)
    levels[3000] = 1
    expect(waveOf(levels).filter((x) => x === 9)).toHaveLength(1)
  })
})

it('writes the time like a clock', () => {
  expect([0, 9.9, 75, 1800].map(clock)).toEqual(['0:00', '0:09', '1:15', '30:00'])
})
