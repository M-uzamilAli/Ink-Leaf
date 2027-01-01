import { useImperativeHandle, useRef, type ReactNode, type Ref } from 'react'
import { PAGE_W } from '../diary/types'
import { foldSheet, type Vec } from './fold'

export interface LeafHandle {
  paint: (held: Vec, edge: Vec) => void
}

interface Props {
  ref: Ref<LeafHandle>
  /** 1 when the sheet lies on the right of the spine, -1 on the left. */
  side: 1 | -1
  /** What shows through once the sheet lifts. */
  under?: ReactNode
  /** The sheet's own face, only needed when it comes in from outside the page. */
  front?: ReactNode
  /** The other side of the paper. */
  back: ReactNode
}

const shape = (points: Vec[], shift = 0) =>
  points.length > 2 ? `polygon(${points.map(([x, y]) => `${(x - shift).toFixed(2)}px ${y.toFixed(2)}px`).join(',')})` : 'polygon(0 0)'

/** The sheet of paper in motion. It is repainted directly on every frame, without going through React. */
export function Leaf({ ref, side, under, front, back }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const underRef = useRef<HTMLDivElement>(null)
  const frontRef = useRef<HTMLDivElement>(null)
  const backRef = useRef<HTMLDivElement>(null)
  const castRef = useRef<HTMLDivElement>(null)
  const bendRef = useRef<HTMLDivElement>(null)
  const home = side === 1 ? 0 : -PAGE_W

  useImperativeHandle(ref, () => ({
    paint(held, edge) {
      const fold = foldSheet(held, edge)
      root.current!.style.visibility = fold || front ? 'visible' : 'hidden'
      if (!fold) {
        if (frontRef.current) frontRef.current.style.clipPath = 'none'
        for (const r of [backRef, castRef, bendRef]) r.current!.style.visibility = 'hidden'
        return
      }
      for (const r of [backRef, castRef, bendRef]) r.current!.style.visibility = 'inherit'
      if (underRef.current) underRef.current.style.clipPath = shape(fold.lifted, home)
      if (frontRef.current) frontRef.current.style.clipPath = shape(fold.flat, home)
      const b = backRef.current!.style
      b.transform = `matrix(${fold.matrix.map((n) => n.toFixed(5)).join(',')})`
      b.clipPath = shape(fold.overOnBack)

      // Light falls across the bend, and fades out as the paper settles flat on the other side.
      const turned = Math.min(1, Math.abs(edge[0] - held[0]) / (2 * PAGE_W))
      const depth = Math.min(1, 3.2 * (1 - turned)) * Math.min(1, turned * 14)
      const spread = Math.min(110, Math.hypot(edge[0] - held[0], edge[1] - held[1]) / 2)
      const strip = (el: HTMLDivElement, clip: Vec[], angle: number) => {
        el.style.clipPath = shape(clip)
        const s = (el.firstElementChild as HTMLElement).style
        s.width = `${spread}px`
        s.opacity = String(depth)
        s.transform = `translate(${fold.crease[0]}px, ${fold.crease[1]}px) rotate(${angle}rad)`
      }
      strip(castRef.current!, front ? [] : fold.lifted, fold.angle)
      strip(bendRef.current!, fold.over, fold.angle + Math.PI)
    },
  }))

  return (
    <div className="leaf" ref={root} aria-hidden="true" inert>
      {under ? (
        <div className="sheet-face" ref={underRef} style={{ left: home }}>
          {under}
        </div>
      ) : null}
      {front ? (
        <div className="sheet-face" ref={frontRef} style={{ left: home }}>
          {front}
        </div>
      ) : null}
      <div className="shade cast" ref={castRef}>
        <i />
      </div>
      <div className="lifted-paper">
        <div className="sheet-face" ref={backRef}>
          {back}
        </div>
      </div>
      <div className="shade bend" ref={bendRef}>
        <i />
      </div>
    </div>
  )
}
