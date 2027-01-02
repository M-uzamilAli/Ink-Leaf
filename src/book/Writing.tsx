import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { catchUp, join, part, replace, veil, written, type Styled } from '../diary/styled'
import { LINE_X, type HandKey, type Marks, type Pen } from '../diary/types'
import type { Gap } from './around'
import { dip } from './curve'
import { offsetAt, select, selectionIn } from './editing'
import { holdBelow } from './hold'
import { pageFits, paint, spaceWidth, spotAfter } from './measure'
import { rhythm } from './pace'

const ROW = 33
const LAST_ROW = 15

export interface WritingTools {
  typing: boolean
  /** The pen in your hand: new words are written with it. */
  pen: Pen & Marks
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
  /** Letters under the eraser, hidden until it lifts. */
  rubbed?: Set<number>
  tools?: WritingTools
}

/** Blank room made to put the cursor where there was no text yet. It joins the page only once you write there. */
interface Opening {
  from: Styled
  text: Styled
  at: number
  /** Where the cursor goes if you change your mind. */
  back: number
}

/**
 * The typed text of one page.
 * The browser never edits it directly: each edit is worked out on our own copy of the text and painted back,
 * which is what lets every word keep its own ink and handwriting.
 */
export function Writing({ index, text: page, gaps, hint, hintHand, caret, rubbed, tools }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const painted = useRef<{ text: Styled; gaps: Gap[] } | null>(null)
  const composing = useRef(false)
  const typing = !!tools?.typing
  const [opening, setOpening] = useState<Opening | null>(null)
  const open = opening?.from === page ? opening : null
  const shown = useMemo(() => (rubbed?.size ? veil(page, rubbed) : page), [page, rubbed])
  const text = open?.text ?? shown
  const feel = useRef(rhythm())
  const now = useRef({ index, page, text, gaps, tools, open })
  now.current = { index, page, text, gaps, tools, open }

  useLayoutEffect(() => {
    const el = root.current!
    if (composing.current || (painted.current?.text === text && painted.current.gaps === gaps)) return
    const focused = document.activeElement === el
    const kept = focused ? selectionIn(el) : null
    paint(el, text, gaps)
    painted.current = { text, gaps }
    if (kept) select(el, Math.min(kept[0], text.text.length), Math.min(kept[1], text.text.length))
  })

  useLayoutEffect(() => {
    if (opening) select(root.current!, opening.at)
  }, [opening])

  useLayoutEffect(() => {
    if (caret?.page !== index || !root.current) return
    root.current.focus({ preventScroll: true })
    select(root.current, caret.caret, caret.to)
  }, [caret, index])

  useEffect(() => {
    const el = root.current!
    if (!typing) return

    /** Keeps what stands lower on the page in its place. */
    const settle = (old: Styled, next: Styled, tail: number) => holdBelow(old, next, tail, (s) => spotAfter(s, now.current.gaps).row)

    const change = (from: number, to: number, added: string, typed = false, hold = true) => {
      const { text: old, tools: t, index: page } = now.current
      if (from === to && !added) return
      const opened = now.current.open
      if (opened && !added) {
        flushSync(() => setOpening(null))
        return select(el, opened.back)
      }
      setOpening(null)
      const plain = replace(old, from, to, added, t!.pen)
      const next = typed ? feel.current(plain, from, added.length, performance.now()) : plain
      t!.onText(page, hold ? settle(old, next, old.text.length - to) : next, from + added.length)
    }

    /** The keyboard changed the page by itself; bring our copy in line, then paint it again. */
    const readBack = () => {
      const { text: old, tools: t, index: page } = now.current
      const at = selectionIn(el)?.[1]
      const seen = el.textContent ?? ''
      painted.current = null
      const caret = at ?? seen.length
      t!.onText(page, settle(old, catchUp(old, seen, t!.pen), Math.min(seen.length - caret, old.text.length)), caret)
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
        // Deleting forwards from an empty line is how you pull up what is below it.
        else change(from, to, '', false, !(e.inputType.endsWith('Forward') && now.current.text.text[from] === '\n'))
      } else if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') change(from, to, '\n')
      else if (e.inputType.startsWith('insert')) {
        change(from, to, (e.data ?? e.dataTransfer?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n'), e.inputType === 'insertText')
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
      if (!at) return
      // In freshly opened room there are no words yet, so none are chosen any more.
      if (now.current.open) now.current.tools!.onSelect(now.current.index, 0, 0)
      else now.current.tools!.onSelect(now.current.index, ...at)
    }

    /** Where the pointer would be if the paper lay flat, in page units from the corner of the writing. */
    const spotOf = (e: MouseEvent) => {
      const box = el.getBoundingClientRect()
      const scale = box.width / el.offsetWidth
      const x = (e.clientX - box.left) / scale
      return { box, scale, x, y: (e.clientY - box.top) / scale - dip(now.current.index, LINE_X + x) }
    }
    /** The place between letters nearest to the pointer, even from out in the margin. */
    const nearest = (e: MouseEvent) => {
      const { box, scale, y: down } = spotOf(e)
      const x = Math.max(box.left + 1, Math.min(box.right - 1, e.clientX))
      const y = Math.max(box.top + 1, Math.min(box.bottom - 1, box.top + down * scale))
      const near = document.caretPositionFromPoint?.(x, y)
      return near && el.contains(near.offsetNode) ? offsetAt(el, near.offsetNode, near.offset) : now.current.page.text.length
    }
    /** Lets you write anywhere on the paper: lines and spaces are added up to where you pressed. */
    const openingAt = (e: MouseEvent, near: number): Opening | null => {
      const { page: old, gaps, tools: t } = now.current
      const pen = { ink: t!.pen.ink, hand: t!.pen.hand, size: t!.pen.size }
      const { x, y } = spotOf(e)
      const row = Math.max(0, Math.min(LAST_ROW, Math.floor(y / ROW)))
      const end = old.text.length
      const at = row > spotAfter(old, gaps).row ? end : near
      // Inside a line there are letters to go between already.
      if (at < end && old.text[at] !== '\n') return null
      let before = part(old, 0, at)
      let spot = spotAfter(before, gaps)
      while (at === end && spot.row < row) {
        const longer = join(before, written('\n', { ...pen, apart: true }))
        if (!pageFits(longer, gaps)) break
        before = longer
        spot = spotAfter(before, gaps)
      }
      const ahead = getComputedStyle(el).direction === 'rtl' ? spot.x - x : x - spot.x
      const spaces = spot.row === row ? Math.round(ahead / spaceWidth(pen)) : 0
      if (spaces > 1) before = join(before, written(' '.repeat(spaces), pen))
      if (before.text.length === at) return null
      return { from: old, text: join(before, part(old, at)), at: before.text.length, back: at }
    }
    const paper = el.parentElement!
    /** All of it happens as the mouse goes down, so the cursor is only ever seen where you pressed. */
    const press = (e: MouseEvent) => {
      if (e.button) return
      const onText = el.contains(e.target as Node)
      if (e.detail > 1 || e.shiftKey) {
        if (now.current.open || !onText) e.preventDefault()
        return
      }
      // Closed first, so the nearest place is found among the real words.
      if (now.current.open) flushSync(() => setOpening(null))
      const near = nearest(e)
      const next = openingAt(e, near)
      // Among letters the browser knows best where the cursor goes.
      if (!next && onText) return
      e.preventDefault()
      el.focus({ preventScroll: true })
      if (next) flushSync(() => setOpening(next))
      else select(el, near)

      // Pulling from an empty place still selects words.
      const pull = (m: MouseEvent) => {
        if (!(m.buttons & 1)) return drop()
        if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 5) return
        if (now.current.open) flushSync(() => setOpening(null))
        select(el, near, nearest(m))
      }
      const drop = () => {
        removeEventListener('mousemove', pull)
        removeEventListener('mouseup', drop)
      }
      addEventListener('mousemove', pull)
      addEventListener('mouseup', drop)
    }
    const leave = () => setOpening(null)

    el.addEventListener('beforeinput', beforeInput)
    el.addEventListener('compositionstart', start)
    el.addEventListener('compositionend', end)
    el.addEventListener('input', input)
    el.addEventListener('paste', paste)
    el.addEventListener('cut', cut)
    el.addEventListener('blur', leave)
    paper.addEventListener('mousedown', press)
    document.addEventListener('selectionchange', selected)
    return () => {
      el.removeEventListener('beforeinput', beforeInput)
      el.removeEventListener('compositionstart', start)
      el.removeEventListener('compositionend', end)
      el.removeEventListener('input', input)
      el.removeEventListener('paste', paste)
      el.removeEventListener('cut', cut)
      el.removeEventListener('blur', leave)
      paper.removeEventListener('mousedown', press)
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
