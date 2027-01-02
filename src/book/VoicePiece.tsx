import { Pause, Play, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { PAGE_H } from '../diary/types'
import type { PieceProps } from './PhotoPiece'
import { usePhotoUrl } from './photos'
import { clock } from './recorder'
import { clamp, useCarry } from './useCarry'

/** Only one recording is heard at a time. */
let heard: HTMLAudioElement | null = null
export const hush = () => heard?.pause()

/** Recordings made in a browser do not say how long they are. Jumping past the end makes the browser find out, and then any moment can be reached. */
async function readied(audio: HTMLAudioElement) {
  if (audio.readyState < 1) await new Promise((done, fail) => ['loadedmetadata', 'error'].forEach((e, i) => audio.addEventListener(e, i ? fail : done, { once: true })))
  if (audio.duration !== Infinity) return
  const there = new Promise((done) => audio.addEventListener('seeked', done, { once: true }))
  audio.currentTime = 1e7
  await there
  audio.currentTime = 0
}

/** How far the arrow keys jump, in seconds. */
const JUMP_S = 5

/** A slip of paper with a recording on it: press to listen, tap the line to jump there, and write what it is about. */
export function VoicePiece({ photo, x, bounds, selected, movable, typing, readOnly, onSelect, onChange, onDrop, onRemove }: PieceProps) {
  const url = usePhotoUrl(photo.blobId)
  const { seconds, wave } = photo.voice!
  const figure = useRef<HTMLElement>(null)
  const line = useRef<SVGSVGElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const ready = useRef<Promise<void>>(undefined)
  const [playing, setPlaying] = useState(false)
  const [broken, setBroken] = useState(false)
  /** How far it has been heard, in seconds. */
  const [at, setAt] = useState(0)
  const { startMove, held, sway, drift } = useCarry({ figure, photo, x, bounds, onSelect, onChange, onDrop, slack: 4 })

  // A turned page is not heard any more.
  useEffect(() => () => audio.current?.pause(), [])

  useEffect(() => {
    if (!playing) return
    let frame = 0
    const follow = () => {
      setAt(audio.current!.currentTime)
      frame = requestAnimationFrame(follow)
    }
    follow()
    return () => cancelAnimationFrame(frame)
  }, [playing])

  const sound = () => {
    if (audio.current) return audio.current
    const made = new Audio(url!)
    made.addEventListener('play', () => setPlaying(true))
    made.addEventListener('pause', () => setPlaying(false))
    made.addEventListener('ended', () => {
      made.currentTime = 0
      setAt(0)
    })
    audio.current = made
    ready.current = readied(made)
    return made
  }
  const play = async (from?: number) => {
    if (!url) return
    const mine = sound()
    try {
      await ready.current
      if (from !== undefined) mine.currentTime = from
      // The page may have been turned in the meantime.
      if (!figure.current) return
      if (heard !== mine) hush()
      heard = mine
      await mine.play()
    } catch (e) {
      // Paused again before it began.
      if ((e as Error).name !== 'AbortError') setBroken(true)
    }
  }
  const jump = (to: number) => void play(clamp(to, 0, Math.max(0, seconds - 0.1)))

  const onPlayKeys = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -JUMP_S, ArrowRight: JUMP_S }[e.key]
    if (!by) return
    jump(at + by)
    e.preventDefault()
    e.stopPropagation()
  }
  const onGripKeys = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 20 : 5
    const patch = {
      ArrowLeft: { x: clamp(x - step, ...bounds) },
      ArrowRight: { x: clamp(x + step, ...bounds) },
      ArrowUp: { y: clamp(photo.y - step, 20, PAGE_H - 20) },
      ArrowDown: { y: clamp(photo.y + step, 20, PAGE_H - 20) },
    }[e.key]
    if (e.key === 'Delete' || e.key === 'Backspace') onRemove()
    else if (e.key === 'Escape' && selected) onSelect(false)
    else if (patch) {
      onChange(patch, !e.repeat)
      // Crossing the spine can move this element in the document, which would drop keyboard focus.
      const grip = e.currentTarget as HTMLElement
      requestAnimationFrame(() => grip.focus())
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  const { y, tilt } = { ...photo, ...drift }
  const missing = url === null || broken
  const name = photo.caption || 'Recording'

  return (
    <figure
      ref={figure}
      className={`photo voice${selected ? ' is-selected' : ''}${held ? ' is-held' : ''}`}
      style={{
        left: drift?.x ?? x,
        top: y,
        width: photo.width,
        height: photo.width * photo.ratio,
        '--w': photo.width,
        transform: `translate(-50%, -50%) rotate(${tilt + sway}deg)${held ? ' scale(1.04)' : ''}`,
        pointerEvents: movable ? 'auto' : 'none',
      } as CSSProperties}
      onPointerDown={(e) => {
        if (movable && !(e.target as Element).closest('button, input')) startMove(e)
      }}
    >
      <div
        className="voice-slip"
        role={readOnly ? undefined : 'button'}
        tabIndex={readOnly || !movable ? -1 : 0}
        aria-label={`${name}, ${clock(seconds)}. Arrow keys move it, Delete removes it.`}
        onFocus={() => onSelect(true)}
        onKeyDown={onGripKeys}
      />
      <button
        className="voice-play"
        aria-label={playing ? `Pause ${name}` : `Play ${name}`}
        title={playing ? 'Pause' : 'Play'}
        tabIndex={readOnly || !movable ? -1 : 0}
        disabled={missing}
        onClick={() => (playing ? audio.current?.pause() : void play())}
        onKeyDown={onPlayKeys}
      >
        {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
      </button>
      {missing ? (
        <span className="voice-missing">This recording is missing</span>
      ) : (
        <svg
          ref={line}
          className="voice-wave"
          viewBox={`0 0 ${wave.length * 4} 24`}
          preserveAspectRatio="none"
          aria-hidden="true"
          onPointerDown={(e) => {
            if (!movable) return
            const box = line.current!.getBoundingClientRect()
            const to = ((e.clientX - box.left) / box.width) * seconds
            startMove(e, () => jump(to))
          }}
        >
          {wave.map((v, i) => (
            <path key={i} className={at > 0 && i / wave.length <= at / seconds ? 'is-heard' : undefined} d={`M${i * 4 + 2} ${12 - v * 1.15 - 0.6}V${12 + v * 1.15 + 0.6}`} />
          ))}
        </svg>
      )}
      <input
        className="caption"
        value={photo.caption}
        maxLength={40}
        readOnly={readOnly || !typing}
        tabIndex={readOnly || !typing ? -1 : 0}
        aria-label="Name of the recording"
        placeholder={selected && typing ? 'name it' : ''}
        onFocus={() => onSelect(true)}
        onChange={(e) => onChange({ caption: e.target.value }, false)}
      />
      <span className="voice-time">{clock(at || seconds)}</span>
      {selected && movable ? (
        <button className="photo-tool remove" aria-label="Remove recording" title="Remove recording" onClick={onRemove}>
          <Trash2 aria-hidden="true" />
        </button>
      ) : null}
    </figure>
  )
}
