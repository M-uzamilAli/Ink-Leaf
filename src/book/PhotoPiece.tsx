import { Trash2, RotateCw } from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { PAGE_H, PAGE_W, type Photo } from '../diary/types'
import { usePhotoUrl } from './photos'

interface Props {
  photo: Photo
  /** Centre of the photo, measured across both pages. */
  x: number
  /** How far left and right the centre may go. */
  bounds: [number, number]
  selected: boolean
  /** False while drawing, so the pen can go over the photo. */
  movable: boolean
  readOnly: boolean
  onSelect: () => void
  /** `first` marks the start of a gesture, so undo steps back over the whole move. */
  onChange: (patch: Partial<Photo>, first: boolean) => void
  /** The photo was carried and has now been let go. */
  onDrop: () => void
  onRemove: () => void
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

export function PhotoPiece({ photo, x, bounds, selected, movable, readOnly, onSelect, onChange, onDrop, onRemove }: Props) {
  const url = usePhotoUrl(photo.blobId)
  const figure = useRef<HTMLElement>(null)
  const [held, setHeld] = useState(false)
  /** While carried, a photo swings away from the direction it is pulled in. */
  const [sway, setSway] = useState(0)
  const send = useRef(onChange)
  send.current = onChange

  const acrossBook = (e: { clientX: number; clientY: number }) => {
    const box = figure.current!.closest('.things')!.getBoundingClientRect()
    const scale = box.width / (2 * PAGE_W)
    return [(e.clientX - box.left) / scale, (e.clientY - box.top) / scale] as const
  }

  const begin = (e: PointerEvent, make: (px: number, py: number) => (px: number, py: number) => Partial<Photo>, carry: boolean) => {
    if (e.button !== 0) return
    e.stopPropagation()
    onSelect()
    const { pointerId } = e
    const change = make(...acrossBook(e))
    let first = true
    let lastX = e.clientX
    let rest = 0
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      send.current(change(...acrossBook(ev)), first)
      first = false
      if (!carry) return
      setHeld(true)
      const dx = ev.clientX - lastX
      lastX = ev.clientX
      setSway((v) => clamp(v * 0.7 + dx * 0.5, -9, 9))
      clearTimeout(rest)
      rest = window.setTimeout(() => setSway(0), 90)
    }
    const end = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      clearTimeout(rest)
      setHeld(false)
      setSway(0)
      if (carry && !first) onDrop()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  const startMove = (e: PointerEvent) =>
    begin(
      e,
      (sx, sy) => (px, py) => ({
        x: clamp(x + px - sx, ...bounds),
        y: clamp(photo.y + py - sy, 20, PAGE_H - 20),
      }),
      true,
    )

  // One corner handle both resizes (distance from centre) and tilts (angle around it).
  const startTurn = (e: PointerEvent) =>
    begin(
      e,
      (sx, sy) => {
        const reach = Math.hypot(sx - x, sy - photo.y)
        const angle = Math.atan2(sy - photo.y, sx - x)
        return (px, py) => ({
          width: clamp((photo.width * Math.hypot(px - x, py - photo.y)) / reach, 90, 480),
          tilt: photo.tilt + ((Math.atan2(py - photo.y, px - x) - angle) * 180) / Math.PI,
        })
      },
      false,
    )

  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 20 : 5
    const patch: Record<string, Partial<Photo>> = {
      ArrowLeft: { x: clamp(x - step, ...bounds) },
      ArrowRight: { x: clamp(x + step, ...bounds) },
      ArrowUp: { y: clamp(photo.y - step, 20, PAGE_H - 20) },
      ArrowDown: { y: clamp(photo.y + step, 20, PAGE_H - 20) },
      '+': { width: clamp(photo.width + 10, 90, 480) },
      '=': { width: clamp(photo.width + 10, 90, 480) },
      '-': { width: clamp(photo.width - 10, 90, 480) },
      '[': { tilt: photo.tilt - 2 },
      ']': { tilt: photo.tilt + 2 },
    }
    if (e.key === 'Delete' || e.key === 'Backspace') onRemove()
    else if (patch[e.key]) {
      onChange(patch[e.key], !e.repeat)
      // Crossing the spine can move this element in the document, which would drop keyboard focus.
      const grip = e.currentTarget as HTMLElement
      requestAnimationFrame(() => grip.focus())
    }
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <figure
      ref={figure}
      className={`photo${selected ? ' is-selected' : ''}${held ? ' is-held' : ''}`}
      style={{
        left: x,
        top: photo.y,
        width: photo.width,
        transform: `translate(-50%, -50%) rotate(${photo.tilt + sway}deg)${held ? ' scale(1.04)' : ''}`,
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
          <span className="photo-tool turn" title="Drag to resize and tilt" onPointerDown={startTurn}>
            <RotateCw aria-hidden="true" />
          </span>
        </>
      ) : null}
    </figure>
  )
}
