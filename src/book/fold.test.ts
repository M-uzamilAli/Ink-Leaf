import { describe, expect, it } from 'vitest'
import { foldSheet, keepOnSpine, type Vec } from './fold'

const corner: Vec = [540, 660]
const round = (list: Vec[]) => list.map((v) => v.map((n) => Math.round(n) + 0))
const area = (s: Vec[]) => Math.abs(s.reduce((t, a, i) => t + a[0] * s[(i + 1) % s.length][1] - s[(i + 1) % s.length][0] * a[1], 0) / 2)

describe('turning a sheet', () => {
  it('does nothing while the paper is flat', () => expect(foldSheet(corner, corner)).toBeNull())

  it('lands exactly on the left page after a full forward turn', () => {
    const f = foldSheet([-540, 660], corner)!
    expect(f.matrix.map((n) => Math.round(n) + 0)).toEqual([1, 0, 0, 1, -540, 0])
    expect(Math.round(area(f.over))).toBe(540 * 660)
  })

  it('lands exactly on the right page after a full backward turn', () => {
    const f = foldSheet([540, 660], [-540, 660])!
    expect(f.matrix.map((n) => Math.round(n) + 0)).toEqual([1, 0, 0, 1, 0, 0])
  })

  it('puts the held corner under the pointer and loses no paper', () => {
    const f = foldSheet([300, 500], corner)!
    expect(round(f.over)).toContainEqual([300, 500])
    expect(area(f.flat) + area(f.lifted)).toBeCloseTo(540 * 660, 3)
    expect(area(f.over)).toBeCloseTo(area(f.lifted), 3)
  })

  it('never pulls the paper off the spine', () => {
    for (const p of [[900, -400], [-900, 900], [0, -700]] as Vec[]) {
      const [x, y] = keepOnSpine(p, corner)
      expect(Math.hypot(x, y)).toBeLessThanOrEqual(Math.hypot(540, 660) + 1)
      expect(Math.hypot(x, y - 660)).toBeLessThanOrEqual(541)
    }
  })
})
