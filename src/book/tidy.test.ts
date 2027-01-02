import { describe, expect, it } from 'vitest'
import type { Point, Stroke } from '../diary/types'
import { shapePoints } from './shapes'
import { headOn, tidy } from './tidy'

/** An unsteady hand going through the given spots. The wobble is the same on every run. */
function hand(spots: [number, number][], wobble = 2, seed = 1): Point[] {
  let s = seed
  const any = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1
  let [ox, oy] = [0, 0]
  return spots.slice(1).flatMap(([x, y], i) => {
    const [a, b] = spots[i]
    const steps = Math.max(2, Math.round(Math.hypot(x - a, y - b) / 5))
    return Array.from({ length: steps }, (_, k): Point => {
      ox += (any() * wobble - ox) * 0.4
      oy += (any() * wobble - oy) * 0.4
      return [a + ((x - a) * k) / steps + ox, b + ((y - b) * k) / steps + oy, 0.5]
    })
  })
}
const round = (rx: number, ry: number, turns = 1): [number, number][] =>
  Array.from({ length: 41 }, (_, i) => [200 + rx * Math.cos((i / 40) * turns * 2 * Math.PI), 200 + ry * Math.sin((i / 40) * turns * 2 * Math.PI)])
const size = (p: Point[]) => [0, 1].map((k) => Math.max(...p.map((q) => q[k])) - Math.min(...p.map((q) => q[k])))
const lifts = (p: Point[]) => p.filter((q) => !q[2]).length
/** Share of the spots lying on the edge of the box around them: 1 for a level box. */
const onBox = (p: Point[]) => {
  const [l, t] = [0, 1].map((k) => Math.min(...p.map((q) => q[k])))
  const [w, h] = size(p)
  return p.filter(([x, y]) => Math.min(Math.abs(x - l), Math.abs(y - t), Math.abs(x - l - w), Math.abs(y - t - h)) < 3).length / p.length
}
const SEEDS = [1, 7, 42, 99, 1234, 777, 31, 5005]

describe('tidy', () => {
  it.each(SEEDS)('makes neat lines, and level ones level (hand %i)', (seed) => {
    const line = tidy(hand([[50, 100], [250, 108]], 3, seed), 4)!
    expect(size(line)[1]).toBeLessThan(4)
    expect(size(tidy(hand([[50, 50], [200, 200]], 3, seed), 4)!)[1]).toBeGreaterThan(140)
  })
  it.each(SEEDS)('knows a circle, also when the ends overlap or miss (hand %i)', (seed) => {
    for (const turns of [0.94, 1, 1.1]) {
      const [w, h] = size(tidy(hand(round(60, 55, turns), 3, seed), 4)!)
      expect(Math.abs(w - h)).toBeLessThan(4)
    }
    const [w, h] = size(tidy(hand(round(100, 50), 3, seed), 4)!)
    expect(w / h).toBeGreaterThan(1.7)
  })
  it.each(SEEDS)('knows a box, wherever it is begun (hand %i)', (seed) => {
    expect(onBox(tidy(hand([[50, 50], [200, 56], [196, 150], [48, 146], [52, 54]], 3, seed), 4)!)).toBe(1)
    expect(onBox(tidy(hand([[120, 50], [200, 50], [200, 150], [50, 150], [50, 50], [126, 51]], 3, seed), 4)!)).toBe(1)
  })
  it.each(SEEDS)('knows a triangle (hand %i)', (seed) => {
    const made = tidy(hand([[120, 50], [200, 180], [40, 176], [122, 54]], 3, seed), 4)!
    expect(made).not.toBeNull()
    expect(onBox(made)).toBeLessThan(0.6)
    const low = Math.max(...made.map((p) => p[1]))
    expect(made.filter((p) => low - p[1] < 3).length).toBeGreaterThan(20)
  })
  it.each(SEEDS)('knows an arrow drawn in one go (hand %i)', (seed) => {
    expect(lifts(tidy(hand([[50, 100], [220, 120], [190, 98], [219, 121], [186, 136]], 2, seed), 4)!)).toBe(1)
    expect(lifts(tidy(hand([[50, 100], [220, 120], [190, 95], [186, 140]], 2, seed), 4)!)).toBe(1)
  })
  it('leaves everything else as the hand drew it', () => {
    const wave = Array.from({ length: 40 }, (_, i): [number, number] => [50 + i * 5, 100 + 20 * Math.sin(i / 3)])
    const spiral = Array.from({ length: 80 }, (_, i): [number, number] => [200 + i * Math.cos(i / 4), 200 + i * Math.sin(i / 4)])
    for (const spots of [wave, spiral, round(60, 60, 2), round(60, 60, 0.6)]) expect(tidy(hand(spots), 4)).toBeNull()
    for (const shape of ['heart', 'star'] as const) expect(tidy(shapePoints(shape, [50, 50], [200, 200], 4), 4)).toBeNull()
    expect(tidy(hand(round(10, 10), 0.5), 4)).toBeNull()
    expect(tidy([[5, 5, 0.5]], 4)).toBeNull()
  })
  it('adds a head drawn at either end of a line', () => {
    const line: Stroke = { id: 'a', ink: 'ink', size: 4, pressed: false, ruled: true, points: shapePoints('line', [50, 100], [220, 100], 4) }
    const right = headOn(line, hand([[195, 80], [222, 101], [196, 122]], 1))!
    expect(lifts(right)).toBe(1)
    expect(right[0][0]).toBeLessThan(55)
    expect(headOn(line, hand([[75, 80], [48, 101], [76, 122]], 1))![0][0]).toBeGreaterThan(215)
    expect(headOn(line, hand([[195, 280], [222, 301], [196, 322]], 1))).toBeNull()
    expect(headOn(line, hand([[245, 80], [222, 101], [246, 122]], 1))).toBeNull()
    expect(headOn(undefined, hand([[195, 80], [222, 101], [196, 122]], 1))).toBeNull()
  })
})
