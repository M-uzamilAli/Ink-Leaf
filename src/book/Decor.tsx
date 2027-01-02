import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { Edge, Hold, Photo, Tint } from '../diary/types'

const HOLDS: { key: Hold; name: string }[] = [
  { key: 'tape', name: 'One tape' },
  { key: 'tapes', name: 'Tape on both corners' },
  { key: 'corners', name: 'Photo corners' },
  { key: 'pin', name: 'Pin' },
  { key: 'clip', name: 'Paper clip' },
  { key: 'none', name: 'Nothing holding it' },
]
const EDGES: { key: Edge; name: string }[] = [
  { key: 'print', name: 'White border' },
  { key: 'stitch', name: 'Dotted stitching' },
  { key: 'stamp', name: 'Postage stamp' },
  { key: 'torn', name: 'Torn paper' },
  { key: 'bare', name: 'No border' },
]
const TINTS: { key: Tint; name: string }[] = [
  { key: 'desk', name: 'Plain' },
  { key: 'red', name: 'Red stripes' },
  { key: 'gold', name: 'Yellow dots' },
  { key: 'leaf', name: 'Green checks' },
  { key: 'blue', name: 'Blue lines' },
  { key: 'kraft', name: 'Brown paper' },
]

export const nextTint = (tint: Tint = 'desk') => TINTS[(TINTS.findIndex((t) => t.key === tint) + 1) % TINTS.length].key

/** What keeps the photo on the page. */
export function Held({ hold = 'tape', tint = 'desk', fresh = false }: { hold?: Hold; tint?: Tint; fresh?: boolean }) {
  return (
    <span className={`held hold-${hold} tint-${tint}${fresh ? ' is-fresh' : ''}`} aria-hidden="true">
      {hold === 'tape' ? <i className="tape" /> : null}
      {hold === 'tapes' ? (
        <>
          <i className="tape at-left" />
          <i className="tape at-right" />
        </>
      ) : null}
      {hold === 'corners' ? <i className="photo-corners" /> : null}
      {hold === 'pin' ? <i className="pin" /> : null}
      {hold === 'clip' ? (
        <svg className="clip" viewBox="0 0 20 48">
          <path d="M6 14v21a4 4 0 0 0 8 0V9a6 6 0 0 0-12 0v28a8 8 0 0 0 16 0V14" />
        </svg>
      ) : null}
    </span>
  )
}

/** The paper the photo is printed on. */
export const Print = ({ edge = 'print' }: { edge?: Edge }) => <span className={`print edge-${edge}`} aria-hidden="true" />

interface Props {
  photo: Photo
  figure: RefObject<HTMLElement | null>
  onPick: (patch: Pick<Photo, 'hold' | 'edge' | 'tint'>) => void
  onClose: () => void
}

/** The choices beside a photo. Each one is a tiny photo wearing it. */
export function DecorPanel({ photo, figure, onPick, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const [spot, setSpot] = useState<CSSProperties>({ visibility: 'hidden' })
  const { hold = 'tape', edge = 'print', tint = 'desk' } = photo
  const tinted = hold !== 'none' && hold !== 'clip'

  useLayoutEffect(() => {
    const place = () => {
      const box = figure.current!.getBoundingClientRect()
      const { offsetWidth: w, offsetHeight: h } = panel.current!
      // Clear of the round buttons on the photo's corners.
      const gap = 28
      const within = (v: number, size: number, room: number) => Math.max(8, Math.min(room - size - 8, v))
      const beside = box.right + gap + w < innerWidth ? box.right + gap : box.left - gap - w > 0 ? box.left - gap - w : null
      if (beside !== null) return setSpot({ left: beside, top: within((box.top + box.bottom - h) / 2, h, innerHeight) })
      const below = box.bottom + gap
      setSpot({ left: within((box.left + box.right - w) / 2, w, innerWidth), top: within(below + h < innerHeight ? below : box.top - gap - h, h, innerHeight) })
    }
    place()
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  }, [figure, photo.x, photo.y, photo.width, photo.tilt, tinted])

  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    addEventListener('keydown', escape, true)
    return () => removeEventListener('keydown', escape, true)
  }, [onClose])

  return createPortal(
    <div
      ref={panel}
      className="decor"
      role="group"
      aria-label="Decorate the photo"
      style={spot}
      // The page underneath must not take these presses as its own.
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => {
        e.stopPropagation()
        e.preventDefault()
      }}
    >
      <div className="pen-row" role="group" aria-label="Held by">
        {HOLDS.map(({ key, name }) => (
          <button key={key} aria-label={name} title={name} aria-pressed={hold === key} onClick={() => onPick({ hold: key })}>
            <span className="mini">
              <Print />
              <b />
              <Held hold={key} tint={tint} />
            </span>
          </button>
        ))}
      </div>
      <div className="pen-row" role="group" aria-label="Edge">
        {EDGES.map(({ key, name }) => (
          <button key={key} aria-label={name} title={name} aria-pressed={edge === key} onClick={() => onPick({ edge: key })}>
            <span className="mini">
              <Print edge={key} />
              <b />
            </span>
          </button>
        ))}
      </div>
      {tinted ? (
        <div className="pen-row" role="group" aria-label="Colour">
          {TINTS.map(({ key, name }) => (
            <button key={key} aria-label={name} title={name} aria-pressed={tint === key} onClick={() => onPick({ tint: key })}>
              <span className={`held hold-${hold} tint-${key} swatch`}>
                <i className="tape" />
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>,
    document.body,
  )
}
