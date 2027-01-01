import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { PAGE_H, PAGE_W, type Day } from '../diary/types'
import { keepOnSpine, type Vec } from './fold'
import type { LeafHandle } from './Leaf'

export interface View {
  day: Day
  page: number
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
}

type Phase = 'idle' | 'peek' | 'held' | 'moving'

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2)
/** A press that moves less than this is not a drag. */
const SLOP = 6
/** Near a corner, the corner itself is what gets picked up. */
const grip = (y: number) => (y > PAGE_H - 110 ? PAGE_H : y < 110 ? 0 : y)

/** Everything about a page in motion: lifting under the mouse, following the hand, and falling either way. */
export function useTurn({ single, prepare, commit }: Options) {
  const [job, setJob] = useState<Job | null>(null)
  const leaf = useRef<LeafHandle>(null)
  const options = useRef({ single, prepare, commit })
  options.current = { single, prepare, commit }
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
    leaving: 0,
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
    if (!(await glide(s.done, 220 + 520 * share(s.done), lift))) return
    await options.current.commit(to)
    clear()
  }

  const fallBack = async () => {
    const s = m.current
    s.phase = 'moving'
    if (await glide(s.start, 160 + 320 * share(s.start))) clear()
  }

  /** Turns to a page that is already loaded, such as one picked in the calendar. */
  const play = useCallback(async (to: View, direction: Direction) => {
    const s = m.current
    if (s.phase === 'held' || s.phase === 'moving') return
    clearTimeout(s.leaving)
    if (s.phase === 'peek') clear()
    s.phase = 'moving'
    if (calm()) {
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

  /** The mouse is resting by the edge of the paper: only the nearest corner lifts, just enough to invite a hand. */
  const peek = (direction: Direction, x: number, y: number) => {
    const s = m.current
    if (calm() || options.current.single) return
    clearTimeout(s.leaving)
    const lean = () => {
      const inward = Math.max(0, direction === 1 ? PAGE_W - x : x + PAGE_W)
      const reach = 20 + Math.min(40, inward) * 0.3
      s.goal = [s.start[0] - direction * reach, s.start[1] + (s.edge[1] ? -reach : reach) * 0.8]
    }
    if (s.phase === 'peek' && s.job?.direction === direction) return lean()
    if (s.phase !== 'idle') return
    s.phase = 'peek'
    const turn = ++s.turn
    // A mouse only passing by leaves the paper alone.
    const rested = new Promise((done) => setTimeout(done, 90))
    void Promise.all([options.current.prepare(direction), rested]).then(([to]) => {
      if (turn !== s.turn || s.phase !== 'peek') return
      if (!to) return clear()
      mount({ direction, to }, y > PAGE_H / 2 ? PAGE_H : 0)
      lean()
      follow(9)
    })
  }

  const leave = () => {
    const s = m.current
    if (s.phase !== 'peek') return
    clearTimeout(s.leaving)
    s.leaving = window.setTimeout(() => {
      if (s.phase !== 'peek') return
      if (s.job) void fallBack()
      else clear()
    }, 70)
  }

  /**
   * Takes hold of the page. Once the hand moves, the paper follows it until it is let go.
   * `toPaper` turns a pointer position into paper units, measured from the spine.
   */
  const grab = (direction: Direction, e: { clientX: number; clientY: number; pointerId: number }, toPaper: (e: { clientX: number; clientY: number }) => Vec, tapTurns = true) => {
    const s = m.current
    if (s.phase === 'held' || s.phase === 'moving') return
    clearTimeout(s.leaving)
    const first = toPaper(e)
    const gain = options.current.single ? 2 : 1
    let view: View | null = null
    const ready = s.phase === 'peek' && s.job?.direction === direction
    if (!ready && s.job) clear()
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
      const y = grip(first[1])
      if (s.job && s.edge[1] !== y) view = s.job.to
      else if (s.job) return
      if (!view || (travelled < SLOP && !released)) return
      if (released === 'cancelled' || (travelled < SLOP && !tapTurns)) return clear()
      mount({ direction, to: view }, y)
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

    if (ready) return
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

  const dropPeek = useCallback(() => {
    if (m.current.phase === 'peek') clear()
  }, [clear])

  return { job, leaf, play, go, peek, leave, grab, dropPeek }
}

export type Turner = ReturnType<typeof useTurn>
