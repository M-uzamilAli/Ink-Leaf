import { useId, useLayoutEffect, useRef } from 'react'
import { PAGE_H } from '../diary/types'
import { clothAt, FOLDS, LASTS, TAIL, type Cloth as Shape } from './sway'
import { calm } from './useTurn'

/** Room on both sides for the ribbon to swing. */
const SWING = 30
const WIDE = 94

interface Props {
  /** The part on the page, or the tip that hangs out below it. Both move as one. */
  part: 'page' | 'tail'
  lies: boolean
  /** Where the right-hand page starts. */
  left: number
}

/** The ribbon itself. It drops into place when it is put there, and is drawn out when it is taken away. */
export function Cloth({ part, lies, left }: Props) {
  const id = useId()
  const svg = useRef<SVGSVGElement>(null)
  const lay = useRef(lies)
  const [top, height] = part === 'page' ? [0, PAGE_H] : [PAGE_H, TAIL]

  useLayoutEffect(() => {
    const el = svg.current!
    const [shadow, cloth, light] = el.querySelectorAll('path')
    const stops = el.querySelectorAll(`[id="${id}folds"] stop`)
    const paint = (shape: Shape | null) => {
      for (const p of [shadow, cloth, light]) p.setAttribute('d', shape?.outline ?? '')
      if (!shape) return
      shadow.setAttribute('transform', `translate(${1 + 5 * shape.lifted} ${1 + 6 * shape.lifted})`)
      shape.folds.forEach((dark, i) => stops[i].setAttribute('stop-opacity', dark.toFixed(3)))
    }
    const move = lies ? 'lay' : 'pull'
    const still = lay.current === lies
    lay.current = lies
    if (still || calm()) return paint(lies ? clothAt(LASTS.lay, 'lay') : null)
    let began = 0
    let frame = requestAnimationFrame(function step(now) {
      began ||= now
      const t = (now - began) / 1000
      paint(clothAt(Math.min(t, LASTS[move]), move))
      if (t < LASTS[move]) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [id, lies])

  return (
    <svg ref={svg} className={`cloth is-${part}`} style={{ left: left - SWING, width: WIDE, height }} viewBox={`${-SWING} ${top} ${WIDE} ${height}`} aria-hidden="true">
      <linearGradient id={`${id}folds`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={PAGE_H + TAIL}>
        {Array.from({ length: FOLDS }, (_, i) => (
          <stop key={i} offset={i / (FOLDS - 1)} stopColor="#2a0a08" />
        ))}
      </linearGradient>
      <path className="cloth-shadow" />
      <path className="cloth-dye" />
      <path fill={`url(#${id}folds)`} />
    </svg>
  )
}
