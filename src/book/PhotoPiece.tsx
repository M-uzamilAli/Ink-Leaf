import { Trash2, RotateCw } from 'lucide-react'
import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { PAGE_H, PAGE_W, type Photo } from '../diary/types'
import { usePhotoUrl } from './photos'

interface Props {
  photo: Photo
  selected: boolean
  /** False while drawing, so the pen can go over the photo. */
  movable: boolean
  readOnly: boolean
  onSelect: () => void
  /** `first` marks the start of a gesture, so undo steps back over the whole move. */
  onChange: (patch: Partial<Photo>, first: boolean) => void
  onRemove: () => void
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

export function PhotoPiece({ photo, selected, movable, readOnly, onSelect, onChange, onRemove }: Props) {
  const url = usePhotoUrl(photo.blobId)
  const gesture = useRef<((x: number, y: number) => Partial<Photo>) | null>(null)
  const moved = useRef(false)

  const toPage = (e: PointerEvent) => {
    const page = (e.currentTarget as HTMLElement).closest('.page')!.getBoundingClientRect()
    const scale = page.width / PAGE_W
    return [(e.clientX - page.left) / scale, (e.clientY - page.top) / scale] as const
  }

  const begin = (e: PointerEvent<HTMLElement>, make: (x: number, y: number) => typeof gesture.current) => {
    if (e.button !== 0) return
    e.stopPropagation()
    onSelect()
    e.currentTarget.setPointerCapture(e.pointerId)
    gesture.current = make(...toPage(e))
    moved.current = false
  }

  const startMove = (e: PointerEvent<HTMLElement>) =>
    begin(e, (sx, sy) => (x, y) => ({
      x: clamp(photo.x + x - sx, 20, PAGE_W - 20),
      y: clamp(photo.y + y - sy, 20, PAGE_H - 20),
    }))

  // One corner handle both resizes (distance from centre) and tilts (angle around it).
  const startTurn = (e: PointerEvent<HTMLElement>) =>
    begin(e, (sx, sy) => {
      const reach = Math.hypot(sx - photo.x, sy - photo.y)
      const angle = Math.atan2(sy - photo.y, sx - photo.x)
      return (x, y) => ({
        width: clamp((photo.width * Math.hypot(x - photo.x, y - photo.y)) / reach, 90, 480),
        tilt: photo.tilt + ((Math.atan2(y - photo.y, x - photo.x) - angle) * 180) / Math.PI,
      })
    })

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    if (!gesture.current) return
    onChange(gesture.current(...toPage(e)), !moved.current)
    moved.current = true
  }
  const end = () => {
    gesture.current = null
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 20 : 5
    const patch: Record<string, Partial<Photo>> = {
      ArrowLeft: { x: clamp(photo.x - step, 20, PAGE_W - 20) },
      ArrowRight: { x: clamp(photo.x + step, 20, PAGE_W - 20) },
      ArrowUp: { y: clamp(photo.y - step, 20, PAGE_H - 20) },
      ArrowDown: { y: clamp(photo.y + step, 20, PAGE_H - 20) },
      '+': { width: clamp(photo.width + 10, 90, 480) },
      '=': { width: clamp(photo.width + 10, 90, 480) },
      '-': { width: clamp(photo.width - 10, 90, 480) },
      '[': { tilt: photo.tilt - 2 },
      ']': { tilt: photo.tilt + 2 },
    }
    if (e.key === 'Delete' || e.key === 'Backspace') onRemove()
    else if (patch[e.key]) onChange(patch[e.key], !e.repeat)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const drag = { onPointerMove, onPointerUp: end, onPointerCancel: end }

  return (
    <figure
      className={`photo${selected ? ' is-selected' : ''}`}
      style={{
        left: photo.x,
        top: photo.y,
        width: photo.width,
        transform: `translate(-50%, -50%) rotate(${photo.tilt}deg)`,
        pointerEvents: movable ? 'auto' : 'none',
      }}
    >
      <span className="tape" aria-hidden="true" />
      <div
        className="photo-grip"
        style={{ aspectRatio: String(1 / photo.ratio) }}
        role={readOnly ? undefined : 'button'}
        tabIndex={readOnly || !movable ? -1 : 0}
        aria-label={`Photo${photo.caption ? `: ${photo.caption}` : ''}. Arrow keys move it, plus and minus resize it, square brackets tilt it, Delete removes it.`}
        onFocus={onSelect}
        onKeyDown={onKeyDown}
        onPointerDown={startMove}
        {...drag}
      >
        {url ? <img src={url} alt={photo.caption || 'Photo on this page'} draggable={false} /> : null}
        {url === null ? <span className="photo-missing">This picture is missing</span> : null}
      </div>
      <input
        className="caption"
        value={photo.caption}
        maxLength={40}
        readOnly={readOnly}
        tabIndex={readOnly || !movable ? -1 : 0}
        aria-label="Photo caption"
        placeholder={selected ? 'write a caption' : ''}
        onFocus={onSelect}
        onChange={(e) => onChange({ caption: e.target.value }, false)}
      />
      {selected && movable ? (
        <>
          <button className="photo-tool remove" aria-label="Remove photo" title="Remove photo" onClick={onRemove}>
            <Trash2 aria-hidden="true" />
          </button>
          <span className="photo-tool turn" title="Drag to resize and tilt" onPointerDown={startTurn} {...drag}>
            <RotateCw aria-hidden="true" />
          </span>
        </>
      ) : null}
    </figure>
  )
}
