import { useCallback, useEffect, useRef, useState } from 'react'
import { blankDay, isBlankDay, todayKey } from './day'
import { mergeDays } from './merge'
import { heldKeys, onDayChangedElsewhere, onMarkArrived, readDates, readDay, readMark, writeDay, writeMark } from './store'
import type { Bookmark, CoverKey, Day, Glow, HandKey, Haste, InkKey, Nib, Rubber, TextSize } from './types'

export interface Prefs {
  cover: CoverKey
  /** Whose diary it is, as written on the cover. Null until the cover has been seen once. */
  name: string | null
  /** What the diary is called on the cover. Empty for the usual words. */
  title: string
  hand: HandKey
  ink: InkKey
  /** Missing means the normal size. */
  size?: TextSize
  haste: Haste
  sound: boolean
  glow: Glow
  nib: Nib
  rubber: Rubber
  bookmark: Bookmark | null
  /** The first year written in, for the cover of a locked diary. */
  since: string | null
  /** The last day this browser was asked for an email address. */
  asked?: string
}

const PREFS = 'ink-leaf-prefs'
const DEFAULTS: Prefs = { cover: 'persimmon', name: null, title: '', hand: 'neat', ink: 'ink', haste: 'natural', sound: true, glow: 'yellow', nib: { size: 4, line: 'solid' }, rubber: { size: 10, whole: false, takes: 'all' }, bookmark: null, since: null }

function readPrefs(): Prefs {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(PREFS) ?? '{}') }
  } catch {
    return DEFAULTS
  }
}

export type SaveState = 'saved' | 'saving' | 'error'

/** Holds the open day and saves it shortly after every change. `prepare` makes days from older versions fit today's pages. */
export function useDiary(prepare: (day: Day) => Day) {
  const [prefs, setPrefsState] = useState(readPrefs)
  const [day, setDay] = useState<Day>(() => blankDay(todayKey(), prefs.hand, prefs.ink))
  const [dates, setDates] = useState<string[]>([])
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const current = useRef(day)
  const prefsRef = useRef(prefs)
  const pending = useRef<Day | null>(null)
  const timer = useRef(0)

  /** Takes over a choice without passing it on to other devices. */
  const takePrefs = useCallback((patch: Partial<Prefs>) => {
    prefsRef.current = { ...prefsRef.current, ...patch }
    setPrefsState(prefsRef.current)
    try {
      // The bookmark of a locked diary names a date, so it is kept with the writing instead.
      localStorage.setItem(PREFS, JSON.stringify(heldKeys() ? { ...prefsRef.current, bookmark: null } : prefsRef.current))
    } catch {
      // The choice still applies until the diary is closed.
    }
  }, [])

  const setPrefs = useCallback(
    (patch: Partial<Prefs>) => {
      takePrefs(patch)
      if (!heldKeys()) return
      if (patch.bookmark !== undefined) void writeMark('bookmark', patch.bookmark).catch(() => undefined)
      const { name, title, cover } = prefsRef.current
      if (name !== null && ['name', 'title', 'cover'].some((key) => key in patch)) void writeMark('cover', { name, title, cover }).catch(() => undefined)
    },
    [takePrefs],
  )

  /** Takes over what the diary itself says about its bookmark and cover. Tells it, where it does not know yet. */
  const settlePrefs = useCallback(async () => {
    const [bookmark, cover] = [await readMark('bookmark'), await readMark('cover')]
    const now = prefsRef.current
    takePrefs({ ...(bookmark ? { bookmark } : {}), ...cover })
    setPrefs({ ...(!bookmark && now.bookmark ? { bookmark: now.bookmark } : {}), ...(!cover && now.name !== null ? { name: now.name } : {}) })
  }, [setPrefs, takePrefs])

  const show = useCallback((next: Day) => {
    current.current = next
    setDay(next)
  }, [])

  const load = useCallback(
    async (date: string) => prepare((await readDay(date)) ?? blankDay(date, prefsRef.current.hand, prefsRef.current.ink)),
    [prepare],
  )

  const refreshDates = useCallback(async () => setDates(await readDates()), [])

  /** Returns false if the writing could not be saved; it stays waiting for the next try. */
  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    const day = pending.current
    if (!day) return true
    try {
      await writeDay(day)
      if (pending.current === day) {
        pending.current = null
        setSaveState('saved')
      }
      setDates((all) => {
        const others = all.filter((d) => d !== day.date)
        return isBlankDay(day) ? others : [...others, day.date].sort()
      })
      return true
    } catch {
      setSaveState('error')
      return false
    }
  }, [])

  const edit = useCallback(
    (change: (d: Day) => Day) => {
      const next = { ...change(current.current), updatedAt: Date.now() }
      show(next)
      pending.current = next
      setSaveState('saving')
      clearTimeout(timer.current)
      // Sealing cannot be finished while the page is closing, so a locked diary saves almost at once.
      timer.current = window.setTimeout(flush, heldKeys() ? 40 : 400)
    },
    [flush, show],
  )

  useEffect(() => {
    const leave = () => void flush()
    document.addEventListener('visibilitychange', leave)
    window.addEventListener('pagehide', leave)
    const stop = onDayChangedElsewhere(async (date) => {
      await refreshDates()
      if (date !== current.current.date) return
      const fresh = await load(date)
      if (date !== current.current.date) return
      // Something is just being written here as well. Both are kept.
      if (pending.current) edit((now) => mergeDays(now, fresh))
      else show(fresh)
    })
    const stopMarks = onMarkArrived(async (name) => {
      const mark = await readMark(name).catch(() => null)
      if (name === 'bookmark') takePrefs({ bookmark: mark as Bookmark | null })
      else if (mark) takePrefs(mark as Pick<Prefs, 'title' | 'cover'>)
    })
    return () => {
      stopMarks()
      document.removeEventListener('visibilitychange', leave)
      window.removeEventListener('pagehide', leave)
      stop()
    }
  }, [edit, flush, load, refreshDates, show, takePrefs])

  return { day, current, dates, saveState, prefs, prefsNow: prefsRef, setPrefs, settlePrefs, show, load, edit, flush, refreshDates }
}
