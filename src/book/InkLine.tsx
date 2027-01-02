import { useMemo } from 'react'
import type { Stroke } from '../diary/types'
import { evenLines, inkPath } from './ink'

/** One drawn line or shape. `drawing` while the pen is still down. */
export function InkLine({ stroke, drawing = false }: { stroke: Omit<Stroke, 'id'>; drawing?: boolean }) {
  // Worked out again only when the line itself changes, not on every move of the eraser.
  const { points, size, pressed, dash, ruled, ink } = stroke
  const even = useMemo(() => evenLines({ points, size, pressed, dash, ruled }), [points, size, pressed, dash, ruled])
  const d = useMemo(() => (even ? '' : inkPath({ points, size, pressed }, !drawing)), [even, points, size, pressed, drawing])
  if (!even) return <path className={`ink-${ink}`} d={d} />
  return even.map((part, i) => <path key={i} className={`ink-${ink} even`} d={part.d} strokeWidth={size} strokeDasharray={part.gaps} />)
}
