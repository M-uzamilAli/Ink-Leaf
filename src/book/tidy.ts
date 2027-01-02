import type { Point, Stroke } from '../diary/types'
import { byHand, far, shapePoints, type Spot } from './shapes'

/** Smaller than this it is more likely a letter than a shape. */
const LEAST = 36

/** The same path as evenly spaced spots, so slow parts of the hand don't count for more. */
function evenly(points: Spot[], count: number): Spot[] {
  const ends = [0]
  points.slice(1).forEach((p, i) => ends.push(ends[i] + far(points[i], p)))
  const length = ends.at(-1)!
  let i = 1
  return Array.from({ length: count + 1 }, (_, k) => {
    const go = (length * k) / count
    while (i < points.length - 1 && ends[i] < go) i++
    const [a, b] = [points[i - 1], points[i]]
    const t = ends[i] === ends[i - 1] ? 0 : (go - ends[i - 1]) / (ends[i] - ends[i - 1])
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  })
}

function fromEdge(p: Spot, a: Spot, b: Spot) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
  return far(p, [a[0] + t * dx, a[1] + t * dy])
}

/** How sharply the path turns at `b`, in radians. 0 is straight on. */
function bend(a: Spot, b: Spot, c: Spot) {
  const turn = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])
  return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))
}

/** Only the spots the path can't do without, when it may stray by `loose`. */
function bare(path: Spot[], loose: number): Spot[] {
  const [a, b] = [path[0], path.at(-1)!]
  let most = 0
  let at = 0
  path.forEach((p, i) => {
    const off = fromEdge(p, a, b)
    if (off > most) [most, at] = [off, i]
  })
  return most <= loose ? [a, b] : [...bare(path.slice(0, at + 1), loose).slice(0, -1), ...bare(path.slice(at), loose)]
}

const SLIGHT = 0.45
/** Start, real corners, end. */
const openCorners = (path: Spot[], loose: number) => {
  const all = bare(path, loose)
  return all.filter((p, i) => !i || i === all.length - 1 || bend(all[i - 1], p, all[i + 1]) > SLIGHT)
}

/** Edges that are almost level or upright become exactly so. */
function settle(corners: Spot[], closed: boolean, within: number): Spot[] {
  const out = corners.map(([x, y]): [number, number] => [x, y])
  for (let i = 0; i < (closed ? out.length : out.length - 1); i++) {
    const [a, b] = [out[i], out[(i + 1) % out.length]]
    const [dx, dy] = [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]
    if (Math.atan2(dy, dx) < within) a[1] = b[1] = (a[1] + b[1]) / 2
    else if (Math.atan2(dx, dy) < within) a[0] = b[0] = (a[0] + b[0]) / 2
  }
  return out
}

/** True when `a` and `b` lie behind the tip, one on each side of the shaft, as the head of an arrow does. */
function isHead(tail: Spot, tip: Spot, a: Spot, b: Spot) {
  const shaft = far(tail, tip)
  const side = (p: Spot) => {
    const [bx, by, px, py] = [tail[0] - tip[0], tail[1] - tip[1], p[0] - tip[0], p[1] - tip[1]]
    return Math.atan2(bx * py - by * px, bx * px + by * py)
  }
  const [l, r] = [side(a), side(b)]
  const fits = (by: number, p: Spot) => Math.abs(by) > 0.15 && Math.abs(by) < 1.4 && far(p, tip) < shaft * 0.65
  return l * r < 0 && fits(l, a) && fits(r, b)
}

/** A line, arrow, circle, triangle or box that was drawn in one go, made neat. Null when it is none of these. */
export function tidy(points: Point[], size: number): Point[] | null {
  const spots = points.filter((p, i) => !i || far(p, points[i - 1]) > 0)
  if (spots.length < 2) return null
  let path = evenly(spots, 96)
  const [xs, ys] = [path.map((p) => p[0]), path.map((p) => p[1])]
  const across = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  if (across < LEAST) return null
  const length = (p: Spot[]) => p.slice(1).reduce((sum, q, i) => sum + far(p[i], q), 0)
  const [start, end] = [path[0], path.at(-1)!]

  if (far(start, end) > length(path) * 0.9 && path.every((p) => fromEdge(p, start, end) < Math.max(3, far(start, end) * 0.06))) {
    const [a, b] = settle([start, end], false, 0.09)
    return shapePoints('line', a, b, size)
  }

  const [tail, tip, ...head] = openCorners(path, across * 0.045)
  const back = head.length === 3 && far(head[1], tip) < Math.max(8, far(head[0], tip) * 0.5)
  if ((head.length === 2 || back) && isHead(tail, tip, head[0], head.at(-1)!)) {
    const [a, b] = settle([tail, tip], false, 0.09)
    return shapePoints('arrow', a, b, size)
  }

  // The rest must close. Ends that run past each other are cut off where they meet.
  let [from, to, gap] = [0, 96, Infinity]
  for (let i = 0; i < 20; i++)
    for (let j = 77; j <= 96; j++) {
      const d = far(path[i], path[j])
      if (d < gap) [from, to, gap] = [i, j, d]
    }
  if (gap > across * 0.22) return null
  path = evenly([...path.slice(from, to + 1), path[from]], 96)

  const [left, right] = [Math.min(...path.map((p) => p[0])), Math.max(...path.map((p) => p[0]))]
  const [top, bottom] = [Math.min(...path.map((p) => p[1])), Math.max(...path.map((p) => p[1]))]
  const [cx, cy, w, h] = [(left + right) / 2, (top + bottom) / 2, right - left, bottom - top]
  const mean = (off: (p: Spot) => number) => path.reduce((sum, p) => sum + off(p), 0) / path.length
  const fromRound = w && h ? (mean(([x, y]) => Math.abs(Math.hypot((x - cx) / (w / 2), (y - cy) / (h / 2)) - 1)) * Math.min(w, h)) / 2 : Infinity

  // Begins at the spot furthest out, which is a corner if there are any.
  const out = path.reduce((best, p, i) => (far(p, [cx, cy]) > far(path[best], [cx, cy]) ? i : best), 0)
  const loop = [...path.slice(out, -1), ...path.slice(0, out + 1)]
  const half = loop.reduce((best, p, i) => (far(p, loop[0]) > far(loop[best], loop[0]) ? i : best), 0)
  const loose = across * 0.07
  let corners = [...bare(loop.slice(0, half + 1), loose).slice(0, -1), ...bare(loop.slice(half), loose).slice(0, -1)]
  corners = corners.filter((p, i) => far(p, corners[(i + 1) % corners.length]) > across * 0.12)
  corners = corners.filter((p, i) => bend(corners.at(i - 1)!, p, corners[(i + 1) % corners.length]) > SLIGHT)
  const fromEdges = corners.length === 3 || corners.length === 4 ? mean((p) => Math.min(...corners.map((c, i) => fromEdge(p, c, corners[(i + 1) % corners.length])))) : Infinity

  // Going round twice is a scribble, not a shape.
  if (Math.min(fromRound, fromEdges) > across * 0.04 || length(path) > (w + h) * 2.3) return null
  if (fromEdges < fromRound) {
    const neat = settle(corners, true, 0.22)
    return byHand([...neat, neat[0]])
  }
  const even = Math.min(w, h) / Math.max(w, h) > 0.82
  const [rx, ry] = even ? [(w + h) / 4, (w + h) / 4] : [w / 2, h / 2]
  return shapePoints('circle', [cx - rx, cy - ry], [cx + rx, cy + ry], size)
}

/** The head of an arrow, drawn on its own at either end of a straight line. Gives back the whole arrow. */
export function headOn(line: Stroke | undefined, points: Point[]): Point[] | null {
  if (!line?.ruled || line.rubs || line.points.length < 2 || line.points.some((p, i) => i && !p[2])) return null
  const [a, b] = [line.points[0], line.points.at(-1)!]
  if (line.points.some((p) => fromEdge(p, a, b) > 3)) return null
  const spots = points.filter((p, i) => !i || far(p, points[i - 1]) > 0)
  if (spots.length < 3) return null
  const path = evenly(spots, 48)
  const corners = openCorners(path, far(path[0], path[24]) * 0.2)
  if (corners.length !== 3) return null
  const [l, tip, r] = corners
  const [tail, end] = far(tip, a) < far(tip, b) ? [b, a] : [a, b]
  return far(tip, end) < Math.max(14, far(a, b) * 0.15) && isHead(tail, end, l, r) ? shapePoints('arrow', tail, end, line.size) : null
}
