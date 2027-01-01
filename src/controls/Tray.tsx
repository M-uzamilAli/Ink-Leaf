import { Eraser, ImagePlus, Pen, Type, Undo2, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { InkKey, Nib, Tool } from '../diary/types'

const TOOLS: { key: Tool; name: string; Icon: LucideIcon }[] = [
  { key: 'write', name: 'Write', Icon: Type },
  { key: 'pen', name: 'Draw', Icon: Pen },
  { key: 'eraser', name: 'Erase', Icon: Eraser },
]
const INKS: { key: InkKey; name: string }[] = [
  { key: 'ink', name: 'Dark ink' },
  { key: 'ribbon', name: 'Ribbon red' },
  { key: 'leaf', name: 'Cover colour' },
  { key: 'umber', name: 'Umber' },
]
const NIBS: { key: Nib; name: string }[] = [
  { key: 'fine', name: 'Fine nib' },
  { key: 'broad', name: 'Broad nib' },
]

interface Props {
  tool: Tool
  nib: Nib
  ink: InkKey
  canUndo: boolean
  onTool: (t: Tool) => void
  onNib: (n: Nib) => void
  onInk: (i: InkKey) => void
  onPhotos: (files: File[]) => void
  onUndo: () => void
}

export function Tray({ tool, nib, ink, canUndo, onTool, onNib, onInk, onPhotos, onUndo }: Props) {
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
      well.current?.querySelector('button')?.focus()
    }
    addEventListener('pointerdown', away)
    addEventListener('keydown', escape, true)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', escape, true)
    }
  }, [inksOpen])

  return (
    <div className="rail tools" role="group" aria-label="Writing tools">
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
        <button aria-label="Ink" title="Ink" aria-expanded={inksOpen} onClick={() => setInksOpen((o) => !o)}>
          <span className={`drop ink-${ink}`} />
        </button>
        {inksOpen ? (
          <div className="inks" role="group" aria-label={tool === 'pen' ? 'Pen ink' : 'Writing ink for this day'}>
            {INKS.map((i) => (
              <button key={i.key} aria-label={i.name} title={i.name} aria-pressed={ink === i.key} onClick={() => onInk(i.key)}>
                <span className={`drop ink-${i.key}`} />
              </button>
            ))}
            {tool === 'pen'
              ? NIBS.map((n) => (
                  <button key={n.key} aria-label={n.name} title={n.name} aria-pressed={nib === n.key} onClick={() => onNib(n.key)}>
                    <span className={`nib nib-${n.key}`} />
                  </button>
                ))
              : null}
          </div>
        ) : null}
      </div>
      {/* Keeps its place when empty so the other tools never shift. */}
      <button
        aria-label="Undo the last drawing or photo change"
        title="Undo drawing or photo"
        style={{ visibility: canUndo ? 'visible' : 'hidden' }}
        onClick={onUndo}
      >
        <Undo2 aria-hidden="true" />
      </button>
    </div>
  )
}
