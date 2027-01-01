import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Contents } from '../diary/contents'
import { PAGE_H, PAGE_W, type Day } from '../diary/types'
import { keepOnSpine, type Vec } from './fold'
import type { LeafHandle } from './Leaf'
import type { Sound } from './sound'

export interface View {
  day: Day
  page: number
  /** Set when this is the front of the book, where `page` 0 is the month and 1 the index. */
  contents?: Contents
}
export type Direction = 1 | -1
export interface Job {
  direction: Direction
  to: View
}

interface Options {
  single: boolean
  /** Saves and loads whatever lies in that direction. Null when there is nothing there. */
  prepare: (direction: Direction) => Promise<View | null>
  /** Makes the turned-to page the open one. False when the current page could not be saved. */
  commit: (to: View) => Promise<boolean>
  onSound: (sound: Sound, seconds?: number) => void
}

type Phase = 'idle' | 'held' | 'moving'

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2)
/** A press that moves less than this is not a drag. */
const SLOP = 6
/** Near a corner, the corner itself is what gets picked up. */
const grip = (y: number) => (y > PAGE_H - 110 ? PAGE_H : y < 110 ? 0 : y)

/** Everything about a page in motion: following the hand, and falling either way. */
export function useTurn({ single, prepare, commit, onSound }: Options) {
  const [job, setJob] = useState<Job | null>(null)
  const leaf = useRef<LeafHandle>(null)
  const options = useRef({ single, prepare, commit, onSound })
  options.current = { single, prepare, commit, onSound }
  const m = useRef({
    phase: 'idle' as Phase,
    job: null as Job | null,
    /** Goes up whenever a newer movement takes over, so older ones stop. */
    turn: 0,
    frame: 0,
    edge: [PAGE_W, PAGE_H] as Vec,
    start: [PAGE_W, PAGE_H] as Vec,
    done: [-PAGE_W, PAGE_H] as Vec,
    held: [PAGE_W, PAGE_H] as Vec,
    goal: [PAGE_W, PAGE_H] as Vec,
  })

  const paint = () => {
    const s = m.current
    s.held = keepOnSpine(s.held, s.edge)
    leaf.current?.paint(s.held, s.edge)
  }

  const clear = useCallback(() => {
    const s = m.current
    s.turn++
    cancelAnimationFrame(s.frame)
    s.phase = 'idle'
    s.job = null
    setJob(null)
  }, [])

  const mount = (next: Job, y: number) => {
    const s = m.current
    // With one page showing, turning back brings the earlier sheet in from outside on the left.
    const arriving = options.current.single && next.direction === -1
    const x = next.direction === 1 || arriving ? PAGE_W : -PAGE_W
    s.edge = [x, y]
    s.start = arriving ? [-PAGE_W, y] : [x, y]
    s.done = arriving ? [PAGE_W, y] : [-x, y]
    s.held = [...s.start]
    s.goal = [...s.start]
    s.job = next
    flushSync(() => setJob(next))
    paint()
  }

  /** The paper trails slightly behind the hand, which is what gives it weight. */
  const follow = (stiffness: number) => {
    const s = m.current
    cancelAnimationFrame(s.frame)
    let last = performance.now()
    const step = (now: number) => {
      const k = calm() ? 1 : 1 - Math.exp((-stiffness * Math.min(50, now - last)) / 1000)
      last = now
      s.held = [s.held[0] + (s.goal[0] - s.held[0]) * k, s.held[1] + (s.goal[1] - s.held[1]) * k]
      paint()
      s.frame = requestAnimationFrame(step)
    }
    s.frame = requestAnimationFrame(step)
  }

  const glide = (to: Vec, ms: number, lift = 0) =>
    new Promise<boolean>((resolve) => {
      const s = m.current
      const mine = s.turn
      cancelAnimationFrame(s.frame)
      const from: Vec = [...s.held]
      const up = s.edge[1] > PAGE_H / 2 ? -lift : lift
      const began = performance.now()
      const finish = () => {
        s.held = [...to]
        paint()
        resolve(true)
      }
      if (calm()) return finish()
      const step = (now: number) => {
        if (s.turn !== mine) return resolve(false)
        const t = Math.max(0, Math.min(1, (now - began) / ms))
        if (t === 1) return finish()
        const k = ease(t)
        s.held = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k + up * Math.sin(Math.PI * k)]
        paint()
        s.frame = requestAnimationFrame(step)
      }
      s.frame = requestAnimationFrame(step)
    })

  const share = (to: Vec) => Math.min(1, Math.abs(m.current.held[0] - to[0]) / (2 * PAGE_W))

  const complete = async (lift: number) => {
    const s = m.current
    s.phase = 'moving'
    const to = s.job!.to
    const ms = 220 + 520 * share(s.done)
    options.current.onSound('turn', ms / 1000)
    if (!(await glide(s.done, ms, lift))) return
    await options.current.commit(to)
    clear()
  }

  const fallBack = async () => {
    const s = m.current
    s.phase = 'moving'
    const ms = 160 + 320 * share(s.start)
    options.current.onSound('drop', ms / 1000)
    if (await glide(s.start, ms)) clear()
  }

  /** Turns to a page that is already loaded, such as one picked in the index. */
  const play = useCallback(async (to: View, direction: Direction) => {
    const s = m.current
    if (s.phase === 'held' || s.phase === 'moving') return
    s.phase = 'moving'
    if (calm()) {
      options.current.onSound('turn', 0.4)
      await options.current.commit(to)
      return clear()
    }
    mount({ direction, to }, PAGE_H)
    await complete(150)
  }, [clear])

  const go = useCallback(
    async (direction: Direction) => {
      const s = m.current
      if (s.phase === 'held' || s.phase === 'moving') return
      const turn = ++s.turn
      const to = await options.current.prepare(direction)
      if (to && turn === s.turn) await play(to, direction)
    },
    [play],
  )

  /**
   * Takes hold of the page. Once the hand moves, the paper follows it until it is let go.
   * `toPaper` turns a pointer position into paper units, measured from the spine.
   */
  const grab = (direction: Direction, e: { clientX: number; clientY: number; pointerId: number }, toPaper: (e: { clientX: number; clientY: number }) => Vec, tapTurns = true) => {
    const s = m.current
    if (s.phase === 'held' || s.phase === 'moving') return
    const first = toPaper(e)
    const gain = options.current.single ? 2 : 1
    let view: View | null = null
    s.phase = 'held'
    let now = first
    let speed = 0
    let last = performance.now()
    let released: 'let go' | 'cancelled' | null = null
    let travelled = 0

    const aim = () => {
      s.goal = [s.start[0] + (now[0] - first[0]) * gain, s.start[1] + (now[1] - first[1])]
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      const next = toPaper(ev)
      const t = performance.now()
      speed = speed * 0.6 + ((next[0] - now[0]) / Math.max(1, t - last)) * 0.4
      last = t
      now = next
      travelled = Math.max(travelled, Math.hypot(now[0] - first[0], now[1] - first[1]))
      if (travelled < SLOP) return
      lift()
      if (s.job) aim()
    }
    /** The paper stays flat until the hand really moves, or a tap asks for the whole turn. */
    const lift = () => {
      if (s.job || !view || (travelled < SLOP && !released)) return
      if (released === 'cancelled' || (travelled < SLOP && !tapTurns)) return clear()
      mount({ direction, to: view }, grip(first[1]))
      if (!released) options.current.onSound('lift')
      view = null
      aim()
      follow(24)
    }
    const decide = () => {
      if (released === 'cancelled') return void fallBack()
      if (travelled < SLOP) return void (tapTurns ? complete(150) : fallBack())
      const flung = performance.now() - last < 90 ? -speed * direction : 0
      const gone = Math.abs(s.goal[0] - s.start[0]) / (2 * PAGE_W)
      const right = (s.goal[0] - s.start[0]) * direction < 0
      if (right && flung > -0.25 && (flung > 0.45 || gone > 0.42)) void complete(0)
      else void fallBack()
    }
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      released = ev.type === 'pointercancel' ? 'cancelled' : 'let go'
      if (travelled >= SLOP || !s.job) lift()
      if (s.job) decide()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)

    const turn = ++s.turn
    void options.current.prepare(direction).then((to) => {
      if (turn !== s.turn) return
      if (!to) return clear()
      view = to
      lift()
      if (released && s.job) decide()
    })
  }

  useEffect(() => () => cancelAnimationFrame(m.current.frame), [])

  return { job, leaf, play, go, grab }
}

export type Turner = ReturnType<typeof useTurn>
