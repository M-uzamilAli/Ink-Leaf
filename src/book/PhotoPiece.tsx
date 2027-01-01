import { RotateCw, Sparkles, Trash2 } from 'lucide-react'
import { useCallback, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { PAGE_H, PAGE_W, type Photo } from '../diary/types'
import { DecorPanel, Held, nextTint, Print } from './Decor'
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

/** Held still this long, the words make room. Until then they wait, so they don't dance along. */
const STILL_MS = 170

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

export function PhotoPiece({ photo, x, bounds, selected, movable, typing, readOnly, onSelect, onChange, onDrop, onRemove }: Props) {
  const url = usePhotoUrl(photo.blobId)
  const figure = useRef<HTMLElement>(null)
  const [held, setHeld] = useState(false)
  /** While carried, a photo swings away from the direction it is pulled in. */
  const [sway, setSway] = useState(0)
  /** Where the photo is in your hand, before it is laid down. */
  const [drift, setDrift] = useState<Partial<Photo> | null>(null)
  const [decorating, setDecorating] = useState(false)
  /** Counts new tapes and pins, so each one is seen being pressed on. */
  const [fresh, setFresh] = useState(0)
  const send = useRef(onChange)
  send.current = onChange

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

  const acrossBook = (e: { clientX: number; clientY: number }) => {
    const box = figure.current!.closest('.things')!.getBoundingClientRect()
    const scale = box.width / (2 * PAGE_W)
    return [(e.clientX - box.left) / scale, (e.clientY - box.top) / scale] as const
  }

  const begin = (e: PointerEvent, make: (px: number, py: number) => (px: number, py: number) => Partial<Photo>, carry: boolean, onTap?: () => void) => {
    if (e.button !== 0) return
    e.stopPropagation()
    onSelect(true)
    const { pointerId } = e
    const change = make(...acrossBook(e))
    let first = true
    let moved = false
    let latest: Partial<Photo> | null = null
    let still = 0
    const layDown = () => {
      if (!latest) return
      send.current(latest, first)
      latest = null
      first = false
    }
    let lastX = e.clientX
    let rest = 0
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      moved = true
      latest = change(...acrossBook(ev))
      setDrift(latest)
      clearTimeout(still)
      still = window.setTimeout(layDown, STILL_MS)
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
      clearTimeout(still)
      layDown()
      setDrift(null)
      setHeld(false)
      setSway(0)
      if (!moved && ev.type === 'pointerup') onTap?.()
      if (carry && moved) onDrop()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  const startMove = (e: PointerEvent, onTap?: () => void) =>
    begin(
      e,
      (sx, sy) => (px, py) => ({
        x: clamp(x + px - sx, ...bounds),
        y: clamp(photo.y + py - sy, 20, PAGE_H - 20),
      }),
      true,
      onTap,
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
