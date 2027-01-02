import { openDB, type DBSchema, type IDBPTransaction } from 'idb'
import { isBlankDay, trimDay } from './day'
import { hiddenName, seal, sealJson, unseal, unsealJson, type Keys, type Lock, type Sealed } from './lock'
import type { Bookmark, Day } from './types'

/** A picture, or a recording. */
export interface StoredPhoto {
  id: string
  blob: Blob
  addedAt: number
}

/** A day of a locked diary. Not even its date can be read without the key. */
export interface SealedDay {
  id: string
  about: Sealed
  body: Sealed
}
export interface SealedPhoto {
  id: string
  /** Set on recordings, which are kept in files of their own. */
  voice?: true
  about: Sealed
  iv: Sealed['iv']
  blob: Blob
}

interface DiaryDB extends DBSchema {
  days: { key: string; value: Day }
  photos: { key: string; value: StoredPhoto }
  sealedDays: { key: string; value: SealedDay }
  sealedPhotos: { key: string; value: SealedPhoto }
  /** While there is a lock here, only the sealed days and photos count. */
  lock: { key: 'lock'; value: Lock }
  marks: { key: 'bookmark'; value: Sealed }
}
type StoreName = 'days' | 'photos' | 'sealedDays' | 'sealedPhotos' | 'lock' | 'marks'
type Changing = IDBPTransaction<DiaryDB, StoreName[], 'readwrite'>

const db = openDB<DiaryDB>('ink-leaf', 2, {
  upgrade(d, from) {
    if (from < 1) {
      d.createObjectStore('days', { keyPath: 'date' })
      d.createObjectStore('photos', { keyPath: 'id' })
    }
    d.createObjectStore('sealedDays', { keyPath: 'id' })
    d.createObjectStore('sealedPhotos', { keyPath: 'id' })
    d.createObjectStore('lock')
    d.createObjectStore('marks')
  },
})

/** The diary is locked, and this window does not hold its key. */
export class StillLocked extends Error {}

/** Kept in memory only, and only while the diary is open. */
let keys: Keys | null = null
export const holdKeys = (mine: Keys | null) => void (keys = mine)
export const heldKeys = () => keys

export const readLock = async () => (await db).get('lock', 'lock')

type News = { day: string } | { keys: Keys | null } | { erased: true }
// Tells other open windows that a day changed, so an old window can't overwrite newer writing.
const channel = new BroadcastChannel('ink-leaf')
const listen = (fn: (news: News) => void) => {
  const hear = (e: MessageEvent<News>) => fn(e.data)
  channel.addEventListener('message', hear)
  return () => channel.removeEventListener('message', hear)
}
export const onDayChangedElsewhere = (fn: (date: string) => void) => listen((news) => 'day' in news && fn(news.day))
/** Another window put the lock on, and passes its keys along, or took it off. */
export const onLockChangedElsewhere = (fn: (keys: Keys | null) => void) => listen((news) => 'keys' in news && fn(news.keys))

export const onErasedElsewhere = (fn: () => void) => listen((news) => 'erased' in news && fn())

/** Hears of everything this window saves. */
let saved = () => {}
export const onSaved = (fn: () => void) => void (saved = fn)

/** Tells every window, this one too, that a day was changed by something other than its own pages. */
export function announce(date: string) {
  const other = new BroadcastChannel('ink-leaf')
  other.postMessage({ day: date } satisfies News)
  other.close()
}

/** Looks things up in one go, so the lock cannot change halfway. */
async function looking() {
  const tx = (await db).transaction(['days', 'photos', 'sealedDays', 'sealedPhotos', 'lock', 'marks'])
  const lock = await tx.objectStore('lock').get('lock')
  if (lock && keys?.id !== lock.id) throw new StillLocked()
  return { tx, mine: lock ? keys : null }
}

/** Saves only if the lock is as this window believes it to be. Everything is asked for at once, so it still works while the page is closing. */
async function save(mine: Keys | null, work: (tx: Changing) => Promise<unknown>) {
  const tx = (await db).transaction(['days', 'photos', 'sealedDays', 'sealedPhotos', 'lock', 'marks'] as StoreName[], 'readwrite')
  const lock = tx.objectStore('lock').get('lock')
  work(tx).catch(() => undefined)
  if ((await lock)?.id !== mine?.id) {
    tx.done.catch(() => undefined)
    tx.abort()
    throw new StillLocked()
  }
  await tx.done
  saved()
}

/** Sealing takes a moment. Waiting in line keeps older writing from landing on top of newer. */
let line: Promise<unknown> = Promise.resolve()
const inLine = <T>(work: () => Promise<T>) => {
  const turn = line.then(work, work)
  line = turn.catch(() => undefined)
  return turn
}

const dayName = (mine: Keys, date: string) => hiddenName(mine, `day:${date}`)
const photoName = (mine: Keys, id: string) => hiddenName(mine, `photo:${id}`)

async function sealDay(mine: Keys, day: Day): Promise<SealedDay> {
  const id = await dayName(mine, day.date)
  return { id, about: await sealJson(mine, `about ${id}`, day.date), body: await sealJson(mine, `body ${id}`, day) }
}
const unsealDate = (mine: Keys, { id, about }: SealedDay) => unsealJson<string>(mine, `about ${id}`, about)
export const unsealDay = (mine: Keys, { id, body }: SealedDay) => unsealJson<Day>(mine, `body ${id}`, body)

export const isVoice = (blob: Blob) => blob.type.startsWith('audio/')

interface AboutPhoto {
  id: string
  type: string
  addedAt: number
}
async function sealPhoto(mine: Keys, photo: StoredPhoto): Promise<SealedPhoto> {
  const id = await photoName(mine, photo.id)
  const about: AboutPhoto = { id: photo.id, type: photo.blob.type, addedAt: photo.addedAt }
  const { iv, data } = await seal(mine, `body ${id}`, new Uint8Array(await photo.blob.arrayBuffer()))
  return { id, ...(isVoice(photo.blob) ? { voice: true } : {}), about: await sealJson(mine, `about ${id}`, about), iv, blob: new Blob([data]) }
}
export const aboutPhoto = (mine: Keys, { id, about }: Pick<SealedPhoto, 'id' | 'about'>) => unsealJson<AboutPhoto>(mine, `about ${id}`, about)
export async function unsealPhoto(mine: Keys, sealed: SealedPhoto): Promise<StoredPhoto> {
  const { id, type, addedAt } = await aboutPhoto(mine, sealed)
  const data = await unseal(mine, `body ${sealed.id}`, { iv: sealed.iv, data: new Uint8Array(await sealed.blob.arrayBuffer()) })
  return { id, addedAt, blob: new Blob([data], { type }) }
}

export async function readDay(date: string) {
  const name = keys && (await dayName(keys, date))
  const { tx, mine } = await looking()
  if (!mine) return tx.objectStore('days').get(date)
  const found = await tx.objectStore('sealedDays').get(name!)
  return found && unsealDay(mine, found)
}

export async function readDates() {
  const { tx, mine } = await looking()
  if (!mine) return tx.objectStore('days').getAllKeys()
  const all = await tx.objectStore('sealedDays').getAll()
  return (await Promise.all(all.map((d) => unsealDate(mine, d)))).sort()
}

export async function readAllDays() {
  const { tx, mine } = await looking()
  if (!mine) return tx.objectStore('days').getAll()
  const all = await tx.objectStore('sealedDays').getAll()
  return (await Promise.all(all.map((d) => unsealDay(mine, d)))).sort((a, b) => (a.date < b.date ? -1 : 1))
}

export async function writeDay(day: Day) {
  const mine = keys
  const kept = isBlankDay(day) ? null : trimDay(day)
  if (!mine) await save(null, (tx) => (kept ? tx.objectStore('days').put(kept) : tx.objectStore('days').delete(day.date)))
  else
    await inLine(async () => {
      const sealed = kept && (await sealDay(mine, kept))
      const name = sealed?.id ?? (await dayName(mine, day.date))
      await save(mine, (tx) => (sealed ? tx.objectStore('sealedDays').put(sealed) : tx.objectStore('sealedDays').delete(name)))
    })
  channel.postMessage({ day: day.date } satisfies News)
}

export async function readPhoto(id: string) {
  const name = keys && (await photoName(keys, id))
  const { tx, mine } = await looking()
  if (!mine) return tx.objectStore('photos').get(id)
  const found = await tx.objectStore('sealedPhotos').get(name!)
  return found && unsealPhoto(mine, found)
}

export async function readAllPhotos() {
  const { tx, mine } = await looking()
  if (!mine) return tx.objectStore('photos').getAll()
  const all = await tx.objectStore('sealedPhotos').getAll()
  return Promise.all(all.map((p) => unsealPhoto(mine, p)))
}

export async function writePhoto(photo: StoredPhoto) {
  const mine = keys
  if (!mine) return save(null, (tx) => tx.objectStore('photos').put(photo))
  const sealed = await sealPhoto(mine, photo)
  await save(mine, (tx) => tx.objectStore('sealedPhotos').put(sealed))
}

const A_DAY = 24 * 60 * 60 * 1000

/** Removes pictures no page uses. Recent ones stay, because undo or another window may still need them. */
export async function clearUnusedPhotos() {
  const used = new Set((await readAllDays()).flatMap((day) => day.pages.flatMap((p) => p.photos.map((ph) => ph.blobId))))
  const { tx, mine } = await looking()
  const old = (p: { id: string; addedAt: number }) => !used.has(p.id) && Date.now() - p.addedAt > A_DAY
  if (!mine) {
    const gone = (await tx.objectStore('photos').getAll()).filter(old)
    if (gone.length) await save(null, (t) => Promise.all(gone.map((p) => t.objectStore('photos').delete(p.id))))
    return
  }
  const all = await tx.objectStore('sealedPhotos').getAll()
  const about = await Promise.all(all.map((p) => aboutPhoto(mine, p)))
  const gone = all.filter((_, i) => old(about[i]))
  if (gone.length) await save(mine, (t) => Promise.all(gone.map((p) => t.objectStore('sealedPhotos').delete(p.id))))
}

/** The bookmark of a locked diary. It names a date, so it is sealed as well. */
export async function readMark() {
  const { tx, mine } = await looking()
  const found = mine && (await tx.objectStore('marks').get('bookmark'))
  return found ? unsealJson<Bookmark | null>(mine, 'bookmark', found) : null
}
export async function writeMark(mark: Bookmark | null) {
  const mine = keys
  if (!mine) return
  await inLine(async () => {
    const sealed = await sealJson(mine, 'bookmark', mark)
    await save(mine, (tx) => tx.objectStore('marks').put(sealed, 'bookmark'))
  })
}

/** What a locked backup holds. It stays sealed, so no key is needed. */
export async function readSealed() {
  const tx = (await db).transaction(['sealedDays', 'sealedPhotos', 'lock'])
  const [lock, days, photos] = await Promise.all([tx.objectStore('lock').get('lock'), tx.objectStore('sealedDays').getAll(), tx.objectStore('sealedPhotos').getAll()])
  return lock ? { lock, days, photos } : null
}

/** Puts a locked diary into a browser that has none. It opens with its own password. */
export async function adoptSealed(lock: Lock, days: SealedDay[], photos: SealedPhoto[]) {
  const tx = (await db).transaction(['days', 'sealedDays', 'sealedPhotos', 'lock'], 'readwrite', { durability: 'strict' })
  if ((await tx.objectStore('lock').count()) || (await tx.objectStore('days').count())) throw new Error('There is a diary here')
  for (const d of days) void tx.objectStore('sealedDays').put(d)
  for (const p of photos) void tx.objectStore('sealedPhotos').put(p)
  void tx.objectStore('lock').put(lock, 'lock')
  await tx.done
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])
const sameBlob = async (a: Blob, b: Blob) => a.type === b.type && sameBytes(new Uint8Array(await a.arrayBuffer()), new Uint8Array(await b.arrayBuffer()))

type Side = { days: 'days' | 'sealedDays'; photos: 'photos' | 'sealedPhotos' }
const PLAIN: Side = { days: 'days', photos: 'photos' }
const SEALED: Side = { days: 'sealedDays', photos: 'sealedPhotos' }

/** Changes whenever the thing is written again. */
const stampOf = (x: Day | StoredPhoto | SealedDay | SealedPhoto) =>
  'updatedAt' in x ? `${x.date} ${x.updatedAt}` : 'addedAt' in x ? `${x.id} ${x.addedAt}` : `${x.id} ${('body' in x ? x.body : x).iv}`

/**
 * Carries the whole diary from one side to the other. The old side is emptied only in the same single step that
 * changes the lock, and only when everything on it has been copied, read back and compared. If anything stops it
 * before that, the diary is still exactly what it was.
 */
async function carry(
  [from, to]: [Side, Side],
  copyDay: (x: never) => Promise<string>,
  copyPhoto: (x: never) => Promise<string>,
  finish: (tx: Changing) => unknown,
  onStep: (done: number, all: number) => void,
) {
  const d = await db
  /** What each thing looked like when it was copied, and the name of its copy. */
  const copies = new Map<string, string>()
  for (let tries = 0; tries < 5; tries++) {
    const days = await d.getAll(from.days)
    const photos = await d.getAll(from.photos)
    const all = days.length + photos.length
    let done = 0
    for (const [things, copy] of [[days, copyDay], [photos, copyPhoto]] as const)
      for (const x of things) {
        if (!copies.has(stampOf(x))) copies.set(stampOf(x), await copy(x as never))
        onStep(++done, all)
      }

    const tx: Changing = d.transaction(['days', 'photos', 'sealedDays', 'sealedPhotos', 'lock', 'marks'] as StoreName[], 'readwrite', { durability: 'strict' })
    const [nowDays, nowPhotos, toDays, toPhotos] = await Promise.all([
      tx.objectStore(from.days).getAll(),
      tx.objectStore(from.photos).getAll(),
      tx.objectStore(to.days).getAllKeys(),
      tx.objectStore(to.photos).getAllKeys(),
    ])
    const needed = [nowDays, nowPhotos].map((things) => things.map((x) => copies.get(stampOf(x))))
    const there = [new Set(toDays), new Set(toPhotos)]
    if (needed.every((names, i) => names.every((n) => n !== undefined && there[i].has(n)))) {
      // A day emptied in another window in the meantime leaves a copy that is no longer wanted.
      for (const [i, store] of [to.days, to.photos].entries())
        for (const name of there[i]) if (!needed[i].includes(name)) void tx.objectStore(store).delete(name)
      void tx.objectStore(from.days).clear()
      void tx.objectStore(from.photos).clear()
      finish(tx)
      await tx.done
      saved()
      return
    }
    // Something was written meanwhile, or a copy went missing. Copies what is needed again.
    tx.done.catch(() => undefined)
    tx.abort()
    const missing = (name: string) => !there[0].has(name) && !there[1].has(name)
    for (const [stamp, name] of copies) if (missing(name)) copies.delete(stamp)
  }
  throw new Error('The diary kept changing')
}

const compare = (same: boolean) => {
  if (!same) throw new Error('A copy did not match')
}

/** Puts the lock on. From here on only sealed writing is kept. */
export async function lockDiary(lock: Lock, mine: Keys, onStep: (done: number, all: number) => void) {
  const d = await db
  if (await readLock()) throw new Error('Already locked')
  await carry(
    [PLAIN, SEALED],
    async (day: Day) => {
      const sealed = await sealDay(mine, day)
      await d.put('sealedDays', sealed)
      compare(JSON.stringify(await unsealDay(mine, (await d.get('sealedDays', sealed.id))!)) === JSON.stringify(day))
      return sealed.id
    },
    async (photo: StoredPhoto) => {
      const sealed = await sealPhoto(mine, photo)
      await d.put('sealedPhotos', sealed)
      const back = await unsealPhoto(mine, (await d.get('sealedPhotos', sealed.id))!)
      compare(back.id === photo.id && (await sameBlob(back.blob, photo.blob)))
      return sealed.id
    },
    (tx) => tx.objectStore('lock').put(lock, 'lock'),
    onStep,
  )
  holdKeys(mine)
  channel.postMessage({ keys: mine } satisfies News)
}

/** Takes the lock off. The writing can be read by anyone using this browser again. */
export async function unlockDiary(onStep: (done: number, all: number) => void) {
  const { mine } = await looking()
  if (!mine) return
  const d = await db
  await carry(
    [SEALED, PLAIN],
    async (sealed: SealedDay) => {
      const day = await unsealDay(mine, sealed)
      await d.put('days', day)
      compare(JSON.stringify(await d.get('days', day.date)) === JSON.stringify(day))
      return day.date
    },
    async (sealed: SealedPhoto) => {
      const photo = await unsealPhoto(mine, sealed)
      await d.put('photos', photo)
      compare(await sameBlob((await d.get('photos', photo.id))!.blob, photo.blob))
      return photo.id
    },
    (tx) => {
      void tx.objectStore('marks').clear()
      void tx.objectStore('lock').clear()
    },
    onStep,
  )
  holdKeys(null)
  channel.postMessage({ keys: null } satisfies News)
}

/** Clears away half-made copies, left if the browser was closed while the lock was being put on or taken off. */
export async function clearHalfMade() {
  const tx = (await db).transaction(['days', 'photos', 'sealedDays', 'sealedPhotos', 'lock'], 'readwrite')
  const extra = (await tx.objectStore('lock').get('lock')) ? PLAIN : SEALED
  void tx.objectStore(extra.days).clear()
  void tx.objectStore(extra.photos).clear()
  await tx.done
}

/** A new password or code for the same lock. */
export async function changeLock(from: Lock, to: Lock) {
  const tx = (await db).transaction('lock', 'readwrite', { durability: 'strict' })
  if ((await tx.store.get('lock'))?.id !== from.id) throw new StillLocked()
  await tx.store.put(to, 'lock')
  await tx.done
  saved()
}

/** Everything written is gone after this, for good. */
export async function eraseDiary() {
  const stores = ['days', 'photos', 'sealedDays', 'sealedPhotos', 'lock', 'marks'] as const
  const tx = (await db).transaction(stores, 'readwrite', { durability: 'strict' })
  for (const s of stores) void tx.objectStore(s).clear()
  await tx.done
  holdKeys(null)
  channel.postMessage({ erased: true } satisfies News)
  saved()
}
