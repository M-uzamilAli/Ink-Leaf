import { PAGE_H, PAGE_W } from '../diary/types'

/**
 * The geometry of a sheet of paper being turned.
 * Everything is measured from the top of the spine: x grows to the right, y grows down.
 * `edge` is the point on the paper's outer edge that is being held, `held` is where it has been pulled to.
 */
export type Vec = [number, number]

export interface Fold {
  /** The part of the sheet that has left the page, showing what is underneath. */
  lifted: Vec[]
  /** The part still lying flat. */
  flat: Vec[]
  /** The folded-over part, where it now lies. */
  over: Vec[]
  /** Places the back of the sheet, as a CSS matrix. */
  matrix: [number, number, number, number, number, number]
  /** `over`, measured on the back page itself. */
  overOnBack: Vec[]
  crease: Vec
  /** Direction from the crease towards the held edge's old place, in radians. */
  angle: number
}

const pull = (p: Vec, from: Vec, reach: number): Vec => {
  const dx = p[0] - from[0]
  const dy = p[1] - from[1]
  const far = Math.hypot(dx, dy)
  return far <= reach ? p : [from[0] + (dx * reach) / far, from[1] + (dy * reach) / far]
}

/** Paper can't stretch or tear off the spine, so the held point can only go so far from either end of it. */
export function keepOnSpine(held: Vec, edge: Vec): Vec {
  let p = held
  for (let i = 0; i < 4; i++) {
    p = pull(p, [0, 0], Math.hypot(edge[0], edge[1]))
    p = pull(p, [0, PAGE_H], Math.hypot(edge[0], edge[1] - PAGE_H))
  }
  return p
}

function cut(shape: Vec[], side: (v: Vec) => number): Vec[] {
  const out: Vec[] = []
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length]
    const sa = side(a)
    const sb = side(b)
    if (sa >= 0) out.push(a)
    if (sa >= 0 !== sb >= 0) {
      const t = sa / (sa - sb)
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    }
  })
  return out
}

/** Returns null while the paper lies flat. */
export function foldSheet(held: Vec, edge: Vec): Fold | null {
  const dx = edge[0] - held[0]
  const dy = edge[1] - held[1]
  const far = Math.hypot(dx, dy)
  if (far < 0.5) return null
  const n: Vec = [dx / far, dy / far]
  const crease: Vec = [(edge[0] + held[0]) / 2, (edge[1] + held[1]) / 2]
  const side = (v: Vec) => (v[0] - crease[0]) * n[0] + (v[1] - crease[1]) * n[1]
  const mirror = (v: Vec): Vec => [v[0] - 2 * side(v) * n[0], v[1] - 2 * side(v) * n[1]]

  const x = edge[0] > 0 ? PAGE_W : -PAGE_W
  const sheet: Vec[] = [[0, 0], [x, 0], [x, PAGE_H], [0, PAGE_H]]
  const lifted = cut(sheet, side)

  // The back of a right-hand sheet is the next left page, seen from behind, and the other way round.
  const toBack = (v: Vec): Vec => [edge[0] > 0 ? PAGE_W - v[0] : -v[0], v[1]]
  const place = (u: number, v: number) => mirror([edge[0] > 0 ? PAGE_W - u : -u, v])
  const o = place(0, 0)
  const a = place(1, 0)
  const b = place(0, 1)

  return {
    lifted,
    flat: cut(sheet, (v) => -side(v)),
    over: lifted.map(mirror),
    overOnBack: lifted.map(toBack),
    matrix: [a[0] - o[0], a[1] - o[1], b[0] - o[0], b[1] - o[1], o[0], o[1]],
    crease,
    angle: Math.atan2(n[1], n[0]),
  }
}
