import { useEffect, useLayoutEffect, useRef } from 'react'
import { catchUp, replace, type Styled } from '../diary/styled'
import type { HandKey, Pen } from '../diary/types'
import type { Gap } from './around'
import { offsetAt, paintText, select, selectionIn } from './editing'

export interface WritingTools {
  typing: boolean
  /** The pen in your hand: new words are written with it. */
  pen: Pen
  onText: (page: number, text: Styled, caret: number) => void
  /** Remembers which words are chosen, so a pen picked from the tray can go over them. */
  onSelect: (page: number, from: number, to: number) => void
  onBackToPrevious: (page: number) => void
  onFocusPage: (page: number) => void
}

export interface CaretRequest {
  page: number
  caret: number
  /** Set when words should stay selected. */
  to?: number
}

interface Props {
  index: number
  text: Styled
  /** Parts of the lines taken up by photos. */
  gaps: Gap[]
  hint?: string
  hintHand: HandKey
  caret?: CaretRequest | null
  tools?: WritingTools
}

/**
 * The typed text of one page.
 * The browser never edits it directly: each edit is worked out on our own copy of the text and painted back,
 * which is what lets every word keep its own ink and handwriting.
 */
export function Writing({ index, text, gaps, hint, hintHand, caret, tools }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const painted = useRef<{ text: Styled; gaps: Gap[] } | null>(null)
  const composing = useRef(false)
  const typing = !!tools?.typing
  const now = useRef({ index, text, tools })
  now.current = { index, text, tools }

  useLayoutEffect(() => {
    const el = root.current!
    if (composing.current || (painted.current?.text === text && painted.current.gaps === gaps)) return
    const focused = document.activeElement === el
    const kept = focused ? selectionIn(el) : null
    paintText(el, text, gaps)
    painted.current = { text, gaps }
    if (kept) select(el, Math.min(kept[0], text.text.length), Math.min(kept[1], text.text.length))
  })

  useLayoutEffect(() => {
    if (caret?.page !== index || !root.current) return
    root.current.focus({ preventScroll: true })
    select(root.current, caret.caret, caret.to)
  }, [caret, index])

  useEffect(() => {
    const el = root.current!
    if (!typing) return

    const change = (from: number, to: number, added: string) => {
      const { text: old, tools: t, index: page } = now.current
      if (from === to && !added) return
      t!.onText(page, replace(old, from, to, added, t!.pen), from + added.length)
    }

    /** The keyboard changed the page by itself; bring our copy in line, then paint it again. */
    const readBack = () => {
      const { text: old, tools: t, index: page } = now.current
      const at = selectionIn(el)?.[1]
      const seen = el.textContent ?? ''
      painted.current = null
      t!.onText(page, catchUp(old, seen, t!.pen), at ?? seen.length)
    }

    const beforeInput = (e: InputEvent) => {
      if (e.inputType === 'insertCompositionText' || composing.current) return
      e.preventDefault()
      const target = e.getTargetRanges()[0]
      const chosen = selectionIn(el)
      const [from, to] = target
        ? [offsetAt(el, target.startContainer, target.startOffset), offsetAt(el, target.endContainer, target.endOffset)]
        : (chosen ?? [0, 0])
      if (e.inputType.startsWith('delete')) {
        if (from === to && from === 0 && e.inputType === 'deleteContentBackward') now.current.tools!.onBackToPrevious(now.current.index)
        else change(from, to, '')
      } else if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') change(from, to, '\n')
      else if (e.inputType.startsWith('insert')) {
        change(from, to, (e.data ?? e.dataTransfer?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n'))
      }
    }
    const start = () => (composing.current = true)
    const end = () => {
      composing.current = false
      readBack()
    }
    const input = () => {
      if (!composing.current) readBack()
    }
    const paste = (e: ClipboardEvent) => {
      const pasted = e.clipboardData?.getData('text/plain')
      const at = selectionIn(el)
      e.preventDefault()
      if (pasted && at) change(at[0], at[1], pasted.replace(/\r\n?/g, '\n'))
    }
    const cut = (e: ClipboardEvent) => {
      const at = selectionIn(el)
      e.preventDefault()
      if (!at || at[0] === at[1]) return
      e.clipboardData?.setData('text/plain', now.current.text.text.slice(...at))
      change(at[0], at[1], '')
    }
    const selected = () => {
      const at = selectionIn(el)
      if (at) now.current.tools!.onSelect(now.current.index, ...at)
    }

    el.addEventListener('beforeinput', beforeInput)
    el.addEventListener('compositionstart', start)
    el.addEventListener('compositionend', end)
    el.addEventListener('input', input)
    el.addEventListener('paste', paste)
    el.addEventListener('cut', cut)
    document.addEventListener('selectionchange', selected)
    return () => {
      el.removeEventListener('beforeinput', beforeInput)
      el.removeEventListener('compositionstart', start)
      el.removeEventListener('compositionend', end)
      el.removeEventListener('input', input)
      el.removeEventListener('paste', paste)
      el.removeEventListener('cut', cut)
      document.removeEventListener('selectionchange', selected)
    }
  }, [typing])

  return (
    <>
      {hint && !text.text ? (
        <p className={`hint hand-${hintHand}`} aria-hidden="true">
          {hint}
        </p>
      ) : null}
      <div
        ref={root}
        className="writing"
        contentEditable={typing}
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-readonly={!typing}
        aria-label={`Write on page ${index + 1}`}
        aria-placeholder={hint}
        spellCheck={false}
        dir="auto"
        onFocus={() => tools?.onFocusPage(index)}
        onScroll={(e) => (e.currentTarget.scrollTop = 0)}
      />
    </>
  )
}
