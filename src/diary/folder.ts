import { useSyncExternalStore } from 'react'
import { adoptBackup, currentBackup, kindOf, parseBackup, restoreBackup, shouldRestore, unlockBackup } from './backup'
import { WrongKey } from './lock'
import { announce, heldKeys, onSaved, readDates, readDay, readLock, readPhoto } from './store'

/** Only while the app runs on your own computer. The installed version has nobody to write the file for it. */
const ON = import.meta.env.DEV && !import.meta.env.VITEST
const WAIT_MS = 800
const AGAIN_MS = 5000

export interface Folder {
  file: string
  /** When it was last written. Null until then. */
  at: Date | null
  failed: boolean
}
let folder: Folder | null = null
const watchers = new Set<() => void>()
const tell = (change: Partial<Folder>) => {
  folder = { file: '', at: null, failed: false, ...folder, ...change }
  watchers.forEach((fn) => fn())
}
const watch = (fn: () => void) => {
  watchers.add(fn)
  return () => void watchers.delete(fn)
}
/** The file the diary is also kept in, or null when there is none. */
export const useFolder = () => useSyncExternalStore(watch, () => folder)

/** The file as this browser last saw it. */
const SEEN = 'ink-leaf-file'
const seen = () => localStorage.getItem(SEEN) ?? ''

async function ask(init: RequestInit & { headers?: Record<string, string> } = {}, which = '') {
  const res = await fetch(`/__diary${which}`, { ...init, headers: { 'x-ink-leaf': '1', 'x-seen': seen(), ...init.headers } })
  // Any other server answers with a page of its own.
  if (!res.headers.has('x-file') || (!res.ok && res.status !== 409 && res.status !== 404)) throw new Error(`The file answered ${res.status}`)
  tell({ file: decodeURIComponent(res.headers.get('x-file') ?? '') })
  return res
}
const remember = (res: Response) => localStorage.setItem(SEEN, res.headers.get('x-stamp') ?? '')

const voiceAt = (file: string) => `?voice=${encodeURIComponent(file)}`
async function bring(file: string): Promise<Blob | null> {
  const res = await ask({}, voiceAt(file))
  return res.status === 200 ? new Blob([await res.arrayBuffer()], { type: kindOf(file) }) : null
}
/** Only what this browser is missing. */
const bringNew = async (file: string, id?: string) => (id && (await readPhoto(id)) ? null : bring(file))

let taken = false
/** The file holds a diary this one cannot open, or one this browser has to forget. */
let aside = false
export const setAside = () => void (aside = true)

/** Brings in what the file has and this browser does not. A day written more recently here stays as it is. */
async function takeIn() {
  const lock = await readLock()
  // Nothing can be compared until the diary is open.
  if (lock && heldKeys()?.id !== lock.id) return
  const empty = !lock && !(await readDates()).length
  const res = await ask(empty ? { headers: { 'x-seen': '' } } : {})
  if (res.status === 200) {
    try {
      const found = parseBackup(await res.text())
      // A browser with nothing in it takes over the lock as well, and asks for the password.
      if (found.version === 2 && empty) await adoptBackup(found, bring)
      else {
        const { days, photos, ...rest } = found.version === 2 ? await unlockBackup(found, undefined, bringNew) : found
        const newer = []
        for (const day of days) if (shouldRestore(day, await readDay(day.date))) newer.push(day)
        const wanted = new Set(newer.flatMap((day) => day.pages.flatMap((p) => p.photos.map((photo) => photo.blobId))))
        const missing = []
        for (const photo of photos) {
          if (!wanted.has(photo.id) || (await readPhoto(photo.id))) continue
          missing.push(photo.file ? { id: photo.id, blob: (await bring(photo.file)) ?? undefined } : photo)
        }
        await restoreBackup({ ...rest, days: newer, photos: missing })
        newer.forEach((day) => announce(day.date))
      }
    } catch (e) {
      if (!(e instanceof WrongKey || e instanceof SyntaxError || (e as Error).message === 'Not an Ink-Leaf backup')) throw e
      aside = true
    }
    remember(res)
  }
  taken = true
}

/** Before the diary opens. Without the file, it opens with what the browser has. */
export async function takeFromFolder() {
  if (!ON || taken) return
  try {
    await takeIn()
    keepSoon()
  } catch {
    failed()
  }
}

let timer = 0
let running = false
let waiting = false
const keepSoon = (ms = WAIT_MS) => {
  waiting = true
  clearTimeout(timer)
  timer = window.setTimeout(() => void keep(), ms)
}
const failed = () => {
  tell({ failed: true })
  keepSoon(AGAIN_MS)
}

async function keep() {
  if (running) return
  clearTimeout(timer)
  running = true
  waiting = false
  try {
    // Until the file has been looked at, it may hold more than this browser does.
    if (!taken) await takeIn()
    // A diary that was not opened has not changed either.
    if (taken) {
      const send = async () => {
        // A recording never changes, so its file is written once. The rest stays small and quick to write.
        const voices = new Map<string, Blob>()
        const body = JSON.stringify(await currentBackup(voices))
        if (voices.size) {
          const there = new Set((await (await ask({}, '?voices')).json()) as string[])
          for (const [file, blob] of voices) if (!there.has(file)) await ask({ method: 'PUT', body: blob }, voiceAt(file))
        }
        return ask({ method: 'PUT', body, headers: aside ? { 'x-aside': '1' } : {} })
      }
      let res = await send()
      if (res.status === 409) {
        await takeIn()
        res = await send()
      }
      if (res.status === 409) throw new Error('The file keeps changing')
      aside = false
      remember(res)
      tell({ at: new Date(), failed: false })
    }
  } catch {
    failed()
  }
  running = false
  if (waiting) keepSoon(folder?.failed ? AGAIN_MS : WAIT_MS)
}

if (ON) {
  onSaved(() => keepSoon())
  document.addEventListener('visibilitychange', () => document.hidden && waiting && void keep())
}
