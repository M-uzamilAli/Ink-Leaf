import { memo, useEffect, useId, useState } from 'react'
import { acrossX } from '../diary/place'
import { PAGE_W, type Day, type Photo, type Stroke } from '../diary/types'
import { boundsOf, reachOf } from './ink'
import { InkLine } from './InkLine'
import { PhotoPiece } from './PhotoPiece'
import { VoicePiece } from './VoicePiece'

export interface ThingActions {
  movable: boolean
  /** False while only reading, so captions stay as they are. */
  typing: boolean
  /** One page showing: photos must stay on it. */
  single: boolean
  /** `x` is measured across both pages. */
  onPhoto: (id: string, patch: Partial<Photo>, first: boolean) => void
  /** A photo, or what holds it, was laid down. */
  onDrop: () => void
  onRemove: (id: string) => void
}

/** Where the eraser went, the line lets the paper show. */
const Rubbed = ({ id, stroke }: { id: string; stroke: Stroke }) => {
  const area = boundsOf(stroke)
  return (
    <mask id={id} maskUnits="userSpaceOnUse" {...area}>
      <rect {...area} fill="#fff" />
      {stroke.rubs!.map((path, i) => (
        <polyline key={i} points={path.map(([x, y]) => `${x},${y}`).join(' ')} fill="none" stroke="#000" strokeWidth={reachOf(path) * 2} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </mask>
  )
}

const InkStroke = memo(({ stroke, shift }: { stroke: Stroke; shift: number }) => {
  const id = `rubbed-${useId().replace(/\W/g, '')}`
  const line = (
    <g transform={shift ? `translate(${shift})` : undefined} mask={stroke.rubs && `url(#${id})`}>
      <InkLine stroke={stroke} />
    </g>
  )
  if (!stroke.rubs) return line
  return (
    <>
      <Rubbed id={id} stroke={stroke} />
      {line}
    </>
  )
})

/**
 * Photos and drawings for two facing pages, on one surface over both, so nothing stops at the spine.
 * `page` is the page whose left edge lines up with the container.
 */
export const Things = memo(function Things({ day, page, actions }: { day: Day; page: number; actions?: ThingActions }) {
  const [selected, setSelected] = useState<string | null>(null)
  const left = page & ~1
  const pair = [left, left + 1].filter((i) => day.pages[i])

  useEffect(() => {
    if (!selected) return
    const away = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.photo, .decor')) setSelected(null)
    }
    window.addEventListener('pointerdown', away)
    return () => window.removeEventListener('pointerdown', away)
  }, [selected])

  const bounds: [number, number] = actions?.single ? [(page % 2) * PAGE_W + 20, (page % 2) * PAGE_W + PAGE_W - 20] : [20, 2 * PAGE_W - 20]

  return (
    <div className="things" style={{ left: -(page % 2) * PAGE_W }}>
      {pair.flatMap((i) =>
        day.pages[i].photos.map((photo) => {
          const Piece = photo.voice ? VoicePiece : PhotoPiece
          return (
            <Piece
              key={photo.id}
              photo={photo}
              x={acrossX(i, photo.x)}
              bounds={bounds}
              readOnly={!actions}
              movable={!!actions?.movable}
              typing={!!actions?.typing}
              selected={selected === photo.id}
              onSelect={(on) => setSelected(on ? photo.id : null)}
              onChange={(patch, first) => actions?.onPhoto(photo.id, patch, first)}
              onDrop={() => actions?.onDrop()}
              onRemove={() => actions?.onRemove(photo.id)}
            />
          )
        }),
      )}
      <svg className="ink" viewBox="0 0 1080 660" aria-hidden="true">
        {pair.flatMap((i) => day.pages[i].strokes.map((s) => <InkStroke key={s.id} stroke={s} shift={acrossX(i, 0)} />))}
      </svg>
    </div>
  )
})
