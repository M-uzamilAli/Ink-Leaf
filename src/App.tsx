import { BookX, CalendarDays, Settings2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Book, type CoverState, type Turn, type View } from './book/Book'
import { flowText } from './book/flow'
import { loadHands, pageFits } from './book/measure'
import type { CaretRequest, PageTools } from './book/Page'
import { importPhoto } from './book/photos'
import { FindDay } from './controls/FindDay'
import { Settings } from './controls/Settings'
import { Tray } from './controls/Tray'
import { blankPage, isBlankDay, isBlankPage, todayKey } from './diary/day'
import { clearUnusedPhotos } from './diary/store'
import type { Day, HandKey, InkKey, Nib, PageData, Tool } from './diary/types'
import { useDiary } from './diary/useDiary'

const TURN_MS = 750
const OPEN_MS = 1100
/** One page at a time below this width. The stylesheet switches its layout at the same point. */
const NARROW = '(max-width: 759px)'
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

const lastWritten = (day: Day) => Math.max(0, day.pages.findLastIndex((p) => !isBlankPage(p)))

const withTexts = (day: Day, texts: string[]): Day => {
  const pages = texts.map((text, i) => ({ ...(day.pages[i] ?? blankPage()), text }))
  if (pages.length % 2) pages.push(blankPage())
  return { ...day, pages }
}

export function App() {
  const diary = useDiary()
  const { day, current, dates, prefs, setPrefs, show, load, edit, flush, refreshDates } = diary
  const [page, setPage] = useState(0)
  const [turn, setTurn] = useState<Turn | null>(null)
  const [cover, setCover] = useState<CoverState>('closed')
  const [failed, setFailed] = useState(false)
  const [tool, setTool] = useState<Tool>('write')
  const [nib, setNib] = useState<Nib>('fine')
  const [penInk, setPenInk] = useState<InkKey>('ink')
  const [caret, setCaret] = useState<CaretRequest | null>(null)
  const [sheet, setSheet] = useState<'days' | 'settings' | null>(null)
  const [notice, setNotice] = useState('')
  /** While typing, the tools fade so only the page has your attention. Moving the mouse brings them back. */
  const [writing, setWriting] = useState(false)
  const [single, setSingle] = useState(() => matchMedia(NARROW).matches)
  const [history, setHistory] = useState<PageData[]>([])
  const activePage = useRef(0)
  const busy = useRef(false)
  const today = useRef(todayKey())

  const first = single ? page : page & ~1
  const perView = single ? 1 : 2

  useEffect(() => {
    document.documentElement.dataset.cover = prefs.cover
    document
      .querySelector('meta[name=theme-color]')
      ?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--cover').trim())
  }, [prefs.cover])

  useEffect(() => {
    const narrow = matchMedia(NARROW)
    const update = () => setSingle(narrow.matches)
    update()
    narrow.addEventListener('change', update)
    return () => narrow.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(''), 6000)
    return () => clearTimeout(t)
  }, [notice])

  const startWriting = useCallback(() => {
    // On touch screens this would throw the on-screen keyboard over the page.
    if (!matchMedia('(pointer: fine)').matches) return
    const last = lastWritten(current.current)
    setCaret({ page: last, caret: current.current.pages[last].text.length })
  }, [current])

  const openCover = useCallback(async () => {
    if (!calm()) {
      setCover('opening')
      await wait(OPEN_MS)
    }
    setCover('open')
    startWriting()
  }, [startWriting])

  const begin = useCallback(async () => {
    setFailed(false)
    try {
      const [fresh] = await Promise.all([load(todayKey()), refreshDates(), loadHands()])
      show(fresh)
      setPage(lastWritten(fresh))
      activePage.current = lastWritten(fresh)
      void navigator.storage?.persist?.()
      void clearUnusedPhotos().catch(() => undefined)
      if (!calm()) await wait(600)
      await openCover()
    } catch {
      setFailed(true)
    }
  }, [load, openCover, refreshDates, show])

  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void begin()
  }, [begin])

  const turnTo = useCallback(
    async (to: View) => {
      const from: View = { day: current.current, page }
      const sameDay = to.day.date === from.day.date
      const direction = sameDay ? (to.page > from.page ? 1 : -1) : to.day.date > from.day.date ? 1 : -1
      if (!single && !calm()) {
        setTurn({ direction, from, to })
        await wait(TURN_MS)
      }
      if (!sameDay) setHistory([])
      show(to.day)
      setPage(to.page)
      activePage.current = to.page
      setTurn(null)
    },
    [current, page, show, single],
  )

  /** Only one page turn at a time, and never away from writing that failed to save. */
  const navigate = useCallback(
    async (work: () => Promise<void>) => {
      if (busy.current) return
      busy.current = true
      try {
        if (await flush()) await work()
        else setNotice('This page could not be saved, so it stays open. Try again in a moment.')
      } catch {
        setNotice('That page could not be opened. Try again.')
      }
      busy.current = false
    },
    [flush],
  )

  const goToDay = useCallback(
    (date: string, at: 'start' | 'end' = 'start') =>
      navigate(async () => {
        if (date === current.current.date) return
        const next = await load(date)
        await turnTo({ day: next, page: at === 'end' ? lastWritten(next) : 0 })
      }),
    [current, load, navigate, turnTo],
  )

  const earlier = dates.filter((d) => d < day.date).at(-1)
  const later = [...new Set([...dates, todayKey()])].sort().find((d) => d > day.date)
  const canAddSheet = !later && day.pages.slice(first).some((p) => !isBlankPage(p))
  const forward: 'page' | 'day' | 'sheet' | null =
    first + perView < day.pages.length ? 'page' : later ? 'day' : canAddSheet ? 'sheet' : null
  const back: 'page' | 'day' | null = first > 0 ? 'page' : earlier ? 'day' : null

  const goForward = useCallback(() => {
    if (forward === 'day') return void goToDay(later!)
    if (!forward) return
    void navigate(async () => {
      const now = current.current
      const next = forward === 'sheet' ? { ...now, pages: [...now.pages, blankPage(), blankPage()] } : now
      await turnTo({ day: next, page: first + perView })
    })
  }, [current, first, forward, goToDay, later, navigate, perView, turnTo])

  const goBack = useCallback(() => {
    if (back === 'day') return void goToDay(earlier!, 'end')
    if (back) void navigate(() => turnTo({ day: current.current, page: first - perView }))
  }, [back, current, earlier, first, goToDay, navigate, perView, turnTo])

  // A diary left open overnight should be on the new day by morning.
  useEffect(() => {
    const wake = () => {
      const now = todayKey()
      if (document.hidden || now === today.current) return
      const wasOnToday = current.current.date === today.current
      today.current = now
      if (wasOnToday) void goToDay(now)
    }
    document.addEventListener('visibilitychange', wake)
    addEventListener('focus', wake)
    return () => {
      document.removeEventListener('visibilitychange', wake)
      removeEventListener('focus', wake)
    }
  }, [current, goToDay])

  const reflow = useCallback(
    (from: number, texts: string[], at: number, hand: HandKey) => flowText(texts, from, at, pageFits(hand)),
    [],
  )

  const onText = useCallback(
    (index: number, text: string, at: number) => {
      const now = current.current
      setWriting(true)
      const texts = now.pages.map((p, i) => (i === index ? text : p.text))
      const result = reflow(index, texts, at, now.hand)
      edit((d) => withTexts(d, result.texts))
      if (!result.changed) return
      setCaret({ page: result.page, caret: result.caret })
      setPage((p) => (single ? result.page : result.page >> 1 === p >> 1 ? p : result.page))
    },
    [current, edit, reflow, single],
  )

  const onEdit = useCallback(
    (index: number, change: (p: PageData) => PageData, undoable: boolean) => {
      const before = current.current.pages[index]
      if (undoable) setHistory((h) => [...h.slice(-49), before])
      edit((d) => ({ ...d, pages: d.pages.map((p, i) => (i === index ? change(p) : p)) }))
    },
    [current, edit],
  )

  const undo = useCallback(() => {
    const last = history.at(-1)
    if (!last) return
    setHistory((h) => h.slice(0, -1))
    edit((d) => ({
      ...d,
      pages: d.pages.map((p) => (p.id === last.id ? { ...p, strokes: last.strokes, photos: last.photos } : p)),
    }))
  }, [edit, history])

  const addPhotos = useCallback(
    async (index: number, files: File[], x?: number, y?: number) => {
      const date = current.current.date
      let bad = 0
      for (const [i, file] of files.entries()) {
        try {
          const photo = await importPhoto(file, x === undefined ? 290 + i * 24 : x + i * 24, y === undefined ? 300 + i * 24 : y + i * 24)
          // The day may have been turned while a large picture was loading.
          if (current.current.date === date) onEdit(index, (p) => ({ ...p, photos: [...p.photos, photo] }), true)
        } catch {
          bad++
        }
      }
      if (files.length > bad) setTool('write')
      if (bad) setNotice(`${bad === 1 ? 'One picture' : `${bad} pictures`} could not be added. Try a JPG or PNG file.`)
    },
    [current, onEdit],
  )

  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
      if (!files.length || sheet || cover !== 'open') return
      e.preventDefault()
      void addPhotos(activePage.current, files)
    }
    const key = (e: KeyboardEvent) => {
      if (sheet || cover !== 'open') return
      const typing = (e.target as Element).matches?.('textarea:not([readonly]), input')
      if (e.key === 'PageDown') goForward()
      else if (e.key === 'PageUp') goBack()
      else if (e.key === 'Escape' && tool !== 'write') setTool('write')
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) undo()
      else return
      e.preventDefault()
    }
    addEventListener('paste', paste)
    addEventListener('keydown', key)
    return () => {
      removeEventListener('paste', paste)
      removeEventListener('keydown', key)
    }
  }, [addPhotos, cover, goBack, goForward, sheet, tool, undo])

  const tools: PageTools = {
    tool,
    nib,
    ink: penInk,
    caret,
    onText,
    onEdit,
    onBackToPrevious: (index) => {
      setCaret({ page: index - 1, caret: current.current.pages[index - 1].text.length })
      setPage((p) => (single || index - 1 < (p & ~1) ? index - 1 : p))
    },
    onFocusPage: (index) => (activePage.current = index),
    onDropFiles: (index, files, x, y) => void addPhotos(index, files, x, y),
    onSwipe: (d) => (d === 1 ? goForward() : goBack()),
  }

  const changeHand = (hand: HandKey) => {
    setPrefs({ hand })
    // A wider hand may no longer fit, so let the text run on to the next page.
    edit((d) => {
      let texts = d.pages.map((p) => p.text)
      for (let i = 0; i < texts.length; i++) texts = reflow(i, texts, 0, hand).texts
      return { ...withTexts(d, texts), hand }
    })
  }

  const changeInk = (ink: InkKey) => {
    if (tool === 'pen') return setPenInk(ink)
    setPrefs({ ink })
    edit((d) => ({ ...d, ink }))
  }

  const closeCover = () =>
    void navigate(async () => {
      setCover('closed')
    })

  const hints = useMemo<[string, string] | null>(
    () => (isBlankDay(day) ? ['Dear diary,', 'Drop a photo here, or pick up the pen.'] : null),
    [day],
  )

  const forwardName = forward && { page: 'Next page', day: 'Next day', sheet: 'Add pages' }[forward]
  const backName = back && { page: 'Page before', day: 'Day before' }[back]
  const open = cover === 'open'

  return (
    <div className={`desk is-${cover}${writing ? ' is-writing' : ''}`} onPointerMove={() => setWriting(false)}>
      <svg className="defs" aria-hidden="true">
        {/* Bends each letter by where it sits on the page, so no two are quite the same, and varies how dark the ink is. */}
        <filter id="by-hand" x="-3%" y="-3%" width="106%" height="106%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.02 0.03" numOctaves="1" seed="7" result="wobble" />
          <feDisplacementMap in="SourceGraphic" in2="wobble" scale="5" xChannelSelector="R" yChannelSelector="G" result="bent" />
          <feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="1" seed="3" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.2 0 0 0 0.45" result="flow" />
          <feComposite in="bent" in2="flow" operator="in" />
        </filter>
      </svg>

      <footer inert={!open}>
        <Tray
          tool={tool}
          nib={nib}
          ink={tool === 'pen' ? penInk : day.ink}
          canUndo={history.length > 0}
          onTool={(t) => {
            setTool(t)
            if (t === 'write') startWriting()
          }}
          onNib={setNib}
          onInk={changeInk}
          onPhotos={(files) => void addPhotos(Math.min(Math.max(activePage.current, first), first + perView - 1), files)}
          onUndo={undo}
        />
      </footer>

      <main>
        <Book
          view={{ day, page }}
          turn={turn}
          cover={cover}
          single={single}
          tools={tools}
          hints={hints}
          onOpen={() => void (failed ? begin() : openCover())}
          back={backName}
          forward={forwardName}
          addsPages={forward === 'sheet'}
          onBack={goBack}
          onForward={goForward}
          onToday={() => (day.date === todayKey() ? startWriting() : void goToDay(todayKey()))}
          title={
            <>
              <svg viewBox="200 160 160 190" aria-hidden="true">
                <path d="M214 338C240 290 280 232 330 182M236 302c-22-38-8-78 20-102 20 34 12 74-20 102zM262 264c40-4 74 10 88 44-38 14-72-4-88-44z" />
              </svg>
              <strong>Ink-Leaf</strong>
              <span>{failed ? 'The diary could not be opened. Press to try again.' : day.date.slice(0, 4)}</span>
            </>
          }
        />
      </main>

      <nav className="rail places" aria-label="Diary" inert={!open}>
        <button aria-label="Find a day" title="Find a day" onClick={() => setSheet('days')}>
          <CalendarDays aria-hidden="true" />
        </button>
        <button aria-label="Cover and backup" title="Cover and backup" onClick={() => setSheet('settings')}>
          <Settings2 aria-hidden="true" />
        </button>
        <button className="close-diary" aria-label="Close the diary" title="Close the diary" onClick={closeCover}>
          <BookX aria-hidden="true" />
        </button>
      </nav>

      {diary.saveState === 'error' ? (
        <p className="notice" role="alert">
          Your writing is not saved yet. <button onClick={() => void flush()}>Try again</button>
        </p>
      ) : null}
      <p className="notice" role="status">
        {notice}
      </p>

      {sheet === 'days' ? (
        <FindDay
          open={day.date}
          dates={dates}
          onPick={(date) => {
            setSheet(null)
            void goToDay(date)
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'settings' ? (
        <Settings
          cover={prefs.cover}
          hand={day.hand}
          onCover={(c) => setPrefs({ cover: c })}
          onHand={changeHand}
          beforeBackup={flush}
          onRestored={() => void Promise.all([refreshDates(), load(day.date).then(show)])}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </div>
  )
}
