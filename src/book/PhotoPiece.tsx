import { RotateCw, Sparkles, Trash2 } from 'lucide-react'
import { useCallback, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { PAGE_H, type Photo } from '../diary/types'
import { DecorPanel, Held, nextTint, Print } from './Decor'
import { usePhotoUrl } from './photos'
import { clamp, useCarry } from './useCarry'

export interface PieceProps {
  photo: Photo
  /** Centre of the photo, measured across both pages. */
  x: number
  /** How far left and right the centre may go. */
  bounds: [number, number]
  selected: boolean
  /** False while drawing, so the pen can go over the photo. */
  movable: boolean
  /** True when the caption can be written. */
  typing: boolean
  readOnly: boolean
  onSelect: (on: boolean) => void
  /** `first` marks the start of a gesture, so undo steps back over the whole move. */
  onChange: (patch: Partial<Photo>, first: boolean) => void
  /** The photo, or what holds it, was laid down. */
  onDrop: () => void
  onRemove: () => void
}

export function PhotoPiece({ photo, x, bounds, selected, movable, typing, readOnly, onSelect, onChange, onDrop, onRemove }: PieceProps) {
  const url = usePhotoUrl(photo.blobId)
  const figure = useRef<HTMLElement>(null)
  const { begin, startMove, held, sway, drift } = useCarry({ figure, photo, x, bounds, onSelect, onChange, onDrop })
  const [decorating, setDecorating] = useState(false)
  /** Counts new tapes and pins, so each one is seen being pressed on. */
  const [fresh, setFresh] = useState(0)

  const decorate = (patch: Pick<Photo, 'hold' | 'edge' | 'tint'>) => {
    onChange(patch, true)
    if (patch.edge) return
    setFresh((n) => n + 1)
    onDrop()
  }
  const opener = useRef<HTMLButtonElement>(null)
  const closeDecor = useCallback(() => {
    setDecorating(false)
    opener.current?.focus()
  }, [])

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
    else if (e.key === 'Escape' && selected) onSelect(false)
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

  const { y, width, tilt } = { ...photo, ...drift }

  return (
    <figure
      ref={figure}
      className={`photo${selected ? ' is-selected' : ''}${held ? ' is-held' : ''}`}
      style={{
        left: drift?.x ?? x,
        top: y,
        width,
        '--w': width,
        transform: `translate(-50%, -50%) rotate(${tilt + sway}deg)${held ? ' scale(1.04)' : ''}`,
        pointerEvents: movable ? 'auto' : 'none',
      } as CSSProperties}
      onPointerDown={(e) => {
        if (!movable) return
        const onTape = (e.target as Element).classList.contains('tape')
        // Pressing the tape of a chosen photo swaps it for the next one. Pulling still moves the photo.
        if (onTape) startMove(e, selected ? () => decorate({ tint: nextTint(photo.tint) }) : undefined)
        else onSelect(true)
      }}
    >
      <Print edge={photo.edge} />
      <Held key={`${photo.hold} ${photo.tint} ${fresh}`} hold={photo.hold} tint={photo.tint} fresh={fresh > 0} />
      <div
        className="photo-grip"
        style={{ aspectRatio: String(1 / photo.ratio) }}
        role={readOnly ? undefined : 'button'}
        tabIndex={readOnly || !movable ? -1 : 0}
        aria-label={`Photo${photo.caption ? `: ${photo.caption}` : ''}. Arrow keys move it, plus and minus resize it, square brackets tilt it, Delete removes it.`}
        onFocus={() => onSelect(true)}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => startMove(e)}
      >
        {url ? <img src={url} alt={photo.caption || 'Photo on this page'} draggable={false} /> : null}
        {url === null ? <span className="photo-missing">This picture is missing</span> : null}
      </div>
      <input
        className="caption"
        value={photo.caption}
        maxLength={40}
        readOnly={readOnly || !typing}
        tabIndex={readOnly || !typing ? -1 : 0}
        aria-label="Photo caption"
        placeholder={selected && typing ? 'write a caption' : ''}
        onFocus={() => onSelect(true)}
        onChange={(e) => onChange({ caption: e.target.value }, false)}
      />
      {selected && movable ? (
        <>
          <button className="photo-tool remove" aria-label="Remove photo" title="Remove photo" onClick={onRemove}>
            <Trash2 aria-hidden="true" />
          </button>
          <button
            ref={opener}
            className="photo-tool decorate"
            aria-label="Decorate the photo"
            title="Decorate the photo"
            aria-expanded={decorating}
            onClick={() => setDecorating((on) => !on)}
          >
            <Sparkles aria-hidden="true" />
          </button>
          {decorating && !held ? <DecorPanel photo={photo} figure={figure} onPick={decorate} onClose={closeDecor} /> : null}
          <span className="photo-tool turn" title="Drag to resize and tilt" onPointerDown={startTurn}>
            <RotateCw aria-hidden="true" />
          </span>
        </>
      ) : null}
    </figure>
  )
}
