import type { Point, Shape } from '../diary/types'

export type Spot = readonly [number, number, ...number[]]

const round = (v: number) => Math.round(v * 10) / 10
export const far = (a: Spot, b: Spot) => Math.hypot(b[0] - a[0], b[1] - a[1])

/** Evenly spaced points along a path, with how far along each one is. Corners are kept. */
function walk(path: Spot[], gap: number) {
  const out: { x: number; y: number; at: number; dx: number; dy: number }[] = []
  let at = 0
  path.slice(1).forEach((b, i) => {
    const a = path[i]
    const length = far(a, b)
    if (!length) return
    const steps = Math.max(1, Math.round(length / gap))
    const [dx, dy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
    for (let k = out.length ? 1 : 0; k <= steps; k++) {
      const go = (length * k) / steps
      out.push({ x: a[0] + dx * go, y: a[1] + dy * go, at: at + go, dx, dy })
    }
    at += length
  })
  return { spots: out, length: at }
}

/** No hand draws perfectly straight. The line strays by less than its own width, and closes where it began. */
export function byHand(path: Spot[]): Point[] {
  const { spots, length } = walk(path, 6)
  const stray = Math.min(1, length / 160)
  const slow = (2 * Math.PI * Math.max(1, Math.round(length / 210))) / length
  const quick = (2 * Math.PI * (2 * Math.round(length / 190) + 1)) / length
  return spots.map(({ x, y, at }) => [
    round(x + stray * (Math.sin(slow * at) + 0.5 * Math.sin(quick * at))),
    round(y + stray * (Math.sin(quick * at) * 0.7 - 0.8 * Math.sin(slow * at))),
    0.5,
  ])
}

/** Corners of each shape inside a box one wide and one high. */
const turn = (i: number, of: number) => (2 * Math.PI * i) / of - Math.PI / 2
const fitted = (spots: Spot[]): Spot[] => {
  const xs = spots.map((p) => p[0])
  const ys = spots.map((p) => p[1])
  const [left, top] = [Math.min(...xs), Math.min(...ys)]
  const [w, h] = [Math.max(...xs) - left, Math.max(...ys) - top]
  return spots.map(([x, y]) => [(x - left) / w, (y - top) / h])
}
const around = (of: number, spot: (i: number) => Spot) => fitted(Array.from({ length: of + 1 }, (_, i) => spot(i)))
const BOXED: Record<Exclude<Shape, 'free' | 'line' | 'arrow'>, Spot[]> = {
  box: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]],
  circle: around(72, (i) => [Math.cos(turn(i, 72)), Math.sin(turn(i, 72))]),
  triangle: [[0.5, 0], [1, 1], [0, 1], [0.5, 0]],
  star: around(10, (i) => [Math.cos(turn(i, 10)) * (i % 2 ? 0.45 : 1), Math.sin(turn(i, 10)) * (i % 2 ? 0.45 : 1)]),
  heart: around(72, (i) => {
    const t = (2 * Math.PI * i) / 72
    return [16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]
  }),
}

/**
 * A shape pulled out from `a` to `b`. `even` keeps boxes square and lines at tidy angles.
 * A point with no pressure means the pen was lifted to get there.
 */
export function shapePoints(shape: Exclude<Shape, 'free'>, a: Spot, b: Spot, size: number, even = false): Point[] {
  let [w, h] = [b[0] - a[0], b[1] - a[1]]
  if (shape === 'line' || shape === 'arrow') {
    const length = Math.hypot(w, h)
    if (!length) return []
    let angle = Math.atan2(h, w)
    if (even) angle = (Math.round(angle / (Math.PI / 12)) * Math.PI) / 12
    const tip: Spot = [a[0] + length * Math.cos(angle), a[1] + length * Math.sin(angle)]
    const shaft = byHand([a, tip])
    if (shape === 'line') return shaft
    const head = Math.min(length * 0.6, 10 + size * 2.5)
    const side = (by: number): [number, number] => [round(tip[0] - head * Math.cos(angle + by)), round(tip[1] - head * Math.sin(angle + by))]
    return [...shaft, [...side(0.5), 0], [round(tip[0]), round(tip[1]), 0.5], [...side(-0.5), 0.5]]
  }
  if (!w || !h) return []
  if (even) {
    const side = Math.max(Math.abs(w), Math.abs(h))
    w = Math.sign(w) * side
    h = Math.sign(h) * side
  }
  // Hearts and stars stay upright whichever way they are pulled.
  const [left, top] = [Math.min(a[0], a[0] + w), Math.min(a[1], a[1] + h)]
  return byHand(BOXED[shape].map(([x, y]): Spot => [left + x * Math.abs(w), top + y * Math.abs(h)]))
}

/** Makes a line wave from side to side. Parts after a lift of the pen, such as an arrow's head, stay as they are. */
export function wavy(points: Point[], size: number): Point[] {
  const lift = points.findIndex((p, i) => i > 0 && !p[2])
  const main = lift < 0 ? points : points.slice(0, lift)
  const wide = 14 + size * 2.5
  const { spots, length } = walk(main.map(([x, y]): Spot => [x, y]), wide / 12)
  if (length < wide) return points
  const wave = (2 * Math.PI * Math.round(length / wide)) / length
  return [
    ...spots.map(({ x, y, at, dx, dy }): Point => {
      // Calm at both ends, so the line starts and stops where the pen did.
      const out = (2 + size * 0.5) * Math.min(1, (2 * at) / wide, (2 * (length - at)) / wide) * Math.sin(wave * at)
      return [round(x - dy * out), round(y + dx * out), 0.5]
    }),
    ...(lift < 0 ? [] : points.slice(lift)),
  ]
}
