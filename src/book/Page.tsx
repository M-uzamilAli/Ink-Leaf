import { memo, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { fromKey, longDate } from '../diary/day'
import { PAGE_W, type Day } from '../diary/types'
import { Things } from './Things'

export interface CaretRequest {
  page: number
  caret: number
}

export interface PageTools {
  typing: boolean
  caret: CaretRequest | null
  onText: (page: number, text: string, caret: number) => void
  /** Keeps half-typed characters from some keyboards without moving text to the next page yet. */
  onDraft: (page: number, text: string) => void
  onBackToPrevious: (page: number) => void
  onFocusPage: (page: number) => void
}

interface Props {
  day: Day
  index: number
  /** Distance from the left of the container. */
  left?: number
  hint?: string
  /** Without these it is a still picture, used while a sheet is turning. */
  tools?: PageTools
}

/** One side of a sheet of paper, with its date and typed text. */
export const Page = memo(function Page({ day, index, left = 0, hint, tools }: Props) {
  const page = day.pages[index]
  const area = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  const typing = !!tools?.typing

  const caret = tools?.caret
  useLayoutEffect(() => {
    if (caret?.page !== index || !area.current) return
    area.current.focus({ preventScroll: true })
    area.current.setSelectionRange(caret.caret, caret.caret)
  }, [caret, index])

  const isLeft = index % 2 === 0
  const side = isLeft ? 'left' : 'right'
  if (!page) return <section className={`page ${side}`} style={{ left }} />

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget
    if (e.key === 'Backspace' && index > 0 && !el.selectionStart && !el.selectionEnd) {
      e.preventDefault()
      tools!.onBackToPrevious(index)
    }
  }

  return (
    <section className={`page ${side}`} style={{ left }} data-page={index} aria-label={`${longDate(day.date)}, page ${index + 1}`}>
      <header className={`page-head hand-${day.hand}`}>
        {isLeft ? <h1>{longDate(day.date)}</h1> : <span>{fromKey(day.date).getFullYear()}</span>}
      </header>
      <textarea
        ref={area}
        className={`writing hand-${day.hand} ink-${day.ink}`}
        value={page.text}
        readOnly={!typing}
        tabIndex={typing ? 0 : -1}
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
          if (composing.current) tools?.onDraft(index, e.target.value)
          else tools?.onText(index, e.target.value, e.target.selectionStart)
        }}
        onScroll={(e) => (e.currentTarget.scrollTop = 0)}
      />
      <span className="page-number">{index + 1}</span>
      {tools ? null : <Things day={day} page={index} />}
    </section>
  )
})

/** The bare side of a sheet, seen when only one page is showing. */
export const BlankPage = () => <section className="page left" style={{ width: PAGE_W }} />
