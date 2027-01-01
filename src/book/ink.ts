import { getStroke } from 'perfect-freehand'
import type { Point, Stroke } from '../diary/types'

/** Turns pen points into an inked outline that is thicker where the pen pressed harder. */
export function inkPath({ points, size, pressed }: Pick<Stroke, 'points' | 'size' | 'pressed'>, done = true) {
  const edge = getStroke(points, {
    size,
    thinning: 0.55,
    smoothing: 0.6,
    streamline: pressed ? 0.35 : 0.55,
    simulatePressure: !pressed,
    last: done,
  })
  if (!edge.length) return ''
  const n = (v: number) => v.toFixed(1)
  let d = `M${n(edge[0][0])} ${n(edge[0][1])}Q`
  edge.forEach(([x, y], i) => {
    const [nx, ny] = edge[(i + 1) % edge.length]
    d += `${n(x)} ${n(y)} ${n((x + nx) / 2)} ${n((y + ny) / 2)} `
  })
  return `${d}Z`
}

function distance(px: number, py: number, a: Point, b: Point) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len)) : 0
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy)
}

export const touchesStroke = (s: Stroke, x: number, y: number, reach = 9) =>
  s.points.some((p, i) => distance(x, y, p, s.points[i + 1] ?? p) <= reach + s.size / 2)
