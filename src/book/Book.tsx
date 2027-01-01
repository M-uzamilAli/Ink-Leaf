import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { BookmarkPlus } from 'lucide-react'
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
  /** It lies between the pages that are open. */
  here: boolean
  /** The page it marks, in words. Null when it marks none. */
  place: string | null
  onPut: () => void
  onGo: () => void
  onTakeOut: () => void
}

interface Props extends Omit<ComponentProps<typeof Spread>, 'marked'> {
  cover: CoverState
  title: ReactNode
  onOpen: () => void
  ribbon: Ribbon
}

export function Book({ cover, title, onOpen, ribbon, ...spread }: Props) {
  const { day, page, single, turner } = spread
  const stage = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.8)
  const width = single ? HALF + 16 : HALF * 2
  const shut = cover !== 'open'
  const tail = ribbon.here
    ? { name: 'Take the bookmark out', act: ribbon.onTakeOut }
    : ribbon.place
      ? { name: `Go to your bookmark: ${ribbon.place}`, act: ribbon.onGo }
      : { name: 'Bookmark this page', act: ribbon.onPut }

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

  const leaf = ({ direction, to }: Job) => {
    const left = to.page & ~1
    const still = (index: number) => <Page day={to.day} index={index} />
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
            <Spread {...spread} marked={ribbon.here} />
            <button className={`ribbon${ribbon.place ? '' : ' is-loose'}`} aria-label={tail.name} title={tail.name} onClick={tail.act} />
            {ribbon.place && !ribbon.here ? (
              <button className="ribbon-move" aria-label="Move the bookmark to this page" title="Move the bookmark to this page" onClick={ribbon.onPut}>
                <BookmarkPlus aria-hidden="true" />
              </button>
            ) : null}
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
                    <Page day={day} index={page & ~1} />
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
