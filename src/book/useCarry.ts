import { useRef, useState, type PointerEvent, type RefObject } from 'react'
import { PAGE_H, PAGE_W, type Photo } from '../diary/types'
import type { PieceProps } from './PhotoPiece'

/** Held still this long, the words make room. Until then they wait, so they don't dance along. */
const STILL_MS = 170

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

interface Carried extends Pick<PieceProps, 'photo' | 'x' | 'bounds' | 'onSelect' | 'onChange' | 'onDrop'> {
  figure: RefObject<HTMLElement | null>
  /** A press that moves less than this, in pixels, is still a tap. */
  slack?: number
}

/** Picks something up off the page and lays it down again. */
export function useCarry({ figure, photo, x, bounds, onSelect, onChange, onDrop, slack = 0 }: Carried) {
  const [held, setHeld] = useState(false)
  /** While carried, it swings away from the direction it is pulled in. */
  const [sway, setSway] = useState(0)
  /** Where it is in your hand, before it is laid down. */
  const [drift, setDrift] = useState<Partial<Photo> | null>(null)
  const send = useRef(onChange)
  send.current = onChange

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
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < slack) return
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

  return { begin, startMove, held, sway, drift }
}
