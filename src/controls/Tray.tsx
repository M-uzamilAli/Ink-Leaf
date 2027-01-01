import { Eraser, ImagePlus, MousePointer2, Pen, Type, Undo2, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { HandKey, InkKey, Mark, Marks, Nib, Pen as PenChoice, Tool } from '../diary/types'
import { MarkButtons } from './Emphasis'

const TOOLS: { key: Tool; name: string; Icon: LucideIcon }[] = [
  { key: 'read', name: 'Just read', Icon: MousePointer2 },
  { key: 'write', name: 'Write', Icon: Type },
  { key: 'pen', name: 'Draw', Icon: Pen },
  { key: 'eraser', name: 'Erase', Icon: Eraser },
]
const INKS: { key: InkKey; name: string }[] = [
  { key: 'ink', name: 'Dark ink' },
  { key: 'blue', name: 'Blue ink' },
  { key: 'ribbon', name: 'Red ink' },
  { key: 'leaf', name: 'Green ink' },
  { key: 'plum', name: 'Plum ink' },
  { key: 'umber', name: 'Brown ink' },
]
const HANDS: { key: HandKey; name: string }[] = [
  { key: 'neat', name: 'Neat print' },
  { key: 'quick', name: 'Quick pen' },
  { key: 'flowing', name: 'Flowing cursive' },
  { key: 'looped', name: 'Looped' },
]
const NIBS: { key: Nib; name: string }[] = [
  { key: 'fine', name: 'Fine nib' },
  { key: 'broad', name: 'Broad nib' },
]

interface Props {
  tool: Tool
  nib: Nib
  pen: PenChoice
  canUndo: boolean
  onTool: (t: Tool) => void
  onNib: (n: Nib) => void
  onPen: (change: Partial<PenChoice>) => void
  marks: () => Marks
  onMark: (kind: Mark) => void
  onPhotos: (files: File[]) => void
  onUndo: () => void
}

export function Tray({ tool, nib, pen, canUndo, onTool, onNib, onPen, marks, onMark, onPhotos, onUndo }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const well = useRef<HTMLDivElement>(null)
  const [inksOpen, setInksOpen] = useState(false)

  useEffect(() => {
    if (!inksOpen) return
    const away = (e: PointerEvent) => !well.current?.contains(e.target as Node) && setInksOpen(false)
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setInksOpen(false)
      if (well.current?.contains(document.activeElement)) well.current.querySelector('button')?.focus()
    }
    // Starting to write puts the menu away.
    const write = () => setInksOpen(false)
    addEventListener('pointerdown', away)
    addEventListener('keydown', escape, true)
    addEventListener('beforeinput', write)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', escape, true)
      removeEventListener('beforeinput', write)
    }
  }, [inksOpen])

  return (
    <div
      className="rail tools"
      role="group"
      aria-label="Writing tools"
      // Pressing a tool must not drop the words selected on the page.
      onMouseDown={(e) => e.preventDefault()}
    >
      {TOOLS.map(({ key, name, Icon }) => (
        <button key={key} aria-label={name} title={name} aria-pressed={tool === key} onClick={() => onTool(key)}>
          <Icon aria-hidden="true" />
        </button>
      ))}
      <button aria-label="Add a photo" title="Add a photo" onClick={() => file.current?.click()}>
        <ImagePlus aria-hidden="true" />
      </button>
      <input
        ref={file}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label="Choose photos"
        onChange={(e) => {
          onPhotos([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
      <div className="well" ref={well}>
        <button aria-label="Ink and handwriting" title="Ink and handwriting" aria-expanded={inksOpen} onClick={() => setInksOpen((o) => !o)}>
          <span className={`drop ink-${pen.ink}`} />
        </button>
        {inksOpen ? (
          <div className="pens">
            <div className="pen-row" role="group" aria-label="Ink">
              {INKS.map((i) => (
                <button key={i.key} aria-label={i.name} title={i.name} aria-pressed={pen.ink === i.key} onClick={() => onPen({ ink: i.key })}>
                  <span className={`drop ink-${i.key}`} />
                </button>
              ))}
            </div>
            {tool === 'pen' ? (
              <div className="pen-row" role="group" aria-label="Nib">
                {NIBS.map((n) => (
                  <button key={n.key} aria-label={n.name} title={n.name} aria-pressed={nib === n.key} onClick={() => onNib(n.key)}>
                    <span className={`nib nib-${n.key}`} />
                  </button>
                ))}
              </div>
            ) : (
              <>
                <div className="pen-row" role="group" aria-label="Make words stand out">
                  <MarkButtons marks={marks} onMark={onMark} />
                </div>
                <div className="pen-row hands" role="group" aria-label="Handwriting">
                  {HANDS.map((h) => (
                    <button key={h.key} aria-label={h.name} title={h.name} aria-pressed={pen.hand === h.key} onClick={() => onPen({ hand: h.key })}>
                      <span className={`hand-${h.key} ink-${pen.ink}`}>Dear diary</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : null}
      </div>
      {/* Keeps its place when empty so the other tools never shift. */}
      <button
        aria-label="Undo"
        title="Undo"
        style={{ visibility: canUndo ? 'visible' : 'hidden' }}
        onClick={onUndo}
      >
        <Undo2 aria-hidden="true" />
      </button>
    </div>
  )
}
