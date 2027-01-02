import { adoptSealed, heldKeys, readAllDays, readAllPhotos, readDay, readSealed, unsealDay, unsealPhoto, writeDay, writePhoto } from './store'
import { todayKey } from './day'
import { openWith, WrongKey, type Box, type Keys, type Lock, type Sealed } from './lock'
import type { Day } from './types'

interface Backup {
  app: 'ink-leaf'
  version: 1
  days: Day[]
  photos: { id: string; data: string }[]
}

/** The same, sealed. It opens with the password the diary had when it was saved. */
export interface LockedBackup {
  app: 'ink-leaf'
  version: 2
  lock: { id: string; password: Packed<Box>; code: Packed<Box> }
  days: { id: string; about: Packed<Sealed>; body: Packed<Sealed> }[]
  photos: { id: string; about: Packed<Sealed>; iv: string; data: string }[]
}
/** Bytes written out as letters, so they fit in a text file. */
type Packed<T> = { [K in keyof T]: T[K] extends Uint8Array ? string : T[K] }

const PIECE = 0x8000
export function pack(bytes: Uint8Array) {
  let out = ''
  for (let i = 0; i < bytes.length; i += PIECE) out += String.fromCharCode(...bytes.subarray(i, i + PIECE))
  return btoa(out)
}
export const unpack = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

const packSealed = ({ iv, data }: Sealed) => ({ iv: pack(iv), data: pack(data) })
const unpackSealed = ({ iv, data }: Packed<Sealed>): Sealed => ({ iv: unpack(iv), data: unpack(data) })
const packBox = (box: Box) => ({ ...packSealed(box), salt: pack(box.salt), rounds: box.rounds })
const unpackBox = (box: Packed<Box>): Box => ({ ...unpackSealed(box), salt: unpack(box.salt), rounds: box.rounds })

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

async function lockedBackup(): Promise<LockedBackup | null> {
  const found = await readSealed()
  if (!found) return null
  const { lock, days, photos } = found
  return {
    app: 'ink-leaf',
    version: 2,
    lock: { id: lock.id, password: packBox(lock.password), code: packBox(lock.code) },
    days: days.map((d) => ({ id: d.id, about: packSealed(d.about), body: packSealed(d.body) })),
    photos: await Promise.all(
      photos.map(async (p) => ({ id: p.id, about: packSealed(p.about), iv: pack(p.iv), data: pack(new Uint8Array(await p.blob.arrayBuffer())) })),
    ),
  }
}

async function openBackup(): Promise<Backup> {
  const [days, stored] = await Promise.all([readAllDays(), readAllPhotos()])
  const photos = await Promise.all(stored.map(async (p) => ({ id: p.id, data: await toDataUrl(p.blob) })))
  return { app: 'ink-leaf', version: 1, days, photos }
}

/** A locked diary makes a locked backup. */
export const currentBackup = async () => (await lockedBackup()) ?? (await openBackup())

export async function saveBackup() {
  const backup = await currentBackup()
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `ink-leaf-backup-${todayKey()}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return backup.days.length
}

const isList = Array.isArray
const isText = (x: unknown) => typeof x === 'string'
const isSealed = (x?: Packed<Sealed>) => isText(x?.iv) && isText(x?.data)
// A damaged file should not keep the browser counting for hours.
const isBox = (x?: Packed<Box>) => isSealed(x) && isText(x?.salt) && Number.isInteger(x?.rounds) && x!.rounds > 0 && x!.rounds <= 5_000_000

const isLockedBackup = (data: LockedBackup) =>
  isText(data.lock?.id) &&
  isBox(data.lock.password) &&
  isBox(data.lock.code) &&
  isList(data.days) &&
  data.days.every((d) => isText(d.id) && isSealed(d.about) && isSealed(d.body)) &&
  isList(data.photos) &&
  data.photos.every((p) => isText(p.id) && isSealed(p.about) && isText(p.iv) && isText(p.data))

const isBackup = (data: Backup) =>
  isList(data.photos) &&
  data.photos.every((p) => typeof p.id === 'string' && /^data:image\//.test(p.data)) &&
  isList(data.days) &&
  data.days.every(
    (d) =>
      /^\d{4}-\d{2}-\d{2}$/.test(d.date) &&
      typeof d.updatedAt === 'number' &&
      isList(d.pages) &&
      d.pages.length >= 2 &&
      d.pages.every((p) => typeof p.text === 'string' && (!p.runs || isList(p.runs)) && (!p.runsOn || p.runsOn === '\n') && isList(p.strokes) && isList(p.photos)),
  )

export function parseBackup(text: string): Backup | LockedBackup {
  const data = JSON.parse(text) as Backup | LockedBackup
  const ok = data?.app === 'ink-leaf' && (data.version === 1 ? isBackup(data) : data.version === 2 && isLockedBackup(data))
  if (!ok) throw new Error('Not an Ink-Leaf backup')
  return data
}

const lockOf = ({ lock }: LockedBackup): Lock => ({ id: lock.id, password: unpackBox(lock.password), code: unpackBox(lock.code) })
const dayOf = (d: LockedBackup['days'][number]) => ({ id: d.id, about: unpackSealed(d.about), body: unpackSealed(d.body) })
const photoOf = (p: LockedBackup['photos'][number]) => ({ id: p.id, about: unpackSealed(p.about), iv: unpack(p.iv), blob: new Blob([unpack(p.data)]) })

/** Puts a locked backup in as it is, lock and all. Only for a browser that has no diary yet. */
export const adoptBackup = (locked: LockedBackup) => adoptSealed(lockOf(locked), locked.days.map(dayOf), locked.photos.map(photoOf))

/** Opens a locked backup. Without `words` it tries the key of this diary. Throws WrongKey when it does not fit. */
export async function unlockBackup(locked: LockedBackup, words?: string): Promise<Backup> {
  const lock = lockOf(locked)
  const held = heldKeys()
  let keys: Keys
  if (words === undefined) {
    if (held?.id !== lock.id) throw new WrongKey()
    keys = held
  } else keys = await openWith(lock, { password: words }).catch((e) => (e instanceof WrongKey ? openWith(lock, { code: words }) : Promise.reject(e)))
  const days = await Promise.all(locked.days.map((d) => unsealDay(keys, dayOf(d))))
  const photos = await Promise.all(
    locked.photos.map(async (p) => {
      const photo = await unsealPhoto(keys, photoOf(p))
      return { id: photo.id, data: await toDataUrl(photo.blob) }
    }),
  )
  const backup: Backup = { app: 'ink-leaf', version: 1, days, photos }
  if (!isBackup(backup)) throw new Error('Not an Ink-Leaf backup')
  return backup
}

/** A backup never overwrites a day that was edited more recently on this laptop. */
export const shouldRestore = (incoming: Day, existing?: Day) => !existing || incoming.updatedAt > existing.updatedAt

export async function restoreBackup({ days, photos }: Backup) {
  for (const p of photos) {
    await writePhoto({ id: p.id, blob: await (await fetch(p.data)).blob(), addedAt: Date.now() })
  }
  let restored = 0
  for (const day of days) {
    if (!shouldRestore(day, await readDay(day.date))) continue
    await writeDay(day)
    restored++
  }
  return { restored, kept: days.length - restored }
}
