import { describe, expect, it } from 'vitest'
import type { Point, Shape, Stroke } from '../diary/types'
import { evenLines, isGone, rubStroke } from './ink'
import { shapePoints, wavy } from './shapes'

const box = (points: Point[]) => [
  Math.min(...points.map((p) => p[0])),
  Math.min(...points.map((p) => p[1])),
  Math.max(...points.map((p) => p[0])),
  Math.max(...points.map((p) => p[1])),
]
const CLOSED = ['box', 'circle', 'triangle', 'star', 'heart'] satisfies Shape[]

describe('shapes', () => {
  it('fill the room they are pulled out over, whichever way, and close up', () => {
    for (const shape of CLOSED) {
      const points = shapePoints(shape, [200, 160], [100, 80], 4)
      box(points).forEach((v, i) => expect(Math.abs(v - [100, 80, 200, 160][i])).toBeLessThan(3))
      expect(Math.hypot(points[0][0] - points.at(-1)![0], points[0][1] - points.at(-1)![1])).toBeLessThan(0.3)
    }
  })
  it('keep equal sides, and lines level, when asked to', () => {
    const [l, t, r, b] = box(shapePoints('box', [0, 0], [100, 40], 4, true))
    expect(Math.abs(r - l - (b - t))).toBeLessThan(4)
    expect(Math.abs(shapePoints('line', [0, 0], [200, 9], 4, true).at(-1)![1])).toBeLessThan(1)
  })
  it('have nothing to draw without any size', () => {
    for (const shape of [...CLOSED, 'line', 'arrow'] as const) expect(shapePoints(shape, [5, 5], [5, 5], 4)).toEqual([])
  })
  it('lift the pen once for the head of an arrow, which is never broken up', () => {
    const points = shapePoints('arrow', [0, 0], [200, 0], 4)
    const parts = evenLines({ points, size: 4, pressed: false, ruled: true, dash: 'dashed' })!
    expect(parts.map((p) => !!p.gaps)).toEqual([true, false])
  })
  it('start and stop a wave where the line did', () => {
    const line = wavy([[0, 50, 0.5], [200, 50, 0.5]], 4)
    expect([line[0].slice(0, 2), line.at(-1)!.slice(0, 2)]).toEqual([[0, 50], [200, 50]])
    expect(box(line)[3] - box(line)[1]).toBeGreaterThan(6)
  })
  it('are rubbed out like any other line', () => {
    const line: Stroke = { id: 'a', ink: 'ink', size: 4, pressed: false, ruled: true, points: shapePoints('line', [0, 50], [200, 50], 4) }
    expect(isGone(rubStroke(line, [90, 0], [90, 100]))).toBe(false)
    expect(isGone(rubStroke(line, [-5, 50], [205, 50]))).toBe(true)
  })
})
