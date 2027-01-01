import { getStroke, getStrokePoints } from 'perfect-freehand'
import type { Point, Rub, Stroke } from '../diary/types'

export type Drawn = Pick<Stroke, 'points' | 'size' | 'pressed' | 'dash' | 'ruled'>

/** The path of the hand without its small tremors. */
export const smooth = ({ points, size, pressed }: Pick<Stroke, 'points' | 'size' | 'pressed'>): Point[] =>
  getStrokePoints(points, { size, streamline: pressed ? 0.35 : 0.55 }).map(({ point: [x, y] }) => [x, y, 0.5])

/** A line of even thickness, to be stroked. Broken lines fit a whole number of dashes. */
export interface EvenLine {
  d: string
  gaps?: string
}

/** Shapes and broken lines. Null for plain handwriting, which `inkPath` inks instead. */
export function evenLines({ points, size, pressed, dash, ruled }: Drawn): EvenLine[] | null {
  if (!ruled && !dash) return null
  const spots = ruled ? points : smooth({ points, size, pressed })
  const parts: Point[][] = []
  for (const p of spots) {
    if (!parts.length || (ruled && !p[2])) parts.push([p])
    else parts.at(-1)!.push(p)
  }
  return parts.map((part, i) => {
    const d = `M${part.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`
    // The head of an arrow is too short to break up.
    if (!dash || i) return { d }
    const length = part.slice(1).reduce((sum, [x, y], k) => sum + Math.hypot(x - part[k][0], y - part[k][1]), 0)
    // Round ends reach half a thickness into the gap on each side.
    const [on, off] = dash === 'dotted' ? [0, size * 2 + 2] : [5 + size * 1.5, 5 + size * 2]
    const fit = length / Math.max(1, Math.round(length / (on + off))) / (on + off)
    return { d, gaps: `${(on * fit).toFixed(2)} ${(off * fit).toFixed(2)}` }
  })
}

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

type Spot = readonly [number, number, ...unknown[]]

function distance(px: number, py: number, a: Spot, b: Spot) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len)) : 0
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy)
}

export const touchesStroke = (s: Stroke, x: number, y: number, reach = 9) =>
  s.points.some((p, i) => distance(x, y, p, s.points[i + 1] ?? p) <= reach + s.size / 2)

/** How far the eraser reaches when nothing else is said. */
const RUBBER = 10
export const reachOf = (path: Rub) => path[0][2] ?? RUBBER

/** Rubs along a short path. What lies under it is no longer drawn; the rest of the line keeps its exact shape. */
export function rubStroke(s: Stroke, from: readonly [number, number], to: readonly [number, number], reach = RUBBER): Stroke {
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 4))
  const near = Array.from({ length: steps + 1 }, (_, i) => i / steps).some((t) =>
    touchesStroke(s, from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, reach),
  )
  if (!near) return s
  const round = (p: readonly [number, number]): [number, number] => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]
  const a = round(from)
  const b = round(to)
  const rubs = s.rubs ?? []
  const end = rubs.at(-1)?.at(-1)
  // Carries on the same path while the eraser stays down.
  if (end && end[0] === a[0] && end[1] === a[1] && reachOf(rubs.at(-1)!) === reach) return { ...s, rubs: [...rubs.slice(0, -1), [...rubs.at(-1)!, b]] }
  return { ...s, rubs: [...rubs, [reach === RUBBER ? a : [...a, reach], b]] }
}

/** Goes along the line in small steps and says whether `test` holds somewhere. */
const somewhere = ({ points }: Stroke, test: (x: number, y: number) => boolean) =>
  points.some(([x, y], i) => {
    const [nx, ny] = points[i + 1] ?? [x, y]
    const steps = Math.max(1, Math.ceil(Math.hypot(nx - x, ny - y) / 3))
    for (let k = 0; k < steps; k++) if (test(x + ((nx - x) * k) / steps, y + ((ny - y) * k) / steps)) return true
    return false
  })

/** True where the eraser has taken the full thickness of the line. */
const isRubbed = ({ rubs = [], size }: Stroke, x: number, y: number) =>
  rubs.some((path) => path.some((p, i) => distance(x, y, p, path[i + 1] ?? p) <= reachOf(path) - size * 0.4))

/** True once the eraser has been over the whole line. */
export const isGone = (s: Stroke) => !!s.rubs && !somewhere(s, (x, y) => !isRubbed(s, x, y))

/** True when a short path of the eraser meets a part of the line that can still be seen. */
export const isTouched = (s: Stroke, from: readonly [number, number], to: readonly [number, number], reach: number) =>
  somewhere(s, (x, y) => distance(x, y, from, to) <= reach + s.size / 2 && !isRubbed(s, x, y))

/** The area a line covers, with room for its thickness. */
export function boundsOf({ points, size }: Stroke) {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const x = Math.min(...xs) - size
  const y = Math.min(...ys) - size
  return { x, y, width: Math.max(...xs) + size - x, height: Math.max(...ys) + size - y }
}
