import { openDB, type DBSchema, type IDBPTransaction } from 'idb'
import { isBlankDay, trimDay } from './day'
import { mergeDays } from './merge'
import { hiddenName, seal, sealJson, unseal, unsealJson, type Keys, type Lock, type Sealed } from './lock'
import type { Bookmark, CoverKey, Day } from './types'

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
  /** Small things: the bookmark and the words on the cover, this browser's own keys, and what the server already has. */
  marks: { key: string; value: Sealed | Keys | Sent }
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

/** What the two sides held when this was last the same here and on the server. */
export interface Sent {
  kind: Kind
  etag: string
  stamp: string
}
export type Kind = 'day' | 'photo' | 'voice' | 'mark'
const KEYS = 'keys'
const SENT = 'sent:'
const allSent = () => IDBKeyRange.bound(SENT, `${SENT}\uffff`)

/** The diary is locked, and this window does not hold its key. */
export class StillLocked extends Error {}

/** Kept in memory only, and only while the diary is open. */
let keys: Keys | null = null
export const holdKeys = (mine: Keys | null) => void (keys = mine)
export const heldKeys = () => keys

export const readLock = async () => (await db).get('lock', 'lock')
/** Kept only while there is no password. Even this browser cannot look inside them. */
export const readKeys = async () => (await (await db).get('marks', KEYS)) as Keys | undefined

type News = { day: string } | { mark: MarkName } | { keys: Keys | null } | { erased: true }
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

/** The bookmark or the cover came from another device. */
export const onMarkArrived = (fn: (name: MarkName) => void) => listen((news) => 'mark' in news && fn(news.mark))

export const onErasedElsewhere = (fn: () => void) => listen((news) => 'erased' in news && fn())

/** Hears of everything this window saves, and whether it came from the server. */
type Hear = (arrived: boolean) => void
const hearing = new Set<Hear>()
export const onSaved = (fn: Hear) => void hearing.add(fn)
const saved = (arrived = false) => hearing.forEach((fn) => fn(arrived))

/** Tells every window, this one too, that something was changed by other means than its own pages. */
function tellAll(news: News) {
  const other = new BroadcastChannel('ink-leaf')
  other.postMessage(news)
  other.close()
}
export const announce = (date: string) => tellAll({ day: date })

/** Looks things up in one go, so the lock cannot change halfway. */
async function looking() {
  const tx = (await db).transaction(['days', 'photos', 'sealedDays', 'sealedPhotos', 'lock', 'marks'])
  const lock = await tx.objectStore('lock').get('lock')
  if (lock && keys?.id !== lock.id) throw new StillLocked()
  return { tx, mine: lock ? keys : null }
}

/** Saves only if the lock is as this window believes it to be. Everything is asked for at once, so it still works while the page is closing. */
async function save(mine: Keys | null, work: (tx: Changing) => Promise<unknown>, arrived = false) {
  const tx = (await db).transaction(['days', 'photos', 'sealedDays', 'sealedPhotos', 'lock', 'marks'] as StoreName[], 'readwrite')
  const lock = tx.objectStore('lock').get('lock')
  work(tx).catch(() => undefined)
  if ((await lock)?.id !== mine?.id) {
    tx.done.catch(() => undefined)
    tx.abort()
    throw new StillLocked()
  }
  await tx.done
  saved(arrived)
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

/** Kept beside the days of a sealed diary. The bookmark names a date, so it is sealed as well. */
export interface Marks {
  bookmark: Bookmark | null
  /** What the cover looks like, so the diary is the same book on every device. */
  cover: { name: string; title: string; cover: CoverKey }
}
export type MarkName = keyof Marks
const MARKS: MarkName[] = ['bookmark', 'cover']

export async function readMark<N extends MarkName>(name: N): Promise<Marks[N] | null> {
  const { tx, mine } = await looking()
  const found = mine && (await tx.objectStore('marks').get(name))
  return found ? unsealJson<Marks[N]>(mine, name, found as Sealed) : null
}
export async function writeMark<N extends MarkName>(name: N, mark: Marks[N]) {
  const mine = keys
  if (!mine) return
  await inLine(async () => {
    const sealed = await sealJson(mine, name, mark)
    await save(mine, (tx) => tx.objectStore('marks').put(sealed, name))
  })
}

/** Something sealed, whichever kind it is, as it travels to the server and back. */
export interface Part {
  about: Sealed
  iv: Sealed['iv']
  body: Blob
}
const hex = (bytes: Uint8Array) => [...bytes].map((n) => n.toString(16).padStart(2, '0')).join('')
const markIds = async (mine: Keys) => new Map(await Promise.all(MARKS.map(async (name) => [await hiddenName(mine, `mark:${name}`), name] as const)))

/** Everything here and what the server had of it, without needing to open anything. A stamp changes whenever the thing does. */
export async function readStamps(mine: Keys) {
  const names = await markIds(mine)
  const tx = (await db).transaction(['sealedDays', 'sealedPhotos', 'marks'])
  const [days, photos, sentKeys, sentValues, ...marks] = await Promise.all([
    tx.objectStore('sealedDays').getAll(),
    tx.objectStore('sealedPhotos').getAll(),
    tx.objectStore('marks').getAllKeys(allSent()),
    tx.objectStore('marks').getAll(allSent()),
    ...[...names.values()].map((name) => tx.objectStore('marks').get(name)),
  ])
  const here = new Map<string, { kind: Kind; stamp: string }>()
  for (const d of days) here.set(d.id, { kind: 'day', stamp: hex(d.body.iv) })
  for (const p of photos) here.set(p.id, { kind: p.voice ? 'voice' : 'photo', stamp: hex(p.iv) })
  for (const [i, id] of [...names.keys()].entries()) if (marks[i]) here.set(id, { kind: 'mark', stamp: hex((marks[i] as Sealed).iv) })
  return { here, sent: new Map(sentKeys.map((key, i) => [key.slice(SENT.length), sentValues[i] as Sent])) }
}

export async function readPart(mine: Keys, id: string, kind: Kind): Promise<Part | null> {
  const d = await db
  if (kind === 'day') {
    const found = await d.get('sealedDays', id)
    return found ? { about: found.about, iv: found.body.iv, body: new Blob([found.body.data]) } : null
  }
  if (kind === 'mark') {
    const name = (await markIds(mine)).get(id)
    const found = name && ((await d.get('marks', name)) as Sealed | undefined)
    return found ? { about: await sealJson(mine, `about ${id}`, name), iv: found.iv, body: new Blob([found.data]) } : null
  }
  const found = await d.get('sealedPhotos', id)
  return found ? { about: found.about, iv: found.iv, body: found.blob } : null
}

/** The server has this now, just as it is here. */
export const noteSent = async (id: string, sent: Sent) => void (await (await db).put('marks', sent, SENT + id))
export const forgetSent = async (id: string) => void (await (await db).delete('marks', SENT + id))

const storeOf = (kind: Kind) => (kind === 'day' ? 'sealedDays' : kind === 'mark' ? 'marks' : 'sealedPhotos')

/** Puts in, or takes out, what the server says. Only if it is still as `was` here: what was just written is never lost. */
async function arrive(mine: Keys, id: string, kind: Kind, part: Part | null, was: string | undefined, sent: Sent | null) {
  const name = kind === 'mark' ? (await markIds(mine)).get(id) : undefined
  if (kind === 'mark' && !name) return true
  const data = part && kind !== 'photo' && kind !== 'voice' ? new Uint8Array(await part.body.arrayBuffer()) : null
  // Seals that do not fit are not let in.
  const about = part && (await unsealJson<unknown>(mine, `about ${id}`, part.about))
  const date = kind === 'day' ? (about as string | null) : null
  let done = false
  await inLine(() =>
    save(
      mine,
      async (tx) => {
        const key = name ?? id
        const now = await tx.objectStore(storeOf(kind)).get(key)
        const stamp = now && hex(('body' in now ? now.body : (now as Sealed)).iv)
        if (stamp !== was) return
        if (!part) void tx.objectStore(storeOf(kind)).delete(key)
        else if (kind === 'day') void tx.objectStore('sealedDays').put({ id, about: part.about, body: { iv: part.iv, data: data! } })
        else if (kind === 'mark') void tx.objectStore('marks').put({ iv: part.iv, data: data! }, key)
        else void tx.objectStore('sealedPhotos').put({ id, ...(kind === 'voice' ? { voice: true } : {}), about: part.about, iv: part.iv, blob: part.body })
        void (sent ? tx.objectStore('marks').put(sent, SENT + id) : tx.objectStore('marks').delete(SENT + id))
        done = true
      },
      true,
    ),
  )
  if (!done) return false
  if (name) tellAll({ mark: name })
  return date ?? true
}
export async function takePart(mine: Keys, id: string, kind: Kind, part: Part, etag: string, was: string | undefined) {
  const date = await arrive(mine, id, kind, part, was, { kind, etag, stamp: hex(part.iv) })
  if (typeof date === 'string') announce(date)
  return !!date
}
/** Another device took it out. */
export async function dropPart(mine: Keys, id: string, kind: Kind, was: string) {
  const found = kind === 'day' && (await (await db).get('sealedDays', id))
  const gone = !!(await arrive(mine, id, kind, null, was, null))
  if (gone && found) announce(await unsealDate(mine, found))
  return gone
}

/** Two devices wrote on this day apart from each other. Keeps the writing of both, to be sent once more. */
export async function mergePart(mine: Keys, id: string, part: Part, etag: string, was: string) {
  const here = await (await db).get('sealedDays', id)
  if (!here || hex(here.body.iv) !== was) return false
  const theirs = await unsealDay(mine, { id, about: part.about, body: { iv: part.iv, data: new Uint8Array(await part.body.arrayBuffer()) } })
  const both = await sealDay(mine, mergeDays(await unsealDay(mine, here), theirs))
  // The stamp is one this browser never had, so the merged day counts as changed here.
  const date = await arrive(mine, id, 'day', { about: both.about, iv: both.body.iv, body: new Blob([both.body.data]) }, was, { kind: 'day', etag, stamp: '' })
  if (typeof date === 'string') announce(date)
  return !!date
}

/** The pictures and recordings that lie on a page somewhere. */
export async function usedPhotos(mine: Keys) {
  const days = await Promise.all((await (await db).getAll('sealedDays')).map((d) => unsealDay(mine, d)))
  return new Set(await Promise.all(days.flatMap((d) => d.pages.flatMap((p) => p.photos.map((ph) => photoName(mine, ph.blobId))))))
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

/** Keeps the lock, and with it the keys when there is no password to ask for. */
function keepLock(tx: Pick<Changing, 'objectStore'>, lock: Lock, mine: Keys | null) {
  void tx.objectStore('lock').put(lock, 'lock')
  if (lock.password) void tx.objectStore('marks').delete(KEYS)
  else if (mine) void tx.objectStore('marks').put(mine, KEYS)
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
    (tx) => keepLock(tx, lock, mine),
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

/** A new password for the same diary, or an account to keep it in. */
export async function changeLock(from: Lock, to: Lock, mine = keys) {
  const tx = (await db).transaction(['lock', 'marks'], 'readwrite', { durability: 'strict' })
  if ((await tx.objectStore('lock').get('lock'))?.id !== from.id) throw new StillLocked()
  keepLock(tx, to, mine)
  await tx.done
  saved()
  if (mine) channel.postMessage({ keys: mine } satisfies News)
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
