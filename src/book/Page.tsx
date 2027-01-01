import { memo, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { fromKey, longDate, newId } from '../diary/day'
import { PAGE_W, type Day, type InkKey, type Nib, type PageData, type Point, type Stroke, type Tool } from '../diary/types'
import { inkPath, touchesStroke } from './ink'
import { PhotoPiece } from './PhotoPiece'

export interface CaretRequest {
  page: number
  caret: number
}

export interface PageTools {
  tool: Tool
  nib: Nib
  ink: InkKey
  caret: CaretRequest | null
  onText: (page: number, text: string, caret: number) => void
  onEdit: (page: number, change: (p: PageData) => PageData, undoable: boolean) => void
  onBackToPrevious: (page: number) => void
  onFocusPage: (page: number) => void
  onDropFiles: (page: number, files: File[], x: number, y: number) => void
  onSwipe: (direction: 1 | -1) => void
}

const NIB_SIZE: Record<Nib, number> = { fine: 4, broad: 9 }

const InkStroke = memo(({ stroke }: { stroke: Stroke }) => (
  <path className={`ink-${stroke.ink}`} d={inkPath(stroke)} />
))

// Once a stylus is seen, fingers and palms stop drawing.
let stylusSeen = false

/** One sheet of paper. Without `tools` it is a still picture, used while a page is turning. */
export function Page({ day, index, hint, tools }: { day: Day; index: number; hint?: string; tools?: PageTools }) {
  const page = day.pages[index]
  const readOnly = !tools
  const tool = tools?.tool ?? 'write'
  const root = useRef<HTMLElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [live, setLive] = useState<Omit<Stroke, 'id'> | null>(null)
  const gesture = useRef<{ kind: 'draw' | 'erase' | 'swipe'; x: number; y: number; touched: boolean } | null>(null)
  const liveRef = useRef<typeof live>(null)
  const composing = useRef(false)

  const caret = tools?.caret
  useLayoutEffect(() => {
    if (caret?.page !== index || !area.current) return
    area.current.focus({ preventScroll: true })
    area.current.setSelectionRange(caret.caret, caret.caret)
  }, [caret, index])

  useEffect(() => {
    if (!selected) return
    const away = (e: globalThis.PointerEvent) => {
      if (!(e.target as Element).closest('.photo')) setSelected(null)
    }
    window.addEventListener('pointerdown', away)
    return () => window.removeEventListener('pointerdown', away)
  }, [selected])

  if (!page) return <section className="page" />

  const toPage = (e: { clientX: number; clientY: number }) => {
    const box = root.current!.getBoundingClientRect()
    const scale = box.width / PAGE_W
    return [(e.clientX - box.left) / scale, (e.clientY - box.top) / scale] as const
  }

  /** Checks the whole path since the last report, so a fast flick can't jump over a line. */
  const eraseTo = (x: number, y: number) => {
    const g = gesture.current!
    const steps = Math.max(1, Math.ceil(Math.hypot(x - g.x, y - g.y) / 6))
    const path = Array.from({ length: steps }, (_, i) => {
      const t = (i + 1) / steps
      return [g.x + (x - g.x) * t, g.y + (y - g.y) * t] as const
    })
    g.x = x
    g.y = y
    const hit = (s: Stroke) => path.some(([px, py]) => touchesStroke(s, px, py))
    if (!page.strokes.some(hit)) return
    tools!.onEdit(index, (p) => ({ ...p, strokes: p.strokes.filter((s) => !hit(s)) }), !g.touched)
    g.touched = true
  }

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (!tools || e.button > 0 && e.button !== 5) return
    tools.onFocusPage(index)
    const stylus = e.pointerType === 'pen'
    if (stylus) stylusSeen = true
    if (tool === 'write' && (e.target as Element).closest('.photo')) return
    const [x, y] = toPage(e)
    const start = (kind: 'draw' | 'erase' | 'swipe') => {
      gesture.current = { kind, x, y, touched: false }
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    if (e.pointerType === 'touch' && (tool === 'write' || stylusSeen)) {
      // A captured touch would stop a tap from placing the cursor, so swipes are only watched.
      gesture.current = { kind: 'swipe', x, y, touched: false }
      return
    }
    if (tool === 'eraser' || (stylus && e.buttons & 32)) {
      e.preventDefault()
      start('erase')
      eraseTo(x, y)
    } else if (tool === 'pen' || stylus) {
      e.preventDefault()
      start('draw')
      liveRef.current = {
        ink: tools.ink,
        size: NIB_SIZE[tools.nib],
        pressed: stylus && e.pressure > 0 && e.pressure !== 0.5,
        points: [[x, y, e.pressure || 0.5]],
      }
      setLive(liveRef.current)
    }
  }

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const g = gesture.current
    if (!g || g.kind === 'swipe') return
    if (g.kind === 'erase') return eraseTo(...toPage(e))
    const line = liveRef.current!
    const batch = e.nativeEvent.getCoalescedEvents?.() ?? []
    const added = (batch.length ? batch : [e.nativeEvent]).map((p): Point => {
      const [x, y] = toPage(p)
      return [Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(p.pressure * 100) / 100]
    })
    liveRef.current = { ...line, points: [...line.points, ...added] }
    setLive(liveRef.current)
  }

  const finish = (e: PointerEvent<HTMLElement>, cancelled = false) => {
    const g = gesture.current
    gesture.current = null
    if (!g || !tools) return
    const [x, y] = toPage(e)
    if (g.kind === 'swipe') {
      if (!cancelled && Math.abs(x - g.x) > 70 && Math.abs(y - g.y) < 60) tools.onSwipe(x < g.x ? 1 : -1)
      return
    }
    if (g.kind !== 'draw') return
    const line = liveRef.current!
    liveRef.current = null
    setLive(null)
    const still = line.points.every((p) => Math.hypot(p[0] - g.x, p[1] - g.y) < 3)
    // In writing mode a stylus tap means "type here", not "leave a dot".
    if (still && tool === 'write') return area.current?.focus()
    tools.onEdit(index, (p) => ({ ...p, strokes: [...p.strokes, { ...line, id: newId() }] }), true)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget
    if (e.key === 'Backspace' && index > 0 && !el.selectionStart && !el.selectionEnd) {
      e.preventDefault()
      tools!.onBackToPrevious(index)
    }
  }

  const onDrop = (e: DragEvent) => {
    const files = [...e.dataTransfer.files]
    if (!files.length) return
    e.preventDefault()
    tools?.onDropFiles(index, files, ...toPage(e))
  }

  const isLeft = index % 2 === 0
  return (
    <section
      ref={root}
      className={`page ${isLeft ? 'left' : 'right'} tool-${tool}`}
      aria-label={`${longDate(day.date)}, page ${index + 1}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={(e) => finish(e, true)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <header className={`page-head hand-${day.hand}`}>
        {isLeft ? <h1>{longDate(day.date)}</h1> : <span>{fromKey(day.date).getFullYear()}</span>}
      </header>
      <textarea
        ref={area}
        className={`writing hand-${day.hand} ink-${day.ink}`}
        value={page.text}
        readOnly={readOnly || tool !== 'write'}
        tabIndex={readOnly || tool !== 'write' ? -1 : 0}
        spellCheck={false}
        dir="auto"
        placeholder={hint}
        aria-label={`Write on page ${index + 1}`}
        onFocus={() => tools?.onFocusPage(index)}
        onKeyDown={onKeyDown}
        onCompositionStart={() => (composing.current = true)}
        onCompositionEnd={(e) => {
          composing.current = false
          tools?.onText(index, e.currentTarget.value, e.currentTarget.selectionStart)
        }}
        onChange={(e) => {
          if (composing.current) tools?.onEdit(index, (p) => ({ ...p, text: e.target.value }), false)
          else tools?.onText(index, e.target.value, e.target.selectionStart)
        }}
        onScroll={(e) => (e.currentTarget.scrollTop = 0)}
      />
      {page.photos.map((photo) => (
        <PhotoPiece
          key={photo.id}
          photo={photo}
          readOnly={readOnly}
          movable={!readOnly && tool === 'write'}
          selected={selected === photo.id}
          onSelect={() => setSelected(photo.id)}
          onChange={(patch, first) =>
            tools?.onEdit(index, (p) => ({ ...p, photos: p.photos.map((x) => (x.id === photo.id ? { ...x, ...patch } : x)) }), first)
          }
          onRemove={() => tools?.onEdit(index, (p) => ({ ...p, photos: p.photos.filter((x) => x.id !== photo.id) }), true)}
        />
      ))}
      <svg className="ink" viewBox="0 0 540 660" aria-hidden="true">
        {page.strokes.map((s) => (
          <InkStroke key={s.id} stroke={s} />
        ))}
        {live ? <path className={`ink-${live.ink}`} d={inkPath(live, false)} /> : null}
      </svg>
      <span className="page-number">{index + 1}</span>
    </section>
  )
}
