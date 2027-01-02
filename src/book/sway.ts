import { PAGE_H } from '../diary/types'

/** How far the tip hangs out below the page. */
export const TAIL = 42
const LENGTH = PAGE_H + TAIL
const WIDTH = 18
/** Where the middle of the ribbon lies, measured from the spine. */
const MIDDLE = 17
/** How deep the tip is cut. */
const NOTCH = 9
const PARTS = 36

/** Seconds the ribbon takes to drop, and then to come to rest. */
const DROP = 0.5
const REST = 1.5
/** Seconds it takes to be drawn out again. */
const PULL = 0.55
export const LASTS = { lay: REST, pull: PULL }

/** Points down the ribbon at which its light is worked out. */
export const FOLDS = 12

export interface Cloth {
  outline: string
  /** How dark each fold is, from the top of the ribbon to its tip. */
  folds: number[]
  /** How far it is off the paper, 0 to 1. */
  lifted: number
}

/** The ribbon as it hangs at one moment, `t` seconds into being laid down or drawn out. */
export function clothAt(t: number, move: keyof typeof LASTS): Cloth | null {
  const laying = move === 'lay'
  const u = Math.min(1, t / (laying ? DROP : PULL))
  // It falls faster and faster, as anything let go does. Drawn out, it starts slowly and then slips free.
  const length = LENGTH * (laying ? u ** 1.8 : 1 - u ** 2.2)
  if (length < NOTCH) return null
  // Cloth swings on after it lands, less and less, and is quite still at the end.
  const lifted = laying ? Math.exp(-1.5 * t) * (1 - Math.min(1, t / REST)) : 0.6 * Math.sin((Math.PI / 2) * Math.min(1, u * 1.6))

  const left: string[] = []
  const right: string[] = []
  const point = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`
  /** It is held at the top, so the loose end swings widest. */
  const middleAt = (s: number) => MIDDLE + lifted * 26 * s ** 0.9 * Math.sin(2 * Math.PI * (1.3 * s - 1.9 * t) + 0.6)
  /** Turned partly on its edge it looks narrower. */
  const turnAt = (s: number) => lifted * s ** 0.6 * Math.sin(2 * Math.PI * (1.7 * s - 1.5 * t))
  for (let i = 0; i <= PARTS; i++) {
    const s = (i / PARTS) * (length / LENGTH)
    const half = (WIDTH / 2) * (1 - 0.72 * Math.max(0, turnAt(s)))
    left.push(point(middleAt(s) - half, s * LENGTH))
    right.push(point(middleAt(s) + half, s * LENGTH))
  }
  const tip = length / LENGTH
  const outline = `M${left.join('L')}L${point(middleAt(tip), length - NOTCH)}L${right.reverse().join('L')}Z`
  const folds = Array.from({ length: FOLDS }, (_, i) => {
    const s = (i / (FOLDS - 1)) * tip
    // Even at rest a ribbon is never perfectly flat.
    return Math.min(0.5, 0.05 + 0.04 * Math.sin(9 * s + 1) + 0.42 * Math.abs(turnAt(s)))
  })
  return { outline, folds, lifted }
}
