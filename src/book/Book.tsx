import { useLayoutEffect, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode } from 'react'
import { BookmarkPlus } from 'lucide-react'
import { Cloth } from './Cloth'
import { ContentsPage } from './ContentsPage'
import { Leaf } from './Leaf'
import { BlankPage, Page } from './Page'
import { Spread } from './Spread'
import type { Job } from './useTurn'

export type CoverState = 'closed' | 'opening' | 'open' | 'closing'

const HALF = 556
const HEIGHT = 692
const RIBBON = 26
const LINE = 33

export interface Ribbon {
  /** Whether it lies between the pages that show this one. */
  liesAt: (date: string, page: number) => boolean
  /** The page it marks, in words. Null when it marks none. */
  place: string | null
  /** Null where there is no page to mark. */
  onPut: (() => void) | null
  onGo: () => void
  onTakeOut: () => void
}

interface Props extends Omit<ComponentProps<typeof Spread>, 'marked'> {
  cover: CoverState
  title: ReactNode
  onOpen: () => void
  ribbon: Ribbon
  /** Turns to the front of the book, or back from it. */
  onIndex: () => void
}

export function Book({ cover, title, onOpen, ribbon, onIndex, ...spread }: Props) {
  const { day, page, single, turner, contents } = spread
  const stage = useRef<HTMLDivElement>(null)
  const tip = useRef<HTMLButtonElement>(null)
  const [scale, setScale] = useState(0.8)
  const width = single ? HALF + 16 : HALF * 2
  const shut = cover !== 'open'
  const here = !contents && ribbon.liesAt(day.date, page)
  const first = single ? page : page & ~1
  const keepCursor = (e: MouseEvent) => e.preventDefault()
  const tail = here
    ? { name: 'Take the bookmark out', act: ribbon.onTakeOut }
    : ribbon.place
      ? { name: `Go to your bookmark: ${ribbon.place}`, act: ribbon.onGo }
      : { name: 'Bookmark this page', act: ribbon.onPut ?? undefined }

  useLayoutEffect(() => {
    const el = stage.current!
    const desk = el.closest<HTMLElement>('.desk')!
    /** How large the book can be with the tools in this place. */
    const roomWith = (tools: 'beside' | 'under') => {
      desk.dataset.tools = tools
      return Math.min(el.clientWidth / width, el.clientHeight / (HEIGHT + RIBBON), 1.7)
    }
    const fit = () => {
      // The tools go where the window has room to spare, which leaves the most for the book.
      const beside = single ? 0 : roomWith('beside')
      const under = roomWith('under')
      const room = beside >= under ? roomWith('beside') : under
      // Whole screen pixels per ruled line, so every line on the page looks equally thick.
      const dots = LINE * devicePixelRatio
      const scale = Math.max(1, Math.floor(room * dots)) / dots
      setScale(scale)
      // The tools lie right beside the book, so they need to know where its edges are.
      const box = el.getBoundingClientRect()
      const [w, h] = [width * scale, HEIGHT * scale]
      const edges = { x: box.left + (box.width - w) / 2, y: box.top + (box.height - h - RIBBON * scale) / 2, w, h }
      for (const [name, v] of Object.entries(edges)) desk.style.setProperty(`--book-${name}`, `${v}px`)
    }
    fit()
    const watch = new ResizeObserver(fit)
    // The desk's outer size stays the same while the two places are tried.
    watch.observe(desk, { box: 'border-box' })
    return () => watch.disconnect()
  }, [width, single])

  const leaf = ({ direction, to }: Job) => {
    const left = to.page & ~1
    const still = (index: number) => to.contents ? <ContentsPage contents={to.contents} index={index} /> : (
      <>
        <Page day={to.day} index={index} />
        {/* The ribbon already lies there when the page comes into view. */}
        {(single || index % 2) && ribbon.liesAt(to.day.date, index) ? <Cloth part="page" lies left={0} /> : null}
      </>
    )
    if (single)
      return direction === 1 ? (
        <Leaf ref={turner.leaf} side={1} under={still(to.page)} back={<BlankPage />} />
      ) : (
        <Leaf ref={turner.leaf} side={1} front={still(to.page)} back={<BlankPage />} />
      )
    return direction === 1 ? (
      <Leaf ref={turner.leaf} side={1} under={still(left + 1)} back={still(left)} />
    ) : (
      <Leaf ref={turner.leaf} side={-1} under={still(left)} back={still(left + 1)} />
    )
  }

  return (
    <div className="stage" ref={stage}>
      <div style={{ width: width * scale, height: (HEIGHT + RIBBON) * scale }}>
        <div className={`book is-${cover}${single ? ' is-single' : ''}`} style={{ width, height: HEIGHT, transform: `scale(${scale})` }}>
          <div className="book-body" inert={shut}>
            {single ? null : <div className="half left" />}
            <div className="half right" />
            <button className="index-tab" aria-pressed={!!contents} title={contents ? 'Back to your page' : 'All your days'} onMouseDown={keepCursor} onClick={onIndex}>
              Index
            </button>
            <Spread {...spread} marked={here} />
            <Cloth key={`tail ${contents ? 'contents' : day.date} ${first}`} part="tail" lies={here} left={single ? 16 : HALF} />
            <button
              ref={tip}
              className={`ribbon${here ? ' is-here' : ribbon.place ? '' : ' is-loose'}`}
              aria-label={tail.name}
              title={tail.name}
              disabled={!tail.act}
              onMouseDown={keepCursor}
              onClick={tail.act}
            />
            {here || !ribbon.onPut ? null : (
              <button
                className="ribbon-put"
                onMouseDown={keepCursor}
                onClick={(e) => {
                  ribbon.onPut!()
                  // This button goes away, so the keyboard moves on to the ribbon.
                  if (!e.detail) tip.current?.focus()
                }}
              >
                <BookmarkPlus aria-hidden="true" />
                <span>
                  <b>{ribbon.place ? 'Move bookmark here' : 'Bookmark this page'}</b>
                </span>
              </button>
            )}
            {turner.job ? leaf(turner.job) : null}
          </div>
          {shut ? (
            <div className="cover-leaf">
              <button className="face front cover-front" onClick={onOpen} aria-label="Open the diary" disabled={cover !== 'closed'}>
                {title}
              </button>
              <div className="face behind half left" aria-hidden="true">
                {single ? null : (
                  <div className="inside">
                    {contents ? <ContentsPage contents={contents} index={0} /> : <Page day={day} index={page & ~1} />}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
