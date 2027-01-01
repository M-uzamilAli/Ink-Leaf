import { Bold, Highlighter, Strikethrough, Underline, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Mark, Marks } from '../diary/types'

const KINDS: { key: Mark; name: string; keys: string; Icon: LucideIcon }[] = [
  { key: 'bold', name: 'Bold', keys: 'Ctrl+B', Icon: Bold },
  { key: 'under', name: 'Underline', keys: 'Ctrl+U', Icon: Underline },
  { key: 'glow', name: 'Highlight', keys: 'Ctrl+Shift+H', Icon: Highlighter },
  { key: 'strike', name: 'Cross out', keys: 'Ctrl+Shift+X', Icon: Strikethrough },
]

interface Props {
  marks: () => Marks
  onMark: (kind: Mark) => void
}

export function MarkButtons({ marks, onMark }: Props) {
  const on = marks()
  return KINDS.map(({ key, name, keys, Icon }) => (
    <button key={key} aria-label={name} title={`${name} (${keys})`} aria-pressed={!!on[key]} onClick={() => onMark(key)}>
      <Icon aria-hidden="true" />
    </button>
  ))
}

const WIDTH = 184
const HEIGHT = 48

/** A small slip that comes up beside the words you select. */
export function Emphasis({ marks, onMark }: Props) {
  const [spot, setSpot] = useState<{ left: number; top: number } | null>(null)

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
        const above = box.top - HEIGHT - 8
        const below = box.bottom + 10
        // Phones put their own menu above the words.
        const under = above < 8 || (matchMedia('(pointer: coarse)').matches && below + HEIGHT < innerHeight)
        setSpot({ left, top: under ? Math.min(below, innerHeight - HEIGHT - 8) : above })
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
    <div className="emphasis" role="toolbar" aria-label="Make the words stand out" style={spot} onMouseDown={(e) => e.preventDefault()}>
      <MarkButtons marks={marks} onMark={onMark} />
    </div>
  )
}
