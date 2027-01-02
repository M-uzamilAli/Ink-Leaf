import { Eraser, ImagePlus, Mic, MousePointer2, Pen, Type, Undo2, WandSparkles, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { InkLine } from '../book/InkLine'
import { shapePoints, wavy } from '../book/shapes'
import type { HandKey, InkKey, LineKind, Nib, Pen as PenChoice, Point, Rubber, Shape, Tool } from '../diary/types'
import { GlowRow, MarkButtons, SizeRow, type MarkProps } from './Emphasis'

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
const LINES: { key: LineKind; name: string }[] = [
  { key: 'solid', name: 'Solid line' },
  { key: 'dashed', name: 'Dashed line' },
  { key: 'dotted', name: 'Dotted line' },
  { key: 'wavy', name: 'Wavy line' },
]
const SHAPES: { key: Shape; name: string }[] = [
  { key: 'free', name: 'Draw by hand' },
  { key: 'line', name: 'Straight line' },
  { key: 'arrow', name: 'Arrow' },
  { key: 'box', name: 'Box' },
  { key: 'circle', name: 'Circle' },
  { key: 'triangle', name: 'Triangle' },
  { key: 'star', name: 'Star' },
  { key: 'heart', name: 'Heart' },
]
const THICKEST = 20
/** Half the width of the smallest and the largest eraser. */
const RUBBERS = [3, 40] as const
const WAYS = [
  { whole: false, name: 'Rub part', hint: 'Only what is under the eraser' },
  { whole: true, name: 'Whole thing', hint: 'A whole line, shape or word at a touch' },
]
const TAKES: { key: Rubber['takes']; name: string }[] = [
  { key: 'all', name: 'Everything' },
  { key: 'drawings', name: 'Drawings' },
  { key: 'words', name: 'Words' },
]
const SCRIBBLE: Point[] = [[3, 15], [5, 8], [9, 5], [11, 9], [9, 16], [11, 18], [15, 12], [18, 7], [20, 9], [19, 15], [22, 16]].map(([x, y]) => [x, y, 0.5])

/** A little drawing made with the real pen, so what you pick is what you get. */
const Sample = ({ points, size, line = 'solid', width = 25 }: { points: Point[]; size: number; line?: LineKind; width?: number }) => (
  <svg className="sample" width={width} height={24} viewBox={`0 0 ${width} 24`} aria-hidden="true">
    <InkLine stroke={{ ink: 'ink', size, pressed: false, ruled: true, points: line === 'wavy' ? wavy(points, size) : points, ...(line === 'dashed' || line === 'dotted' ? { dash: line } : {}) }} />
  </svg>
)
const ShapeIcon = ({ shape }: { shape: Shape }) => (
  <Sample size={2} points={shape === 'free' ? SCRIBBLE : shape === 'line' || shape === 'arrow' ? shapePoints(shape, [4, 20], [21, 4], 1) : shapePoints(shape, [3, 3], [22, 21], 1)} />
)

interface SizeProps {
  name: string
  value: number
  min: number
  max: number
  /** Look of the dot that shows the size. */
  dot: string
  onChange: (size: number) => void
}
/** A slider with a dot beside it. The dot has room for its largest size, so the slider stays put. */
const SizeSlider = ({ name, value, min, max, dot, onChange }: SizeProps) => (
  // The rail keeps the page's selection by refusing presses; a slider needs them to be dragged.
  <label className="pen-row thickness" title={name} onMouseDown={(e) => e.stopPropagation()}>
    <span className={`dot ${dot}`} style={{ width: value, height: value, margin: `0 ${(max - value) / 2}px` }} />
    <input type="range" aria-label={name} min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
  </label>
)

interface Props {
  tool: Tool
  nib: Nib
  shape: Shape
  pen: PenChoice
  canUndo: boolean
  onTool: (t: Tool) => void
  onNib: (change: Partial<Nib>) => void
  onShape: (s: Shape) => void
  rubber: Rubber
  onRubber: (change: Partial<Rubber>) => void
  onPen: (change: Partial<PenChoice>) => void
  marking: MarkProps
  onPhotos: (files: File[]) => void
  /** Starts or stops recording. Missing where there is no way to record. */
  onVoice?: () => void
  recording: boolean
  onUndo: () => void
}

export function Tray({ tool, nib, shape, pen, canUndo, onTool, onNib, onShape, rubber, onRubber, onPen, marking, onPhotos, onVoice, recording, onUndo }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const well = useRef<HTMLDivElement>(null)
  /** Whose choices are laid out: a tool's, or the inks. */
  const [open, setOpen] = useState<Tool | 'inks' | null>(null)

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !well.current?.contains(e.target as Node) && setOpen(null)
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(null)
      if (well.current?.contains(document.activeElement)) well.current.querySelector('button')?.focus()
    }
    // Starting to write puts the menu away.
    const write = () => setOpen(null)
    addEventListener('pointerdown', away)
    addEventListener('keydown', escape, true)
    addEventListener('beforeinput', write)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', escape, true)
      removeEventListener('beforeinput', write)
    }
  }, [open])

  /** The second tap of a double tap always shows the choices, whatever the first one did. */
  const toggle = (key: Tool | 'inks', taps: number) => setOpen(open === key && taps < 2 ? null : key)
  const pickTool = (key: Tool, taps: number) => {
    // Changing tools only changes tools. Another tap on the tool in hand shows its choices.
    if (key === tool && choices[key]) return toggle(key, taps)
    onTool(key)
    setOpen(null)
  }
  /** Everything a tool can be set to lives on that tool. Ink is shared by writing and drawing, so it has its own place. */
  const choices: Partial<Record<Tool, ReactNode>> = {
    write: (
    <>
      <div className="pen-row" role="group" aria-label="Make words stand out">
        <MarkButtons {...marking} />
      </div>
      <GlowRow {...marking} />
      <SizeRow {...marking} />
      <div className="pen-row hands" role="group" aria-label="Handwriting">
        {HANDS.map((h) => (
          <button key={h.key} aria-label={h.name} title={h.name} aria-pressed={pen.hand === h.key} onClick={() => onPen({ hand: h.key })}>
            <span className={`hand-${h.key} ink-${pen.ink}`}>Dear diary</span>
          </button>
        ))}
      </div>
    </>
    ),
    pen: (
    <>
      <SizeSlider name="Thickness" value={nib.size} min={1} max={THICKEST} dot={`ink-${pen.ink}`} onChange={(size) => onNib({ size })} />
      <div className="pen-row quarters" role="group" aria-label="Line">
        {LINES.map((l) => (
          <button key={l.key} aria-label={l.name} title={l.name} aria-pressed={nib.line === l.key} onClick={() => onNib({ line: l.key })}>
            <Sample size={2.5} line={l.key} width={46} points={[[3, 12, 0.5], [43, 12, 0.5]]} />
          </button>
        ))}
      </div>
      <div className="pen-row quarters" role="group" aria-label="Shape">
        {SHAPES.map((s) => (
          <button key={s.key} aria-label={s.name} title={s.name} aria-pressed={shape === s.key} onClick={() => onShape(s.key)}>
            <ShapeIcon shape={s.key} />
          </button>
        ))}
      </div>
      <div className="pen-row words" role="group" aria-label="Help with drawing">
        <button
          title="Lines, arrows, circles, boxes and triangles drawn by hand turn neat when you lift the pen"
          aria-label="Neat shapes"
          aria-pressed={!!nib.tidy}
          onClick={() => {
            onNib({ tidy: !nib.tidy })
            // It works on what is drawn by hand.
            if (!nib.tidy) onShape('free')
          }}
        >
          <WandSparkles aria-hidden="true" />
          {nib.tidy ? 'Neat shapes: on' : 'Neat shapes: off'}
        </button>
      </div>
    </>
    ),
    eraser: (
    <>
      <SizeSlider name="Eraser size" value={rubber.size} min={RUBBERS[0]} max={RUBBERS[1]} dot="is-rubber" onChange={(size) => onRubber({ size })} />
      <div className="pen-row words" role="group" aria-label="How much goes">
        {WAYS.map((w) => (
          <button key={w.name} title={w.hint} aria-pressed={rubber.whole === w.whole} onClick={() => onRubber({ whole: w.whole })}>
            {w.name}
          </button>
        ))}
      </div>
      <div className="pen-row words" role="group" aria-label="What it takes">
        {TAKES.map((t) => (
          <button key={t.key} aria-pressed={rubber.takes === t.key} onClick={() => onRubber({ takes: t.key })}>
            {t.name}
          </button>
        ))}
      </div>
    </>
    ),
  }

  return (
    <div
      className="rail tools"
      role="group"
      aria-label="Writing tools"
      // Pressing a tool must not drop the words selected on the page.
      onMouseDown={(e) => e.preventDefault()}
    >
      {TOOLS.map(({ key, name, Icon }) => (
        <div key={key} className="well" ref={open === key ? well : undefined}>
          <button
            aria-label={name}
            title={key === tool && choices[key] ? `${name}: press for choices` : name}
            aria-pressed={tool === key}
            aria-expanded={choices[key] ? open === key : undefined}
            onClick={(e) => pickTool(key, e.detail)}
          >
            {key === 'pen' && tool === 'pen' && shape !== 'free' ? <ShapeIcon shape={shape} /> : <Icon aria-hidden="true" />}
          </button>
          {open === key ? <div className="pens">{choices[key]}</div> : null}
        </div>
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
      {onVoice ? (
        <button aria-label="Record your voice" title={recording ? 'Stop recording' : 'Record your voice'} aria-pressed={recording} onClick={onVoice}>
          <Mic aria-hidden="true" />
        </button>
      ) : null}
      <div className="well" ref={open === 'inks' ? well : undefined}>
        <button aria-label="Ink colour" title="Ink colour" aria-expanded={open === 'inks'} onClick={(e) => toggle('inks', e.detail)}>
          <span className={`drop ink-${pen.ink}`} />
        </button>
        {open === 'inks' ? (
          <div className="pens">
            <div className="pen-row" role="group" aria-label="Ink">
              {INKS.map((i) => (
                <button
                  key={i.key}
                  aria-label={i.name}
                  title={i.name}
                  aria-pressed={pen.ink === i.key}
                  onClick={() => {
                    onPen({ ink: i.key })
                    setOpen(null)
                  }}
                >
                  <span className={`drop ink-${i.key}`} />
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      {/* Last, so the other tools never shift when it comes or goes. */}
      {canUndo ? (
        <button aria-label="Undo" title="Undo" onClick={onUndo}>
          <Undo2 aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}
