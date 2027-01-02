import { AArrowDown, AArrowUp, Bold, Highlighter, Strikethrough, Underline, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { SIZES, type Glow, type Mark, type Marks, type TextSize } from '../diary/types'

const KINDS: { key: Mark; name: string; keys: string; Icon: LucideIcon }[] = [
  { key: 'bold', name: 'Bold', keys: 'Ctrl+B', Icon: Bold },
  { key: 'under', name: 'Underline', keys: 'Ctrl+U', Icon: Underline },
  { key: 'glow', name: 'Highlight', keys: 'Ctrl+Shift+H', Icon: Highlighter },
  { key: 'strike', name: 'Cross out', keys: 'Ctrl+Shift+X', Icon: Strikethrough },
]

const GLOWS: { key: Glow; name: string }[] = [
  { key: 'yellow', name: 'Yellow' },
  { key: 'orange', name: 'Orange' },
  { key: 'pink', name: 'Pink' },
  { key: 'green', name: 'Green' },
  { key: 'blue', name: 'Blue' },
]

export interface MarkProps {
  marks: () => Marks
  /** The highlighter used last. */
  glow: Glow
  onMark: (kind: Mark) => void
  onGlow: (glow: Glow) => void
  size: () => TextSize | undefined
  onSize: (size: TextSize | undefined) => void
  onStep: (by: 1 | -1) => void
}

const SIZE_NAMES = ['Small', 'Normal', 'Large', 'Heading']

/** Every size to write in, shown as large as it is. */
export function SizeRow({ size, onSize }: MarkProps) {
  const now = size()
  return (
    <div className="pen-row quarters sizes" role="group" aria-label="Text size">
      {SIZES.map((s, i) => (
        <button key={SIZE_NAMES[i]} aria-label={`${SIZE_NAMES[i]} text`} title={SIZE_NAMES[i]} aria-pressed={now === s} onClick={() => onSize(s)}>
          <span className={`hand-neat${s ? ` size-${s}` : ''}`}>A</span>
        </button>
      ))}
    </div>
  )
}

export function MarkButtons({ marks, glow, onMark }: MarkProps) {
  const on = marks()
  return KINDS.map(({ key, name, keys, Icon }) => (
    <button key={key} aria-label={name} title={`${name} (${keys})`} aria-pressed={!!on[key]} onClick={() => onMark(key)}>
      <Icon aria-hidden="true" />
      {key === 'glow' ? <span className={`glow-tip glow-${glow}`} /> : null}
    </button>
  ))
}

/** Colours to highlight with, shown once the highlighter is in use. */
export function GlowRow({ marks, onGlow }: MarkProps) {
  const on = marks().glow
  if (!on) return null
  return (
    <div className="pen-row glows" role="group" aria-label="Highlight colour">
      {GLOWS.map(({ key, name }) => (
        <button key={key} aria-label={`${name} highlight`} title={name} aria-pressed={on === key} onClick={() => onGlow(key)}>
          <span className={`glow-dot glow-${key}`} />
        </button>
      ))}
    </div>
  )
}

const WIDTH = 274
/** With the highlight colours showing. */
const TALL = 92

/** A small slip that comes up beside the words you select. */
export function Emphasis(props: MarkProps) {
  const [spot, setSpot] = useState<{ left: number; top?: number; bottom?: number } | null>(null)

  useEffect(() => {
    let down = false
    let frame = 0
    const place = () => {
      cancelAnimationFrame(frame)
      // A moment later, so the page has noted which words are selected.
      frame = requestAnimationFrame(() => {
        const s = getSelection()
        const range = s?.rangeCount ? s.getRangeAt(0) : null
        const words = range?.commonAncestorContainer
        const inside = (words instanceof Element ? words : words?.parentElement)?.closest('.writing')
        if (down || !range || !inside || !range.toString().trim()) return setSpot(null)
        const box = range.getBoundingClientRect()
        const left = Math.max(8, Math.min(innerWidth - WIDTH - 8, (box.left + box.right - WIDTH) / 2))
        const below = box.bottom + 10
        // Phones put their own menu above the words.
        const under = box.top < TALL + 16 || (matchMedia('(pointer: coarse)').matches && below + TALL < innerHeight)
        // Held by the side nearest the words, so the colours open away from them.
        setSpot(under ? { left, top: Math.min(below, innerHeight - TALL - 8) } : { left, bottom: innerHeight - box.top + 8 })
      })
    }
    const press = (e: PointerEvent) => {
      if ((e.target as Element).closest('.emphasis')) return
      down = true
      setSpot(null)
    }
    const lift = () => {
      down = false
      place()
    }
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && setSpot(null)
    document.addEventListener('selectionchange', place)
    addEventListener('pointerdown', press)
    addEventListener('pointerup', lift)
    addEventListener('pointercancel', lift)
    addEventListener('keydown', escape)
    addEventListener('resize', place)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', place)
      removeEventListener('pointerdown', press)
      removeEventListener('pointerup', lift)
      removeEventListener('pointercancel', lift)
      removeEventListener('keydown', escape)
      removeEventListener('resize', place)
    }
  }, [])

  if (!spot) return null
  return (
    // Pressing a button must not drop the selected words.
    <div className={`emphasis${spot.top === undefined ? ' is-above' : ''}`} role="toolbar" aria-label="Make the words stand out" style={spot} onMouseDown={(e) => e.preventDefault()}>
      <div className="pen-row">
        <MarkButtons {...props} />
        <button aria-label="Smaller" title="Smaller (Ctrl+Shift+<)" onClick={() => props.onStep(-1)}>
          <AArrowDown aria-hidden="true" />
        </button>
        <button aria-label="Larger" title="Larger (Ctrl+Shift+>)" onClick={() => props.onStep(1)}>
          <AArrowUp aria-hidden="true" />
        </button>
      </div>
      <GlowRow {...props} />
    </div>
  )
}
