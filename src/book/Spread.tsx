import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useRef, useState, type DragEvent, type MouseEvent, type PointerEvent } from 'react'
import { newId } from '../diary/day'
import { acrossX } from '../diary/place'
import { PAGE_W, type Day, type InkKey, type Nib, type PageData, type Point, type Stroke, type Tool } from '../diary/types'
import type { Vec } from './fold'
import { inkPath, touchesStroke } from './ink'
import { Page } from './Page'
import { Things, type ThingActions } from './Things'
import type { Direction, Turner } from './useTurn'
import type { CaretRequest, WritingTools } from './Writing'

export interface SpreadTools {
  tool: Tool
  nib: Nib
  ink: InkKey
  page: WritingTools
  caret: CaretRequest | null
  things: ThingActions
  onPages: (change: (pages: PageData[]) => PageData[], undoable: boolean) => void
  onDropFiles: (page: number, files: File[], x: number, y: number) => void
}

interface Props {
  day: Day
  page: number
  single: boolean
  tools: SpreadTools
  turner: Turner
  hints: [string, string] | null
  /** What turning each way leads to, or null when there is nowhere to go. */
  back: string | null
  forward: string | null
  addsPages: boolean
}

const NIB_SIZE: Record<Nib, number> = { fine: 4, broad: 9 }

// Once a stylus is seen, fingers and palms stop drawing.
let stylusSeen = false

/** The open pages. One surface takes the pen, so a line can run from one page to the other. */
export function Spread({ day, page, single, tools, turner, hints, back, forward, addsPages }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState<Omit<Stroke, 'id'> | null>(null)
  const { tool } = tools
  const first = single ? page : page & ~1
  const width = single ? PAGE_W : 2 * PAGE_W
  /** What the left edge of this surface measures, across both pages. */
  const origin = acrossX(first, 0)

  /** Pointer position measured across both pages. */
  const at = (e: { clientX: number; clientY: number }): Vec => {
    const box = root.current!.getBoundingClientRect()
    const scale = box.width / width
    return [(e.clientX - box.left) / scale + origin, (e.clientY - box.top) / scale]
  }
  const fromSpine = (e: { clientX: number; clientY: number }): Vec => {
    const [x, y] = at(e)
    return [single ? x - origin : x - PAGE_W, y]
  }
  const pageAt = (x: number) => (single ? page : first + (x >= PAGE_W ? 1 : 0))

  /** Follows one pointer until it lifts, wherever on the screen it goes. */
  const track = (e: PointerEvent, move: (ev: globalThis.PointerEvent) => void, end: (ev: globalThis.PointerEvent) => void) => {
    const { pointerId } = e
    const onMove = (ev: globalThis.PointerEvent) => ev.pointerId === pointerId && move(ev)
    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
    }
    const onEnd = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      stop()
      end(ev)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    return stop
  }

  const draw = (e: PointerEvent, stylus: boolean) => {
    const start = at(e)
    const owner = pageAt(start[0])
    const shift = acrossX(owner, 0)
    let line: Omit<Stroke, 'id'> = {
      ink: tools.ink,
      size: NIB_SIZE[tools.nib],
      pressed: stylus && e.pressure > 0 && e.pressure !== 0.5,
      points: [[start[0] - shift, start[1], e.pressure || 0.5]],
    }
    const show = () => setLive({ ...line, points: line.points.map(([x, y, p]): Point => [x + shift, y, p]) })
    show()
    track(
      e,
      (ev) => {
        const batch = ev.getCoalescedEvents?.() ?? []
        const added = (batch.length ? batch : [ev]).map((p): Point => {
          const [x, y] = at(p)
          return [Math.round((x - shift) * 10) / 10, Math.round(y * 10) / 10, Math.round(p.pressure * 100) / 100]
        })
        line = { ...line, points: [...line.points, ...added] }
        show()
      },
      () => {
        setLive(null)
        const still = line.points.every((p) => Math.hypot(p[0] - line.points[0][0], p[1] - line.points[0][1]) < 3)
        // In writing mode a stylus tap means "type here", not "leave a dot".
        if (still && tool === 'write') return root.current?.querySelector<HTMLElement>(`[data-page='${owner}'] .writing`)?.focus()
        tools.onPages((all) => all.map((p, i) => (i === owner ? { ...p, strokes: [...p.strokes, { ...line, id: newId() }] } : p)), true)
      },
    )
  }

  const erase = (e: PointerEvent) => {
    let last = at(e)
    let touched = false
    /** Checks the whole path since the last report, so a fast flick can't jump over a line. */
    const rub = (to: Vec) => {
      const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - last[0], to[1] - last[1]) / 6))
      const path = Array.from({ length: steps }, (_, i) => {
        const t = (i + 1) / steps
        return [last[0] + (to[0] - last[0]) * t, last[1] + (to[1] - last[1]) * t] as const
      })
      last = to
      let hit = false
      tools.onPages((all) => {
        const next = all.map((p, i) => {
          if (i >> 1 !== first >> 1) return p
          const strokes = p.strokes.filter((s) => !path.some(([x, y]) => touchesStroke(s, x - acrossX(i, 0), y)))
          if (strokes.length === p.strokes.length) return p
          hit = true
          return { ...p, strokes }
        })
        return hit ? next : all
      }, !touched)
      // Undo steps back to just before the first line this stroke of the eraser removed.
      touched ||= hit
    }
    rub(last)
    track(e, (ev) => rub(at(ev)), () => undefined)
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button > 0 && e.button !== 5) return
    const target = e.target as Element
    if (target.closest('.edge')) return
    const [x] = at(e)
    tools.page.onFocusPage(pageAt(x))
    const stylus = e.pointerType === 'pen'
    if (stylus) stylusSeen = true
    if (tool === 'write' && target.closest('.photo')) return

    if (e.pointerType === 'touch' && (tool === 'write' || stylusSeen)) {
      // A finger moving sideways takes the page with it; a tap still places the cursor.
      const stop = track(
        e,
        (ev) => {
          const dx = ev.clientX - e.clientX
          const dy = ev.clientY - e.clientY
          if (Math.hypot(dx, dy) < 12) return
          stop()
          if (Math.abs(dx) > Math.abs(dy) * 1.2 && (dx < 0 ? forward : back)) turner.grab(dx < 0 ? 1 : -1, ev, fromSpine, false)
        },
        () => undefined,
      )
      return
    }
    if (tool === 'eraser' || (stylus && e.buttons & 32)) {
      e.preventDefault()
      erase(e)
    } else if (tool === 'pen' || stylus) {
      e.preventDefault()
      draw(e, stylus)
    }
  }

  /** Tapping turns the page only on the arrows; along the edges the paper waits to be pulled. */
  const edge = (direction: Direction, arrow = false) => ({
    onPointerEnter: (e: PointerEvent) => e.pointerType === 'mouse' && !e.buttons && turner.peek(direction, ...fromSpine(e)),
    onPointerMove: (e: PointerEvent) => e.pointerType === 'mouse' && !e.buttons && turner.peek(direction, ...fromSpine(e)),
    onPointerLeave: () => turner.leave(),
    onPointerDown: (e: PointerEvent) => void (e.button || turner.grab(direction, e, fromSpine, arrow)),
    // Keeps the typing cursor where it was if the page is put back down.
    onMouseDown: (e: MouseEvent) => e.preventDefault(),
  })
  // A mouse press has already turned the page by the time it becomes a click; this is for the keyboard.
  const byKeyboard = (direction: Direction) => (e: MouseEvent) => {
    if (!e.detail) void turner.go(direction)
  }

  return (
    <div
      ref={root}
      className={`spread tool-${tool}`}
      style={{ width }}
      onPointerDown={onPointerDown}
      onMouseDown={(e) => tool !== 'write' && e.preventDefault()}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e: DragEvent) => {
        const files = [...e.dataTransfer.files]
        if (!files.length) return
        e.preventDefault()
        const [x, y] = at(e)
        const index = pageAt(x)
        tools.onDropFiles(index, files, x - acrossX(index, 0), y)
      }}
    >
      <Page key={day.date + first} day={day} index={first} hint={hints?.[first % 2]} caret={tools.caret} tools={tools.page} />
      {single ? null : <Page key={day.date + (first + 1)} day={day} index={first + 1} left={PAGE_W} hint={hints?.[1]} caret={tools.caret} tools={tools.page} />}
      {back ? <div className="edge back" {...edge(-1)} /> : null}
      {forward ? <div className="edge forward" {...edge(1)} /> : null}
      <Things key={`things ${day.date} ${first >> 1}`} day={day} page={first} actions={tools.things} />
      {live ? (
        <svg className="ink" style={{ left: -origin }} viewBox="0 0 1080 660" aria-hidden="true">
          <path className={`ink-${live.ink}`} d={inkPath(live, false)} />
        </svg>
      ) : null}
      {back ? (
        <button className="edge corner back" aria-label={back} title={back} {...edge(-1, true)} onClick={byKeyboard(-1)}>
          <ChevronLeft aria-hidden="true" />
        </button>
      ) : null}
      {forward ? (
        <button className="edge corner forward" aria-label={forward} title={forward} {...edge(1, true)} onClick={byKeyboard(1)}>
          {addsPages ? <Plus aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
        </button>
      ) : null}
    </div>
  )
}
