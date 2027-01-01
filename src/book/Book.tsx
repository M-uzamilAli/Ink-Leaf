import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Day } from '../diary/types'
import { Page, type PageTools } from './Page'

export interface View {
  day: Day
  page: number
}
export interface Turn {
  direction: 1 | -1
  from: View
  to: View
}
export type CoverState = 'closed' | 'opening' | 'open'

const HALF = 556
const HEIGHT = 692
const RIBBON = 26
const LINE = 33

interface Props {
  view: View
  turn: Turn | null
  cover: CoverState
  single: boolean
  tools: PageTools
  hints: [string, string] | null
  title: ReactNode
  onOpen: () => void
  onToday: () => void
  /** What turning each way leads to, or null when there is nowhere to go. */
  back: string | null
  forward: string | null
  addsPages: boolean
  onBack: () => void
  onForward: () => void
}

export function Book({ view, turn, cover, single, tools, hints, title, onOpen, onToday, back, forward, addsPages, onBack, onForward }: Props) {
  const stage = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.8)
  const width = single ? HALF + 16 : HALF * 2

  useLayoutEffect(() => {
    const el = stage.current!
    const fit = () => {
      const room = Math.min(el.clientWidth / width, el.clientHeight / (HEIGHT + RIBBON), 1.7)
      // Whole screen pixels per ruled line, so every line on the page looks equally thick.
      const dots = LINE * devicePixelRatio
      setScale(Math.max(1, Math.floor(room * dots)) / dots)
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(el)
    return () => watch.disconnect()
  }, [width])

  const sides = (v: View) => [v.page & ~1, (v.page & ~1) + 1] as const
  const still = (v: View, side: 0 | 1) => <Page day={v.day} index={sides(v)[side]} />
  const live = (index: number) => <Page key={view.day.date + index} day={view.day} index={index} hint={hints?.[index % 2]} tools={tools} />
  const shut = cover !== 'open'

  let left: ReactNode = null
  let right: ReactNode
  if (single) right = live(view.page)
  else if (turn) {
    const forward = turn.direction === 1
    left = still(forward ? turn.from : turn.to, 0)
    right = still(forward ? turn.to : turn.from, 1)
  } else {
    left = live(sides(view)[0])
    right = live(sides(view)[1])
  }

  return (
    <div className="stage" ref={stage}>
      <div style={{ width: width * scale, height: (HEIGHT + RIBBON) * scale }}>
        <div className={`book is-${cover}${single ? ' is-single' : ''}`} style={{ width, height: HEIGHT, transform: `scale(${scale})` }}>
          <div className="book-body" inert={shut || !!turn}>
            {single ? null : <div className="half left">{left}</div>}
            <div className="half right">{right}</div>
            <button className="ribbon" aria-label="Go to today" title="Today" onClick={onToday} />
            {back && !turn ? (
              <button className="corner back" aria-label={back} title={back} onClick={onBack}>
                <ChevronLeft aria-hidden="true" />
              </button>
            ) : null}
            {forward && !turn ? (
              <button className="corner forward" aria-label={forward} title={forward} onClick={onForward}>
                {addsPages ? <Plus aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
              </button>
            ) : null}
            {turn && !single ? (
              <div className={`leaf ${turn.direction === 1 ? 'forward' : 'back'}`} aria-hidden="true">
                <div className="face front">{still(turn.direction === 1 ? turn.from : turn.to, 1)}</div>
                <div className="face behind">{still(turn.direction === 1 ? turn.to : turn.from, 0)}</div>
              </div>
            ) : null}
          </div>
          {shut ? (
            <div className="leaf cover-leaf">
              <button className="face front cover-front" onClick={onOpen} aria-label="Open the diary" disabled={cover === 'opening'}>
                {title}
              </button>
              <div className="face behind half left" aria-hidden="true">
                {single ? null : still(view, 0)}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
