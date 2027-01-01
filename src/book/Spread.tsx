import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useRef, useState, type DragEvent, type MouseEvent, type PointerEvent } from 'react'
import type { Apart } from '../diary/contents'
import { newId } from '../diary/day'
import { acrossX } from '../diary/place'
import { PAGE_W, type Day, type InkKey, type Nib, type PageData, type Point, type Rubber, type Shape, type Stroke, type Tool } from '../diary/types'
import { Cloth } from './Cloth'
import type { Vec } from './fold'
import { lettersOn } from './editing'
import { dip } from './curve'
import { isGone, isTouched, rubStroke, smooth } from './ink'
import { InkLine } from './InkLine'
import { ApartPage } from './ApartPage'
import type { OwnerActions } from './NamePage'
import type { Owner } from './Nameplate'
import { Page } from './Page'
import { shapePoints, wavy } from './shapes'
import { Things, type ThingActions } from './Things'
import { RUB_S, type Sound } from './sound'
import { headOn, tidy } from './tidy'
import type { Direction, Turner } from './useTurn'
import type { CaretRequest, WritingTools } from './Writing'

export interface SpreadTools {
  tool: Tool
  nib: Nib
  shape: Shape
  rubber: Rubber
  ink: InkKey
  page: WritingTools
  caret: CaretRequest | null
  things: ThingActions
  onPages: (change: (pages: PageData[]) => PageData[], undoable: boolean) => void
  /** Takes letters off the pages they are on. */
  onRubOut: (letters: Map<number, Set<number>>, undoable: boolean) => void
  onSound: (sound: Sound, seconds?: number, strength?: number) => void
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
  /** The ribbon lies here. */
  marked: boolean
  /** Set when the book lies open at its front or its last page instead of at a day. Nothing is written or drawn there. */
  apart: Apart | null
  onPick: (date: string) => void
  onMonth: (month: string) => void
  owner: Owner
  naming: OwnerActions
}

// Once a stylus is seen, fingers and palms stop drawing.
let stylusSeen = false

/** The open pages. One surface takes the pen, so a line can run from one page to the other. */
export function Spread({ day, page, single, tools, turner, hints, back, forward, addsPages, marked, apart, onPick, onMonth, owner, naming }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const ring = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState<Omit<Stroke, 'id'> | null>(null)
  const [rubbed, setRubbed] = useState<Map<number, Set<number>> | null>(null)
  const tool = apart ? 'read' : tools.tool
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
    const { size, line: kind } = tools.nib
    // With a stylus you can jot while typing; that is always done by hand.
    const shape = tool === 'pen' ? tools.shape : 'free'
    let line: Omit<Stroke, 'id'> = {
      ink: tools.ink,
      size,
      pressed: stylus && e.pressure > 0 && e.pressure !== 0.5,
      points: [[start[0] - shift, start[1], e.pressure || 0.5]],
      ...(kind === 'dashed' || kind === 'dotted' ? { dash: kind } : {}),
    }
    /** What ends up on the paper: the hand's own path, or the shape it pulls out. */
    const finished = (): Omit<Stroke, 'id'> => {
      const { points } = line
      if (shape !== 'free') {
        const exact = shapePoints(shape, points[0], points.at(-1)!, size, even)
        return { ...line, ruled: true, pressed: false, points: kind === 'wavy' ? wavy(exact, size) : exact }
      }
      return kind === 'wavy' ? { ...line, ruled: true, pressed: false, points: wavy(smooth(line), size) } : line
    }
    let even = e.shiftKey
    const show = () => {
      const now = finished()
      setLive({ ...now, points: now.points.map(([x, y, p]): Point => [x + shift, y, p]) })
    }
    show()
    track(
      e,
      (ev) => {
        const batch = ev.getCoalescedEvents?.() ?? []
        const added = (batch.length ? batch : [ev]).map((p): Point => {
          const [x, y] = at(p)
          return [Math.round((x - shift) * 10) / 10, Math.round(y * 10) / 10, Math.round(p.pressure * 100) / 100]
        })
        even = ev.shiftKey
        line = { ...line, points: shape === 'free' ? [...line.points, ...added] : [line.points[0], added.at(-1)!] }
        show()
      },
      () => {
        setLive(null)
        const still = line.points.every((p) => Math.hypot(p[0] - line.points[0][0], p[1] - line.points[0][1]) < 3)
        // In writing mode a stylus tap means "type here", not "leave a dot".
        if (still && tool === 'write') return root.current?.querySelector<HTMLElement>(`[data-page='${owner}'] .writing`)?.focus()
        const done = finished()
        // A tap is too small to hold a shape.
        if (!done.points.length || (still && shape !== 'free')) return
        const id = newId()
        const redraw = (change: (strokes: Stroke[]) => Stroke[]) => tools.onPages((all) => all.map((p, i) => (i === owner ? { ...p, strokes: change(p.strokes) } : p)), true)
        redraw((strokes) => [...strokes, { ...done, id }])
        if (!tools.nib.tidy || shape !== 'free' || tool !== 'pen') return
        // A step of its own, so the first undo brings back what the hand drew.
        const neat = tidy(line.points, size)
        if (neat) return redraw((strokes) => strokes.map((s) => (s.id === id ? { ...done, id, ruled: true, pressed: false, points: kind === 'wavy' ? wavy(neat, size) : neat } : s)))
        const before = day.pages[owner].strokes.at(-1)
        const arrow = headOn(before, line.points)
        if (arrow) redraw((strokes) => strokes.flatMap((s) => (s.id === id ? [] : [s.id === before!.id ? { ...s, points: arrow } : s])))
      },
    )
  }

  /** Lines lose the part under the eraser at once. Letters vanish one by one, and leave the page when the eraser lifts. */
  const erase = (e: PointerEvent) => {
    const { size: reach, whole, takes } = tools.rubber
    const [acrossPad, downPad] = [Math.max(1, 3 + (reach - 10) * 0.7), Math.max(7, reach + 2)]
    let last = at(e)
    let touched = false
    let drawn = false
    let heard = 0
    const pagesOfWords = takes === 'drawings' ? [] : [...root.current!.querySelectorAll<HTMLElement>('[data-page] .writing')]
    const words = pagesOfWords.map((el) => {
      const page = Number(el.closest<HTMLElement>('[data-page]')!.dataset.page)
      return {
        page,
        gone: new Set<number>(),
        letters: lettersOn(el).map((l) => {
          const [left, middle] = at({ clientX: l.left, clientY: l.middle })
          return { ...l, left, middle: middle + dip(page, left - acrossX(page, 0)), right: at({ clientX: l.right, clientY: 0 })[0] }
        }),
      }
    })
    /** Rubbing is heard for as long as the hand moves, and louder when it moves fast. Taking something whole is heard once. */
    const sound = (kind: 'rub' | 'whisk', strength?: number) => {
      const now = performance.now()
      if (now - heard < (RUB_S * 1000) / 2) return
      heard = now
      tools.onSound(kind, 0, strength)
    }
    /** Checks the whole path since the last report, so a fast flick can't jump over anything. */
    const rub = (to: Vec) => {
      const from = last
      last = to
      let taken = false
      tools.onPages((all) => {
        let hit = false
        const next = all.map((p, i) => {
          if (i >> 1 !== first >> 1 || takes === 'words') return p
          const shift = acrossX(i, 0)
          const [a, b]: [Vec, Vec] = [[from[0] - shift, from[1]], [to[0] - shift, to[1]]]
          const strokes = whole ? p.strokes.filter((s) => !isTouched(s, a, b, reach)) : p.strokes.map((s) => rubStroke(s, a, b, reach))
          if (strokes.length === p.strokes.length && strokes.every((s, n) => s === p.strokes[n])) return p
          hit = true
          return { ...p, strokes }
        })
        // Undo steps back to just before the eraser came down.
        if (!hit) return all
        drawn = true
        taken = true
        return next
      }, !touched)
      touched ||= drawn
      const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 4))
      let found = false
      for (const { letters, gone } of words)
        for (const [i, l] of letters.entries()) {
          if (gone.has(l.at)) continue
          for (let k = 0; k <= steps; k++) {
            const x = from[0] + ((to[0] - from[0]) * k) / steps
            const y = from[1] + ((to[1] - from[1]) * k) / steps
            if (x < l.left - acrossPad || x > l.right + acrossPad || Math.abs(y - l.middle) > downPad) continue
            let [a, b] = [i, i]
            // Letters with nothing between them are one word.
            while (whole && a && letters[a - 1].at + letters[a - 1].n === letters[a].at) a--
            while (whole && letters[b + 1]?.at === letters[b].at + letters[b].n) b++
            for (let n = letters[a].at; n < letters[b].at + letters[b].n; n++) gone.add(n)
            found = true
            break
          }
        }
      if (whole && (taken || found)) sound('whisk')
      if (found) setRubbed(new Map(words.map((w) => [w.page, new Set(w.gone)])))
    }
    rub(last)
    let moved = performance.now()
    track(
      e,
      (ev) => {
        const to = at(ev)
        const far = Math.hypot(to[0] - last[0], to[1] - last[1])
        if (far < 1.5) return
        const now = performance.now()
        if (!whole) sound('rub', Math.min(1, 0.3 + (0.45 * far) / Math.max(4, now - moved)))
        moved = now
        rub(to)
      },
      () => {
        if (drawn) {
          tools.onPages((all) => {
            const next = all.map((p) => (p.strokes.some(isGone) ? { ...p, strokes: p.strokes.filter((s) => !isGone(s)) } : p))
            return next.some((p, i) => p !== all[i]) ? next : all
          }, false)
        }
        const rubbedOut = words.filter((w) => w.gone.size)
        if (rubbedOut.length) tools.onRubOut(new Map(rubbedOut.map((w) => [w.page, w.gone])), !touched)
        setRubbed(null)
      },
    )
  }

  /** A ring under the eraser shows how much it takes. */
  const showRing = (e: PointerEvent) => {
    if (!ring.current) return
    const [x, y] = at(e)
    ring.current.style.translate = `${x - origin}px ${y}px`
    ring.current.style.opacity = (e.target as Element).closest('.edge') ? '0' : '1'
  }
  const hideRing = () => void (ring.current && (ring.current.style.opacity = '0'))

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    showRing(e)
    if (e.button > 0 && e.button !== 5) return
    const target = e.target as Element
    if (target.closest('.edge')) return
    const [x] = at(e)
    if (!apart) tools.page.onFocusPage(pageAt(x))
    const stylus = e.pointerType === 'pen'
    if (stylus) stylusSeen = true
    if (tools.things.movable && target.closest('.photo')) return

    if (tool === 'read' || (e.pointerType === 'touch' && (tool === 'write' || stylusSeen))) {
      // While reading, or with a finger, moving sideways takes the page with it. A tap still places the cursor.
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
      onPointerMove={showRing}
      onPointerLeave={hideRing}
      onPointerUp={(e) => e.pointerType === 'touch' && hideRing()}
      onMouseDown={(e) => (tool === 'pen' || tool === 'eraser') && e.preventDefault()}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e: DragEvent) => {
        const files = [...e.dataTransfer.files]
        if (!files.length) return
        e.preventDefault()
        if (apart) return
        const [x, y] = at(e)
        const index = pageAt(x)
        tools.onDropFiles(index, files, x - acrossX(index, 0), y)
      }}
    >
      {apart ? <ApartPage apart={apart} index={first} onPick={onPick} onMonth={onMonth} owner={owner} naming={naming} /> : <Page key={day.date + first} day={day} index={first} hint={hints?.[first % 2]} caret={tools.caret} rubbed={rubbed?.get(first)} tools={tools.page} />}
      {single ? null : apart ? <ApartPage apart={apart} index={1} left={PAGE_W} onPick={onPick} onMonth={onMonth} owner={owner} naming={naming} /> : <Page key={day.date + (first + 1)} day={day} index={first + 1} left={PAGE_W} hint={hints?.[1]} caret={tools.caret} rubbed={rubbed?.get(first + 1)} tools={tools.page} />}
      {back ? <div className="edge back" {...edge(-1)} /> : null}
      {forward ? <div className="edge forward" {...edge(1)} /> : null}
      {apart ? null : (
        <>
          <Cloth key={`ribbon ${day.date} ${first}`} part="page" lies={marked} left={single ? 0 : PAGE_W} />
          <Things key={`things ${day.date} ${first >> 1}`} day={day} page={first} actions={tools.things} />
        </>
      )}
      {tool === 'eraser' ? <div ref={ring} className="rubber-ring" style={{ width: tools.rubber.size * 2, height: tools.rubber.size * 2, margin: -tools.rubber.size, opacity: 0 }} /> : null}
      {live ? (
        <svg className="ink" style={{ left: -origin }} viewBox="0 0 1080 660" aria-hidden="true">
          <InkLine stroke={live} drawing />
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
