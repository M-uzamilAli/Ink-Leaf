import { memo, useMemo } from 'react'
import { fromKey, longDate } from '../diary/day'
import { styledOf } from '../diary/styled'
import { PAGE_W, type Day } from '../diary/types'
import { gapsOn, type Gap } from './around'
import { Things } from './Things'
import { Writing, type CaretRequest, type WritingTools } from './Writing'

interface Props {
  day: Day
  index: number
  /** Distance from the left of the container. */
  left?: number
  hint?: string
  caret?: CaretRequest | null
  rubbed?: Set<number>
  /** Without these it is a still picture, used while a sheet is turning. */
  tools?: WritingTools
}

/** One side of a sheet of paper, with its date and typed text. */
export const Page = memo(function Page({ day, index, left = 0, hint, caret, rubbed, tools }: Props) {
  const page = day.pages[index]
  const { ink, hand } = day
  const text = useMemo(() => page && styledOf(page, { ink, hand }), [page, ink, hand])
  const gapKey = JSON.stringify(gapsOn(day.pages, index))
  const gaps = useMemo<Gap[]>(() => JSON.parse(gapKey), [gapKey])
  const isLeft = index % 2 === 0
  const side = isLeft ? 'left' : 'right'
  if (!text) return <section className={`page ${side}`} style={{ left }} />

  return (
    <section className={`page ${side}`} style={{ left }} data-page={index} aria-label={`${longDate(day.date)}, page ${index + 1}`}>
      <header className={`page-head hand-${hand}`}>
        {isLeft ? <h1>{longDate(day.date)}</h1> : <span>{fromKey(day.date).getFullYear()}</span>}
      </header>
      <Writing index={index} text={text} gaps={gaps} hint={hint} hintHand={hand} caret={caret} rubbed={rubbed} tools={tools} />
      <span className="page-number">{index + 1}</span>
      {tools ? null : <Things day={day} page={index} />}
    </section>
  )
})

/** The bare side of a sheet, seen when only one page is showing. */
export const BlankPage = () => <section className="page left" style={{ width: PAGE_W }} />
