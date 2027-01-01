import { BookX, CalendarDays, Settings2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Book, type CoverState } from './book/Book'
import { flowText } from './book/flow'
import { loadHands, pageFits } from './book/measure'
import type { CaretRequest } from './book/Page'
import { importPhoto } from './book/photos'
import type { SpreadTools } from './book/Spread'
import { calm, useTurn, type Direction, type View } from './book/useTurn'
import { FindDay } from './controls/FindDay'
import { Settings } from './controls/Settings'
import { Tray } from './controls/Tray'
import { blankPage, isBlankDay, isBlankPage, todayKey } from './diary/day'
import { placePhoto } from './diary/place'
import { clearUnusedPhotos } from './diary/store'
import type { Day, HandKey, InkKey, Nib, PageData, Photo, Tool } from './diary/types'
import { useDiary } from './diary/useDiary'

const OPEN_MS = 1100
/** Only phones show one page at a time, since drawings and photos can cross between two open pages. */
const NARROW = '(max-width: 559px)'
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
  const [history, setHistory] = useState<PageData[][]>([])
  const activePage = useRef(0)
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

  const earlier = dates.filter((d) => d < day.date).at(-1)
  const later = [...new Set([...dates, todayKey()])].sort().find((d) => d > day.date)
  const canAddSheet = !later && day.pages.slice(first).some((p) => !isBlankPage(p))
  const forward: 'page' | 'day' | 'sheet' | null =
    first + perView < day.pages.length ? 'page' : later ? 'day' : canAddSheet ? 'sheet' : null
  const back: 'page' | 'day' | null = first > 0 ? 'page' : earlier ? 'day' : null

  const notSaved = () => setNotice('This page could not be saved, so it stays open. Try again in a moment.')

  /** Fetches what lies one turn away, ready to show under the lifting paper. */
  const prepare = async (direction: Direction): Promise<View | null> => {
    const kind = direction === 1 ? forward : back
    if (!kind) return null
    try {
      if (kind === 'day') {
        const next = await load(direction === 1 ? later! : earlier!)
        return { day: next, page: direction === 1 ? 0 : lastWritten(next) }
      }
      const now = current.current
      const pages = kind === 'sheet' ? [...now.pages, blankPage(), blankPage()] : now.pages
      return { day: { ...now, pages }, page: first + direction * perView }
    } catch {
      setNotice('That page could not be opened. Try again.')
      return null
    }
  }

  const commit = async (to: View) => {
    if (to.day.date === current.current.date) {
      // Keeps anything typed while the paper was still moving.
      const now = current.current
      show({ ...now, pages: [...now.pages, ...to.day.pages.slice(now.pages.length)] })
    } else {
      if (!(await flush())) {
        notSaved()
        return false
      }
      setHistory([])
      show(to.day)
    }
    setCaret(null)
    setPage(to.page)
    activePage.current = to.page
    return true
  }

  const turner = useTurn({ single, prepare, commit })
  const { play, go, dropPeek } = turner

  // A lifted corner shows a page that may no longer be next once the open page changes.
  useEffect(() => dropPeek(), [day.date, page, single, tool, dropPeek])

  const goToDay = useCallback(
    async (date: string) => {
      if (date === current.current.date) return
      try {
        if (!(await flush())) return notSaved()
        await play({ day: await load(date), page: 0 }, date > current.current.date ? 1 : -1)
      } catch {
        setNotice('That page could not be opened. Try again.')
      }
    },
    [current, flush, load, play],
  )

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

  /** Undo remembers the drawings and photos of every page, since one action can touch two. */
  const onPages = useCallback(
    (change: (pages: PageData[]) => PageData[], undoable: boolean) => {
      const before = current.current.pages
      const after = change(before)
      if (after === before) return
      if (undoable) setHistory((h) => [...h.slice(-49), before])
      edit((d) => ({ ...d, pages: after }))
    },
    [current, edit],
  )

  const undo = useCallback(() => {
    const last = history.at(-1)
    if (!last) return
    setHistory((h) => h.slice(0, -1))
    edit((d) => ({
      ...d,
      pages: d.pages.map((p) => {
        const old = last.find((o) => o.id === p.id)
        return old ? { ...p, strokes: old.strokes, photos: old.photos } : p
      }),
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
          if (current.current.date === date) onPages((all) => all.map((p, n) => (n === index ? { ...p, photos: [...p.photos, photo] } : p)), true)
        } catch {
          bad++
        }
      }
      if (files.length > bad) setTool('write')
      if (bad) setNotice(`${bad === 1 ? 'One picture' : `${bad} pictures`} could not be added. Try a JPG or PNG file.`)
    },
    [current, onPages],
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
      if (e.key === 'PageDown') void go(1)
      else if (e.key === 'PageUp') void go(-1)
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
  }, [addPhotos, cover, go, sheet, tool, undo])

  const pageTools = useMemo(
    () => ({
      typing: tool === 'write',
      caret,
      onText,
      onDraft: (index: number, text: string) =>
        edit((d) => ({ ...d, pages: d.pages.map((p, i) => (i === index ? { ...p, text } : p)) })),
      onBackToPrevious: (index: number) => {
        setCaret({ page: index - 1, caret: current.current.pages[index - 1].text.length })
        setPage((p) => (single || index - 1 < (p & ~1) ? index - 1 : p))
      },
      onFocusPage: (index: number) => void (activePage.current = index),
    }),
    [caret, current, edit, onText, single, tool],
  )
  const thingActions = useMemo(
    () => ({
      movable: tool === 'write',
      single,
      onPhoto: (id: string, patch: Partial<Photo>, undoable: boolean) => onPages((all) => placePhoto(all, id, patch), undoable),
      onRemove: (id: string) => onPages((all) => all.map((p) => ({ ...p, photos: p.photos.filter((f) => f.id !== id) })), true),
    }),
    [onPages, single, tool],
  )
  const tools: SpreadTools = {
    tool,
    nib,
    ink: penInk,
    page: pageTools,
    things: thingActions,
    onPages,
    onDropFiles: (index, files, x, y) => void addPhotos(index, files, x, y),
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

  const closeCover = async () => {
    if (await flush()) setCover('closed')
    else notSaved()
  }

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
          day={day}
          page={page}
          turner={turner}
          cover={cover}
          single={single}
          tools={tools}
          hints={hints}
          onOpen={() => void (failed ? begin() : openCover())}
          back={backName}
          forward={forwardName}
          addsPages={forward === 'sheet'}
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
        <button className="close-diary" aria-label="Close the diary" title="Close the diary" onClick={() => void closeCover()}>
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
