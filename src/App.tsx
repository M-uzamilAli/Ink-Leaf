import { BookX, CalendarDays, Lock as Padlock, LockOpen, Settings2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cameByCode, look, ownKeys, sendCode, tryPassword } from './account/account'
import { useStatus } from './account/status'
import { keepInSync, syncNow } from './account/sync'
import { Book, type CoverState } from './book/Book'
import { Credits } from './book/EndPage'
import { flowAround, gapsOn, placeForSlip, sameGaps, SLIP_H, SLIP_W } from './book/around'
import { MAP, MAPS, REACH } from './book/curve'
import { flowText, type Fits } from './book/flow'
import { holdBelow, keepPlaces } from './book/hold'
import { forgetWords, loadHands, pageFits, spaceWidth, spotAfter } from './book/measure'
import { forgetPhotos, importPhoto } from './book/photos'
import type { SpreadTools } from './book/Spread'
import type { CaretRequest } from './book/Writing'
import { canRecord, type Recorded } from './book/recorder'
import { rubOut } from './book/rub'
import { playSound, type Sound } from './book/sound'
import { Unlock, type UnlockHandle } from './book/Unlock'
import { useRecorder } from './book/useRecorder'
import { calm, useTurn, type Direction, type View } from './book/useTurn'
import { Emphasis } from './controls/Emphasis'
import { AccountSheet, type AccountTask } from './controls/AccountSheet'
import { AccountStrip } from './controls/AccountStrip'
import { LockSheet, type LockTask } from './controls/LockSheet'
import { RecordingSlip, UnsavedSlip } from './controls/RecordingSlip'
import { Settings } from './controls/Settings'
import { Sheet } from './controls/Sheet'
import { Tray } from './controls/Tray'
import { dayBehind, entryOf, monthName, monthOf, type Apart } from './diary/contents'
import { blankPage, isBlankDay, isBlankPage, longDate, newId, todayKey } from './diary/day'
import { placePhoto } from './diary/place'
import { marksOf, part, rewrite, styledOf, withStyled, type Styled } from './diary/styled'
import { clearHalfMade, clearUnusedPhotos, heldKeys, holdKeys, onErasedElsewhere, onLockChangedElsewhere, readAllDays, readLock, writePhoto } from './diary/store'
import { LINE_W, SIZES, type Day, type Glow, type Mark, type Marks, type PageData, type Pen, type Photo, type Shape, type TextSize, type Tool } from './diary/types'
import { takeFromFolder } from './diary/folder'
import { canLock, type Lock } from './diary/lock'
import { useDiary } from './diary/useDiary'
import { useLeftAlone } from './diary/useLeftAlone'

const OPEN_MS = 1100
/** How long the cover takes to fall shut. */
const SHUT_S = 1.2
/** A little longer than that, so it always lands before it is put to rest. */
const CLOSE_MS = 1300
/** Only phones show one page at a time, since drawings and photos can cross between two open pages. */
const NARROW = '(max-width: 559px)'
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** How long opening may wait for what was written on other devices. After that it comes in by itself. */
const SYNC_MS = 4000

keepInSync()

const lastWritten = (day: Day) => Math.max(0, day.pages.findLastIndex((p) => !isBlankPage(p)))

/** Typing without a pause this long is undone as one step. */
const BURST_MS = 900

const sameText = (a: PageData, b?: PageData) => a.text === b?.text

/** Measures words against the room that photos leave on each page. */
const roomOn = (pages: PageData[]): Fits => {
  const gaps = pages.map((_, i) => gapsOn(pages, i))
  return (page, text) => pageFits(text, gaps[page] ?? [])
}

const allPages = (pages: PageData[]) => pages.map((_, i) => i)

/** Lines used to be shorter. Words fill the longer ones, and what was written apart stays where it was put. */
const widened = (day: Day): Day => {
  const { pages, lines = 452 } = day
  if (lines === LINE_W) return day
  const keep = (i: number, text: Styled) => {
    const [old, next] = [gapsOn(pages, i, lines), gapsOn(pages, i)]
    return keepPlaces(text, (s) => spotAfter(s, old, lines), (s) => spotAfter(s, next), spaceWidth)
  }
  const words = pages.map((p) => styledOf(p, day))
  return { ...withStyled(day, blankPage, flowAround(words, allPages(pages), roomOn(pages), keep)), lines: LINE_W }
}

/** Days from before words ran around photos may hold more than now fits. Only what has no room moves on. */
const settled = (stored: Day): Day => {
  const day = widened(stored)
  if (!day.pages.some((p) => p.photos.length)) return day
  const fits = roomOn(day.pages)
  const words = day.pages.map((p) => styledOf(p, day))
  return withStyled(day, blankPage, words.reduce((all, _, i) => flowText(all, i, 0, fits).pages, words))
}

/** Which way to make words stand out these keys ask for. */
const shortcut = (e: KeyboardEvent): Mark | undefined =>
  (e.shiftKey ? { h: 'glow', x: 'strike' } as const : { b: 'bold', u: 'under' } as const)[e.key.toLowerCase() as never]

/** Holds the diary, and puts a fresh, empty one in its place when it is locked, so nothing that was open stays behind. */
export function App() {
  const [times, setTimes] = useState(0)
  const onLocked = useCallback(() => {
    holdKeys(null)
    forgetPhotos()
    forgetWords()
    setTimes((n) => n + 1)
  }, [])
  return <Diary key={times} onLocked={onLocked} />
}

function Diary({ onLocked }: { onLocked: () => void }) {
  const diary = useDiary(settled)
  const { day, current, dates, prefs, prefsNow, setPrefs, settlePrefs, show, load, edit, flush, refreshDates } = diary
  const [page, setPage] = useState(0)
  const [cover, setCover] = useState<CoverState>('closed')
  const [failed, setFailed] = useState(false)
  const [tool, setTool] = useState<Tool>('write')
  const [shape, setShape] = useState<Shape>('free')
  const [caret, setCaret] = useState<CaretRequest | null>(null)
  const [sheet, setSheet] = useState<'settings' | 'credits' | { lock: LockTask } | { account: AccountTask; address?: string } | null>(null)
  /** Until it is known whether there is a lock, and while it is shut, nothing of the diary can be opened. */
  const [gate, setGate] = useState<'checking' | 'locked' | 'ready'>('checking')
  const [lock, setLock] = useState<Lock | null>(null)
  /** The cover is seen from close by, with its lock. */
  const [unlocking, setUnlocking] = useState(false)
  const key = useRef<UnlockHandle>(null)
  /** Where to open once the lock is off. */
  const aim = useRef<'index' | null>(null)
  const status = useStatus()
  /** With a password, a closed diary is a locked one. */
  const shuts = !!lock?.password
  /** What the strip said that has been answered. */
  const [answered, setAnswered] = useState<('keep' | 'came' | 'out')[]>([])
  const [came, setCame] = useState(false)
  const arriving = useRef<Promise<void>>(undefined)
  /** Set while the book lies open at its front or its last page. The open day waits behind it. */
  const [apart, setApart] = useState<{ at: Apart; page: number } | null>(null)
  const front = typeof apart?.at === 'object' ? apart.at : null
  /** Which way the days lie from there. */
  const toDays: Direction = apart?.at === 'end' ? -1 : 1
  const [notice, setNotice] = useState('')
  /** While typing, the tools fade so only the page has your attention. Moving the mouse brings them back. */
  const [writing, setWriting] = useState(false)
  const [single, setSingle] = useState(() => matchMedia(NARROW).matches)
  const [history, setHistory] = useState<PageData[][]>([])
  const [undone, setUndone] = useState<PageData[][]>([])
  const lastTyped = useRef(0)
  /** How the next words will stand out. */
  const [marks, setMarks] = useState<Marks>({})
  const markRef = useRef<(kind: Mark) => void>(() => undefined)
  const stepRef = useRef<(by: 1 | -1) => void>(() => undefined)
  /** The words last chosen on a page, which a newly picked pen goes over. */
  const chosen = useRef({ page: 0, from: 0, to: 0 })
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

  useEffect(() => void (document.documentElement.dataset.haste = prefs.haste), [prefs.haste])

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

  const unnamed = prefs.name === null
  /** What a new owner has written on the cover so far. It stays once the book opens. */
  const [signed, setSigned] = useState('')
  const openCover = useCallback(async () => {
    // The name may just have come along with a diary from another device.
    if (prefsNow.current.name === null) setPrefs({ name: signed.trim() })
    if (!calm()) {
      setCover('opening')
      await wait(OPEN_MS)
    }
    setCover('open')
    startWriting()
  }, [prefsNow, setPrefs, signed, startWriting])

  /** Brings out today's page. */
  const arrive = useCallback(async () => {
    await takeFromFolder()
    // Another device may have written since. Without an answer, the diary opens with what is here.
    const whole = (await readLock())?.email ? await Promise.race([syncNow(), wait(SYNC_MS).then(() => false)]) : true
    // Words can only be measured once their handwriting has loaded.
    await Promise.all([refreshDates(), loadHands()])
    const fresh = await load(todayKey())
    show(fresh)
    setPage(lastWritten(fresh))
    activePage.current = lastWritten(fresh)
    if (heldKeys()) await settlePrefs()
    void navigator.storage?.persist?.()
    // A picture may belong to a page that is still on its way.
    if (whole) void clearUnusedPhotos().catch(() => undefined)
  }, [load, refreshDates, settlePrefs, show])

  const begin = useCallback(async () => {
    setFailed(false)
    setGate('checking')
    try {
      await clearHalfMade()
      await takeFromFolder()
      const found = await readLock()
      setLock(found ?? null)
      const asked = look().then(async () => setLock((await readLock()) ?? null))
      // Without a password this browser opens it by itself.
      if (found && !found.password && heldKeys()?.id !== found.id) holdKeys(await ownKeys(found))
      // Only then is it known whether there is anything to sync with.
      if (found?.email && heldKeys()) await Promise.race([asked, wait(SYNC_MS)])
      if (found && heldKeys()?.id !== found.id) return setGate('locked')
      await arrive()
      setGate('ready')
      // The first time, the cover waits so you can write your name on it.
      if (unnamed) return
      if (!calm()) await wait(600)
      await openCover()
    } catch {
      setFailed(true)
    }
  }, [arrive, openCover, unnamed])

  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void begin()
  }, [begin])

  const earlier = dates.filter((d) => d < day.date).at(-1)
  // The book ends at today. A day that has not come yet cannot be turned to.
  const later = [...new Set([...dates, todayKey()])].sort().find((d) => d > day.date && d <= todayKey())
  const canAddSheet = !later && day.pages.slice(first).some((p) => !isBlankPage(p))
  const forward: 'page' | 'day' | 'sheet' | null =
    first + perView < day.pages.length ? 'page' : later ? 'day' : canAddSheet ? 'sheet' : null
  const back: 'page' | 'day' | 'front' = first > 0 ? 'page' : earlier ? 'day' : 'front'

  const notSaved = () => setNotice('This page could not be saved, so it stays open. Try again in a moment.')

  /** The front of the book. It is read afresh each time, so it always knows the latest writing. */
  const frontAt = async (month: string): Promise<View | null> => {
    if (!(await flush())) {
      notSaved()
      return null
    }
    const entries = (await readAllDays()).filter((d) => !isBlankDay(d)).map(entryOf)
    return { day: current.current, page: 0, apart: { month, entries } }
  }
  /** A day from its first page. The open one may hold words that are not saved yet. */
  const startOf = useCallback(
    async (date: string): Promise<View> => ({ day: date === current.current.date ? current.current : await load(date), page: 0 }),
    [current, load],
  )

  /** Fetches what lies one turn away, ready to show under the lifting paper. */
  const prepare = async (direction: Direction): Promise<View | null> => {
    const kind = direction === 1 ? forward : back
    try {
      if (apart?.at === 'end') return direction === 1 ? null : { day: current.current, page }
      if (apart?.at === 'name') return direction === 1 ? await frontAt(monthOf(todayKey())) : null
      if (apart && front) {
        if (single && apart.page === (direction === 1 ? 0 : 1)) return { day: current.current, page: 1 - apart.page, apart: front }
        // Nothing lies before the front. Other months are picked on its page.
        return direction === 1 ? await startOf(dayBehind(front, todayKey())) : null
      }
      if (!kind) return { day: current.current, page: 1, apart: 'end' }
      if (kind === 'front') return await frontAt(monthOf(day.date))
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
    if (to.apart) {
      setApart({ at: to.apart, page: to.page })
      setCaret(null)
      return true
    }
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
      setUndone([])
      show(to.day)
    }
    setCaret(null)
    setApart(null)
    setPage(to.page)
    activePage.current = to.page
    return true
  }

  /** Paper sounds would end up in a recording. */
  const recordingNow = useRef(false)
  const audible = prefs.sound
  const onSound = useCallback(
    (sound: Sound, seconds?: number, strength?: number) => {
      if (audible && !recordingNow.current) playSound(sound, seconds, strength)
    },
    [audible],
  )
  const turner = useTurn({ single, prepare, commit, onSound })
  const { play, go } = turner

  // Sent from the settings to change the name, so the cursor waits in its field once the page lies flat.
  const [toName, setToName] = useState(false)
  useEffect(() => {
    if (!toName || sheet || turner.job || apart?.at !== 'name') return
    setToName(false)
    if (matchMedia('(pointer: fine)').matches) document.querySelector<HTMLInputElement>('.naming input')?.focus()
  }, [apart, sheet, toName, turner.job])

  const goToDay = useCallback(
    async (date: string) => {
      const now = current.current
      if (date === now.date && !apart) return
      try {
        if (date !== now.date && !(await flush())) return notSaved()
        await play(await startOf(date), apart ? toDays : date > now.date ? 1 : -1)
      } catch {
        setNotice('That page could not be opened. Try again.')
      }
    },
    [apart, current, flush, play, startOf, toDays],
  )

  /** Turns to the front of the book, and from there back to where you were. */
  const turnToFront = async () => {
    if (front) return void play({ day: current.current, page }, 1)
    try {
      const to = await frontAt(monthOf(day.date))
      if (to) await play(to, apart?.at === 'name' ? 1 : -1)
    } catch {
      setNotice('That page could not be opened. Try again.')
    }
  }

  /** Opens the closed book, at your own page unless told otherwise. */
  const openAt = async (place: typeof apart) => {
    if (gate !== 'ready') {
      aim.current = null
      return setUnlocking(gate === 'locked')
    }
    setApart(place)
    await openCover()
  }

  const openAtIndex = async () => {
    if (failed) return void begin()
    if (gate !== 'ready') {
      aim.current = 'index'
      return setUnlocking(gate === 'locked')
    }
    try {
      const to = await frontAt(monthOf(todayKey()))
      if (to) await openAt({ at: to.apart!, page: to.page })
    } catch {
      setNotice('That page could not be opened. Try again.')
    }
  }

  const onTry = async (password: string) => {
    try {
      const opened = await tryPassword(lock!, password)
      if (!opened) return false
      setLock(opened)
    } catch (e) {
      setNotice(e instanceof Error ? e.message : '')
      throw e
    }
    // Today's page is fetched while the key turns. What goes wrong is told once the strap is off.
    arriving.current = arrive()
    arriving.current.catch(() => undefined)
    return true
  }
  /** This browser and the account now hold the same diary. */
  const onJoined = async (now: Lock) => {
    setLock(now)
    setCame(cameByCode())
    setAnswered([])
    if (cover === 'open') {
      await Promise.all([refreshDates(), settlePrefs()])
      return
    }
    arriving.current = arrive()
    arriving.current.catch(() => undefined)
    if (unlocking) return void key.current?.open()
    await arriving.current
    setGate('ready')
    await openCover()
  }
  /** Forgotten: one code by email, and the diary is open. */
  const forgot = async () => {
    if (!lock?.email) return setSheet({ lock: 'forgot' })
    try {
      await sendCode(lock.email)
      setSheet({ account: 'code', address: lock.email })
    } catch (e) {
      setNotice((e instanceof Error && e.message) || 'The server does not answer. Check your internet, and try again.')
    }
  }
  const onFree = async () => {
    setUnlocking(false)
    try {
      await arriving.current
      const to = aim.current && (await frontAt(monthOf(todayKey())))
      aim.current = null
      setGate('ready')
      if (to) setApart({ at: to.apart!, page: to.page })
      await openCover()
    } catch {
      setFailed(true)
    }
  }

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

  /** Undo remembers every page, since one action can touch several. */
  const remember = useCallback(() => {
    const before = current.current.pages
    setHistory((h) => [...h.slice(-99), before])
    setUndone([])
  }, [current])

  /** Puts changed text on the page and lets what no longer fits run on to the next. */
  const putText = useCallback(
    (index: number, text: Styled, from: number, to = from) => {
      const now = current.current
      const pages = now.pages.map((p, i) => {
        const old = styledOf(p, now)
        return i === index ? { ...text, runsOn: text.text ? old.runsOn : undefined } : old
      })
      const result = flowText(pages, index, to, roomOn(now.pages))
      edit((d) => withStyled(d, blankPage, result.pages))
      const stayed = result.page === index
      setCaret({ page: result.page, caret: stayed ? from : result.caret, to: result.caret })
      if (result.changed) setPage((p) => (single ? result.page : result.page >> 1 === p >> 1 ? p : result.page))
    },
    [current, edit, single],
  )

  const onText = useCallback(
    (index: number, text: Styled, at: number) => {
      const time = Date.now()
      if (time - lastTyped.current > BURST_MS) remember()
      lastTyped.current = time
      setWriting(true)
      putText(index, text, at)
    },
    [putText, remember],
  )

  const onPages = useCallback(
    /** `words` holds the pages as they read before a photo was picked up, so words return as it moves on. */
    (change: (pages: PageData[]) => PageData[], undoable: boolean, words?: PageData[]) => {
      const before = current.current.pages
      const after = change(before)
      if (after === before) return
      if (undoable) remember()
      lastTyped.current = 0
      const moved = after.some((p, i) => p.photos !== before[i].photos) && allPages(after).some((i) => !sameGaps(before, after, i))
      if (!moved) return edit((d) => ({ ...d, pages: after }))
      const from = words ?? before
      // Pages added while carrying a photo only hold words that are put back here.
      const pages = after.slice(0, from.length)
      const changed = allPages(pages).filter((i) => !sameGaps(from, pages, i))
      const keep = (i: number, text: Styled) => {
        const [old, next] = [gapsOn(from, i), gapsOn(pages, i)]
        return keepPlaces(text, (s) => spotAfter(s, old), (s) => spotAfter(s, next), spaceWidth)
      }
      edit((d) => withStyled({ ...d, pages }, blankPage, flowAround(from.map((p) => styledOf(p, d)), changed, roomOn(pages), keep)))
    },
    [current, edit, remember],
  )

  const travel = useCallback(
    (from: PageData[][], setFrom: typeof setHistory, setTo: typeof setHistory) => {
      const pages = from.at(-1)
      if (!pages) return
      const before = current.current.pages
      setFrom((h) => h.slice(0, -1))
      setTo((h) => [...h, before])
      lastTyped.current = 0
      edit((d) => ({ ...d, pages }))
      // Goes to where the text changed, so you can see what was undone.
      const index = pages.findIndex((p, i) => !sameText(p, before[i]))
      if (index >= 0 && tool === 'write') {
        const a = pages[index].text
        const b = before[index]?.text ?? ''
        let same = 0
        while (same < a.length && same < b.length && a.at(-1 - same) === b.at(-1 - same)) same++
        setCaret({ page: index, caret: a.length - same })
        setPage((p) => (single ? index : index >> 1 === p >> 1 ? p : index))
      } else setPage((p) => Math.min(p, pages.length - 1))
    },
    [current, edit, single, tool],
  )
  const undo = useCallback(() => travel(history, setHistory, setUndone), [history, travel])
  const redo = useCallback(() => travel(undone, setUndone, setHistory), [travel, undone])

  const addPhotos = useCallback(
    async (index: number, files: File[], x?: number, y?: number) => {
      const date = current.current.date
      let bad = 0
      for (const [i, file] of files.entries()) {
        try {
          const photo = await importPhoto(file, i * 24, x, y)
          // The day may have been turned while a large picture was loading.
          if (current.current.date === date) onPages((all) => all.map((p, n) => (n === index ? { ...p, photos: [...p.photos, photo] } : p)), true)
        } catch {
          bad++
        }
      }
      if (files.length > bad) {
        // The arrow can move photos too, so reading goes on.
        setTool((t) => (t === 'read' ? t : 'write'))
        onSound('photo')
      }
      if (bad) setNotice(`${bad === 1 ? 'One picture' : `${bad} pictures`} could not be added. Try a JPG or PNG file.`)
    },
    [current, onPages, onSound],
  )

  /** Lays a recording on the open day, just below what is written there. */
  const addVoice = useCallback(
    async ({ blob, seconds, wave }: Recorded) => {
      const blobId = newId()
      await writePhoto({ id: blobId, blob, addedAt: Date.now() })
      const now = current.current
      const index = Math.min(Math.max(activePage.current, first), first + perView - 1, now.pages.length - 1)
      const words = styledOf(now.pages[index], now)
      const row = words.text.trim() ? spotAfter(words, gapsOn(now.pages, index)).row + (words.text.endsWith('\n') ? 0 : 1) : 0
      const slip: Photo = { id: newId(), blobId, ...placeForSlip(now.pages[index], row), width: SLIP_W, ratio: SLIP_H / SLIP_W, tilt: -0.8, caption: '', voice: { seconds, wave } }
      onPages((all) => all.map((p, i) => (i === index ? { ...p, photos: [...p.photos, slip] } : p)), true)
      recordingNow.current = false
      onSound('photo')
    },
    [current, first, onPages, onSound, perView],
  )
  const voice = useRecorder(addVoice, setNotice)
  recordingNow.current = !!voice.recording

  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
      if (!files.length || sheet || apart || cover !== 'open') return
      e.preventDefault()
      void addPhotos(activePage.current, files)
    }
    const key = (e: KeyboardEvent) => {
      if (sheet || cover !== 'open') return
      const typing = (e.target as Element).matches?.('input')
      if (e.key === 'PageDown') void go(1)
      else if (e.key === 'PageUp') void go(-1)
      else if (e.key === 'ArrowRight' && (apart || tool === 'read') && !typing) void go(1)
      else if (e.key === 'ArrowLeft' && (apart || tool === 'read') && !typing) void go(-1)
      else if (apart && e.key === 'Escape') void play({ day: current.current, page }, toDays)
      // The day behind it stays as it is.
      else if (apart) return
      // Puts down the pen, then the writing.
      else if (e.key === 'Escape' && !typing && !e.isComposing && tool !== 'read') setTool(tool === 'write' ? 'read' : 'write')
      else if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === 'z') (e.shiftKey ? redo : undo)()
      else if (e.ctrlKey && !typing && e.key.toLowerCase() === 'y') redo()
      else if ((e.ctrlKey || e.metaKey) && !typing && tool === 'write' && shortcut(e)) markRef.current(shortcut(e)!)
      else if ((e.ctrlKey || e.metaKey) && e.shiftKey && !typing && tool === 'write' && '<>,.'.includes(e.key)) stepRef.current('>.'.includes(e.key) ? 1 : -1)
      else return
      e.preventDefault()
    }
    addEventListener('paste', paste)
    addEventListener('keydown', key)
    return () => {
      removeEventListener('paste', paste)
      removeEventListener('keydown', key)
    }
  }, [addPhotos, apart, cover, current, go, page, play, redo, sheet, toDays, tool, undo])

  const mark = prefs.bookmark
  const liesAt = (date: string, at: number) => mark?.date === date && (single ? mark.page === at : mark.page >> 1 === at >> 1)
  const placeRibbon = () =>
    setPrefs({ bookmark: { date: day.date, page: Math.min(Math.max(activePage.current, first), first + perView - 1) } })
  const goToRibbon = async () => {
    if (!mark) return
    const now = current.current
    const sameDay = mark.date === now.date
    try {
      if (!sameDay && !(await flush())) return notSaved()
      const found = sameDay ? now : await load(mark.date)
      const pages = [...found.pages]
      // Empty sheets at the end are not kept, but the ribbon may lie on one.
      while (pages.length <= mark.page) pages.push(blankPage(), blankPage())
      await play({ day: { ...found, pages }, page: mark.page }, apart ? toDays : (sameDay ? mark.page > page : mark.date > now.date) ? 1 : -1)
    } catch {
      setNotice('That page could not be opened. Try again.')
    }
  }

  const { ink, hand, size } = prefs
  const pageTools = useMemo(
    () => ({
      typing: tool === 'write',
      pen: { ink, hand, size, ...marks },
      onText,
      onSelect: (index: number, from: number, to: number) => void (chosen.current = { page: index, from, to }),
      onBackToPrevious: (index: number) => {
        if (!index) return
        setCaret({ page: index - 1, caret: current.current.pages[index - 1].text.length })
        setPage((p) => (single || index - 1 < (p & ~1) ? index - 1 : p))
      },
      onFocusPage: (index: number) => void (activePage.current = index),
    }),
    [current, hand, ink, marks, onText, single, size, tool],
  )
  const onRubOut = useCallback(
    (letters: Map<number, Set<number>>, undoable: boolean) => {
      if (undoable) remember()
      lastTyped.current = 0
      const now = current.current
      const pages = now.pages.map((p, i) => {
        const text = styledOf(p, now)
        const gone = letters.get(i)
        const gaps = gapsOn(now.pages, i)
        return gone ? rubOut(text, gone, (s) => spotAfter(s, gaps), spaceWidth) : text
      })
      edit((d) => withStyled(d, blankPage, pages))
    },
    [current, edit, remember],
  )
  const pickedUp = useRef<PageData[]>([])
  const thingActions = useMemo(
    () => ({
      movable: tool === 'write' || tool === 'read',
      typing: tool === 'write',
      single,
      onPhoto: (id: string, patch: Partial<Photo>, undoable: boolean) => {
        if (undoable) pickedUp.current = current.current.pages
        onPages((all) => placePhoto(all, id, patch), undoable, pickedUp.current)
      },
      onDrop: () => onSound('photo'),
      onRemove: (id: string) => onPages((all) => all.map((p) => ({ ...p, photos: p.photos.filter((f) => f.id !== id) })), true),
    }),
    [current, onPages, onSound, single, tool],
  )
  const tools: SpreadTools = {
    tool,
    nib: prefs.nib,
    shape,
    rubber: prefs.rubber,
    ink,
    page: pageTools,
    caret,
    things: thingActions,
    onPages,
    onRubOut,
    onSound,
    onDropFiles: (index, files, x, y) => void addPhotos(index, files, x, y),
  }

  /** Like picking up another pen: what is written stays, unless words are selected to go over. */
  const pickPen = (change: Partial<Pen>) => {
    setPrefs(change)
    if (tool !== 'write') return
    restyle(change)
  }

  /** The words selected on the open pages, if any. */
  const selection = () => {
    const { page: index, from, to } = chosen.current
    const target = current.current.pages[index]
    const visible = index >= first && index < first + perView
    if (tool !== 'write' || !target || !visible || from === to || to > target.text.length || !target.text.slice(from, to).trim()) return null
    return { index, from, to, text: styledOf(target, current.current) }
  }

  const restyle = (change: Partial<Pen & Marks>) => {
    const words = selection()
    if (!words) return
    const { index, from, to, text } = words
    remember()
    lastTyped.current = 0
    // Spaces caught at either end of the selection stay plain.
    const inner = text.text.slice(from, to)
    const a = from + inner.length - inner.trimStart().length
    const b = from + inner.trimEnd().length
    const gaps = gapsOn(current.current.pages, index)
    const next = holdBelow(text, rewrite(text, a, b, change), text.text.length - b, (s) => spotAfter(s, gaps).row)
    putText(index, next, from, to)
  }

  /** The selected words themselves, without spaces caught at either end. */
  const core = (words: NonNullable<ReturnType<typeof selection>>): [Styled, number, number] => {
    const { text } = words.text
    let { from, to } = words
    while (!text[from].trim()) from++
    while (!text[to - 1].trim()) to--
    return [words.text, from, to]
  }
  const marksNow = (): Marks => {
    const words = selection()
    return words ? marksOf(...core(words)) : marks
  }

  /** The size of the first selected word, or the one you write with. */
  const sizeNow = () => {
    const words = selection()
    return words ? part(...core(words)).runs[0].size : size
  }
  /** Only the selected words change size. With none selected, what you write next does. */
  const onSize = (next: TextSize | undefined) => (selection() ? restyle({ size: next }) : setPrefs({ size: next }))
  const onStep = (by: 1 | -1) => {
    const at = SIZES.indexOf(sizeNow()) + by
    if (at >= 0 && at < SIZES.length) onSize(SIZES[at])
  }
  stepRef.current = onStep

  /** Marks the selected words. With none selected, what you write next is marked. */
  const standOut = (change: Marks) => (selection() ? restyle(change) : setMarks((m) => ({ ...m, ...change })))
  const onMark = (kind: Mark) => standOut({ [kind]: marksNow()[kind] ? undefined : kind === 'glow' ? prefs.glow : true })
  markRef.current = onMark
  const marking = {
    marks: marksNow,
    glow: prefs.glow,
    onMark,
    size: sizeNow,
    onSize,
    onStep,
    onGlow: (glow: Glow) => {
      setPrefs({ glow })
      standOut({ glow })
    },
  }

  const closeCover = async () => {
    // What is being said goes on the page first, while it can still be locked away with the rest.
    if (!(await voice.stop())) return
    if (!(await flush())) return notSaved()
    onSound('close', calm() ? 0 : SHUT_S)
    if (!calm()) {
      setCover('closing')
      await wait(CLOSE_MS)
    }
    // What was just written still gets away: it is sealed already.
    void syncNow()
    if (shuts) {
      onSound('snap')
      return onLocked()
    }
    setCover('closed')
  }
  // Someone who is talking has not left.
  useLeftAlone(shuts && cover === 'open' && !voice.recording, () => {
    setSheet(null)
    void closeCover()
  })

  const open = cover === 'open'
  useEffect(() => {
    const stops = [
      onErasedElsewhere(onLocked),
      onLockChangedElsewhere(async (keys) => {
        // A closed book starts again, and finds the lock as it is now.
        if (!open) return onLocked()
        holdKeys(keys)
        setLock((await readLock()) ?? null)
        setPrefs({ bookmark: prefs.bookmark })
        await flush()
      }),
    ]
    return () => stops.forEach((stop) => stop())
  }, [flush, onLocked, open, prefs.bookmark, setPrefs])

  const hints = useMemo<[string, string] | null>(
    () => (isBlankDay(day) ? ['Dear diary,', 'Drop a photo here, or pick up the pen.'] : null),
    [day],
  )

  const nameAt = (direction: Direction) => {
    if (apart?.at === 'end') return direction === -1 ? 'Back to your page' : null
    if (apart?.at === 'name') return direction === 1 ? 'Index' : null
    if (!apart || !front) {
      if (direction === -1) return { page: 'Page before', day: 'Day before', front: 'Index' }[back]
      return forward ? { page: 'Next page', day: 'Next day', sheet: 'Add pages' }[forward] : 'Last page'
    }
    if (single && apart.page === 0 && direction === 1) return 'Index'
    if (single && apart.page === 1 && direction === -1) return monthName(front.month)
    if (direction === -1) return null
    const next = dayBehind(front, todayKey())
    return next === todayKey() ? 'Today' : longDate(next)
  }
  /** From the first year written in to this one. */
  const thisYear = todayKey().slice(0, 4)
  const firstYear = dates[0]?.slice(0, 4) ?? prefs.since ?? thisYear
  const years = firstYear < thisYear ? `${firstYear} – ${thisYear}` : thisYear

  // The cover of a locked diary still says since when it is kept.
  const since = shuts && dates.length ? firstYear : shuts ? prefs.since : null
  useEffect(() => {
    if (gate === 'ready' && since !== prefs.since) setPrefs({ since })
  }, [gate, prefs.since, setPrefs, since])

  const mayAdd = !!status.server && !lock?.email && canLock()
  /** At most one thing at a time, and the first only once a day. */
  const strip =
    came && shuts && !answered.includes('came') ? 'came'
    : lock?.email && status.signedIn === false && !answered.includes('out') ? 'out'
    : mayAdd && !isBlankDay(day) && prefs.asked !== todayKey() ? 'keep'
    : null

  return (
    <div className={`desk is-${cover}${writing ? ' is-writing' : ''}${apart ? ' is-apart' : ''}`} onPointerMove={() => setWriting(false)} onPointerDown={() => setWriting(false)}>
      <svg className="defs" aria-hidden="true">
        {/* Bends each letter by where it sits on the page, so no two are quite the same, and varies how dark the ink is. */}
        <filter id="by-hand" x="-3%" y="-3%" width="106%" height="106%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.02 0.03" numOctaves="1" seed="7" result="wobble" />
          <feDisplacementMap in="SourceGraphic" in2="wobble" scale="5" xChannelSelector="R" yChannelSelector="G" result="bent" />
          <feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="1" seed="3" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.2 0 0 0 0.45" result="flow" />
          <feComposite in="bent" in2="flow" operator="in" />
        </filter>
        {/* Writing follows the paper as it curves down into the spine. */}
        {(['left', 'right'] as const).map((side) => (
          <filter key={side} id={`curve-${side}`} filterUnits="userSpaceOnUse" {...MAP} colorInterpolationFilters="sRGB">
            {/* Without the picture, everything stays where it is. */}
            <feFlood floodColor="rgb(128,128,128)" result="flat" />
            <feImage href={MAPS[side]} {...MAP} preserveAspectRatio="none" result="slope" />
            <feMerge result="paper">
              <feMergeNode in="flat" />
              <feMergeNode in="slope" />
            </feMerge>
            <feDisplacementMap in="SourceGraphic" in2="paper" scale={REACH} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        ))}
        {/* Ragged edges of torn paper. */}
        <filter id="torn" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="3" seed="4" />
          <feDisplacementMap in="SourceGraphic" scale="11" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        {/* The faster the hand, the less each letter keeps its shape. */}
        {[5, 9, 13].map((sway) => (
          <filter key={sway} id={`sway-${sway}`} x="-5%" y="-30%" width="110%" height="160%">
            <feTurbulence type="fractalNoise" baseFrequency="0.035 0.06" numOctaves="1" seed="5" />
            <feDisplacementMap in="SourceGraphic" scale={sway} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        ))}
      </svg>

      <footer inert={!open || !!apart}>
        <Tray
          tool={tool}
          nib={prefs.nib}
          shape={shape}
          pen={prefs}
          canUndo={history.length > 0}
          onTool={(t) => {
            setTool(t)
            if (t === 'write') startWriting()
          }}
          onNib={(change) => setPrefs({ nib: { ...prefs.nib, ...change } })}
          onShape={setShape}
          rubber={prefs.rubber}
          onRubber={(change) => setPrefs({ rubber: { ...prefs.rubber, ...change } })}
          onPen={pickPen}
          marking={marking}
          onPhotos={(files) => void addPhotos(Math.min(Math.max(activePage.current, first), first + perView - 1), files)}
          onVoice={canRecord() ? () => void (voice.recording ? voice.stop() : voice.start()) : undefined}
          recording={!!voice.recording}
          onUndo={undo}
        />
      </footer>

      <main>
        <Book
          day={day}
          page={apart ? apart.page : page}
          apart={apart?.at ?? null}
          onPick={(date) => void goToDay(date)}
          onMonth={(month) => front && void play({ day, page: 0, apart: { month, entries: front.entries } }, month > front.month ? 1 : -1)}
          onIndex={() => void (cover === 'closed' ? openAtIndex() : turnToFront())}
          turner={turner}
          cover={cover}
          single={single}
          tools={tools}
          hints={apart ? null : hints}
          onOpen={() => void (failed ? begin() : openAt(null))}
          back={nameAt(-1)}
          forward={nameAt(1)}
          addsPages={!apart && forward === 'sheet'}
          ribbon={{
            liesAt,
            place: mark && `${longDate(mark.date)}, page ${mark.page + 1}`,
            onPut: apart ? null : placeRibbon,
            onGo: () => void goToRibbon(),
            onTakeOut: () => setPrefs({ bookmark: null }),
          }}
          problem={failed ? 'The diary could not be opened. Press to try again.' : null}
          onHave={unnamed && mayAdd && gate === 'ready' && !dates.length ? () => setSheet({ account: 'login' }) : null}
          onSign={unnamed && gate === 'ready' && cover === 'closed' ? setSigned : null}
          onCredits={() => (gate === 'locked' ? setSheet('credits') : void openAt({ at: 'end', page: 1 }))}
          owner={{ name: prefs.name ?? signed, title: prefs.title, hand: prefs.hand, years }}
          naming={{ onChange: setPrefs, onDone: () => void closeCover() }}
        />
      </main>

      {voice.recording ? <RecordingSlip recording={voice.recording} onStop={() => void voice.stop()} /> : null}
      {voice.unsaved ? <UnsavedSlip seconds={voice.unsaved.seconds} onAgain={voice.again} /> : null}

      {open && !sheet && !apart && tool === 'write' ? <Emphasis {...marking} /> : null}

      <nav className="rail places" aria-label="Diary" inert={!open}>
        <button aria-label="Index" title={front ? 'Back to your page' : 'Index'} aria-pressed={!!front} onClick={() => void turnToFront()}>
          <CalendarDays aria-hidden="true" />
        </button>
        <button aria-label="Settings" title="Settings" onClick={() => setSheet('settings')}>
          <Settings2 aria-hidden="true" />
        </button>
        {/* With a password, closing is locking, so one button does both. */}
        {shuts ? null : (
          <button className="close-diary" aria-label="Close the diary" title="Close the diary" onClick={() => void closeCover()}>
            <BookX aria-hidden="true" />
          </button>
        )}
        {shuts || lock?.email || mayAdd ? (
          <button
            aria-label="Lock the diary"
            title={shuts ? 'Close and lock the diary' : 'Lock the diary with a password'}
            onClick={() => (shuts ? void closeCover() : setSheet({ account: lock?.email ? 'password' : 'email' }))}
          >
            {shuts ? <Padlock aria-hidden="true" /> : <LockOpen aria-hidden="true" />}
          </button>
        ) : null}
      </nav>

      {open && !sheet && !voice.recording && strip ? (
        <AccountStrip
          about={strip}
          onYes={() => {
            if (strip === 'keep') setPrefs({ asked: todayKey() })
            else setAnswered((all) => [...all, strip])
            setSheet(strip === 'out' ? { account: 'login', address: lock!.email } : { account: strip === 'keep' ? 'email' : 'password' })
          }}
          onLater={() => (strip === 'keep' ? setPrefs({ asked: todayKey() }) : setAnswered((all) => [...all, strip]))}
        />
      ) : null}

      {diary.saveState === 'error' ? (
        <p className="notice" role="alert">
          Your writing is not saved yet. <button onClick={() => void flush()}>Try again</button>
        </p>
      ) : null}
      <p className="notice" role="status">
        {notice}
      </p>

      {unlocking ? (
        <Unlock onTry={onTry} onFree={() => void onFree()} onForgot={() => void forgot()} onBack={() => setUnlocking(false)} onSound={onSound} single={single} handle={key} />
      ) : null}

      {sheet === 'settings' ? (
        <Settings
          cover={prefs.cover}
          onCover={(c) => setPrefs({ cover: c })}
          hand={prefs.hand}
          haste={prefs.haste}
          onHaste={(h) => setPrefs({ haste: h })}
          sound={prefs.sound}
          onSound={(on) => {
            setPrefs({ sound: on })
            if (on) playSound('turn', 0.6)
          }}
          beforeBackup={flush}
          onRestored={() => {
            setApart(null)
            void Promise.all([refreshDates(), load(day.date).then(show)])
          }}
          lock={lock}
          mayAdd={mayAdd}
          onLock={(task) => setSheet({ lock: task })}
          onAccount={(task) => setSheet({ account: task, address: lock?.email })}
          name={prefs.name ?? ''}
          onName={() => {
            setSheet(null)
            setToName(true)
            if (apart?.at !== 'name') void play({ day, page: 1, apart: 'name' }, -1)
          }}
          onAbout={() => {
            setSheet(null)
            if (apart?.at !== 'end') void play({ day, page: 1, apart: 'end' }, 1)
          }}
          onClose={() => setSheet(null)}
        />
      ) : sheet === 'credits' ? (
        <Sheet title="Credits" onClose={() => setSheet(null)}>
          <Credits />
        </Sheet>
      ) : sheet && 'account' in sheet ? (
        <AccountSheet
          task={sheet.account}
          address={sheet.address}
          lock={lock}
          written={dates.length > 0}
          before={flush}
          onJoined={onJoined}
          onLock={(now) => {
            setLock(now)
            setCame(false)
          }}
          onLeft={() => {
            setPrefs({ name: null, title: '', bookmark: null, since: null })
            onLocked()
          }}
          onClose={() => setSheet(null)}
        />
      ) : sheet ? (
        <LockSheet
          task={sheet.lock}
          lock={lock}
          before={flush}
          onLock={(now) => {
            setLock(now)
            // Kept where the lock now says it belongs.
            setPrefs({ bookmark: prefs.bookmark })
          }}
          onRecovered={(now, keys) => {
            setSheet(null)
            setLock(now)
            holdKeys(keys)
            arriving.current = arrive()
            arriving.current.catch(() => undefined)
            void key.current?.open()
          }}
          onErased={() => {
            setPrefs({ name: null, title: '', bookmark: null, since: null })
            onLocked()
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </div>
  )
}
