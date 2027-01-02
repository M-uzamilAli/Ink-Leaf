import { aboutPhoto, adoptSealed, heldKeys, isVoice, readAllDays, readAllPhotos, readDay, readSealed, unsealDay, unsealPhoto, writeDay, writePhoto } from './store'
import { todayKey } from './day'
import { openWith, WrongKey, type Box, type Keys, type Lock, type Sealed } from './lock'
import type { Day } from './types'

interface Backup {
  app: 'ink-leaf'
  version: 1
  days: Day[]
  photos: ({ id: string } & Body)[]
}

/** What is in a picture or a recording. A backup has it as `data`. The file next to the project only names a file of its own for it. */
interface Body {
  data?: string
  file?: string
  blob?: Blob
}

/** The same, sealed. It opens with the password the diary had when it was saved. */
export interface LockedBackup {
  app: 'ink-leaf'
  version: 2
  lock: { id: string; password: Packed<Box>; code?: Packed<Box> }
  days: { id: string; about: Packed<Sealed>; body: Packed<Sealed> }[]
  photos: ({ id: string; voice?: true; about: Packed<Sealed>; iv: string } & Body)[]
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

const ENDINGS: Record<string, string> = { 'audio/webm': 'webm', 'audio/mp4': 'm4a' }
/** What kind of recording a file holds. Locked ones say so themselves, once they are opened. */
export const kindOf = (file: string) => Object.keys(ENDINGS).find((type) => file.endsWith(`.${ENDINGS[type]}`)) ?? ''
/** Sealed again, the same recording is a different file. */
const sealedName = (id: string, iv: Uint8Array) => `${id}-${[...iv].map((n) => n.toString(16).padStart(2, '0')).join('')}.sealed`

/** With `apart`, recordings are put in there under the name of their file, instead of in the backup itself. */
type Apart = Map<string, Blob>

async function lockedBackup(apart?: Apart): Promise<LockedBackup | null> {
  const found = await readSealed()
  if (!found) return null
  const { lock, days, photos } = found
  // Without a password there would be nothing to open the copy with.
  if (!lock.password) return null
  return {
    app: 'ink-leaf',
    version: 2,
    lock: { id: lock.id, password: packBox(lock.password), ...(lock.code ? { code: packBox(lock.code) } : {}) },
    days: days.map((d) => ({ id: d.id, about: packSealed(d.about), body: packSealed(d.body) })),
    photos: await Promise.all(
      photos.map(async (p) => {
        const sealed = { id: p.id, ...(p.voice ? { voice: p.voice } : {}), about: packSealed(p.about), iv: pack(p.iv) }
        if (!apart || !p.voice) return { ...sealed, data: pack(new Uint8Array(await p.blob.arrayBuffer())) }
        const file = sealedName(p.id, p.iv)
        apart.set(file, p.blob)
        return { ...sealed, file }
      }),
    ),
  }
}

async function openBackup(apart?: Apart): Promise<Backup> {
  const [days, stored] = await Promise.all([readAllDays(), readAllPhotos()])
  const photos = await Promise.all(
    stored.map(async (p) => {
      if (!apart || !isVoice(p.blob)) return { id: p.id, data: await toDataUrl(p.blob) }
      const file = `${p.id}.${ENDINGS[p.blob.type] ?? 'webm'}`
      apart.set(file, p.blob)
      return { id: p.id, file }
    }),
  )
  return { app: 'ink-leaf', version: 1, days, photos }
}

/** A diary with a password makes a locked backup. */
export const currentBackup = async (apart?: Apart) => (await lockedBackup(apart)) ?? (await openBackup(apart))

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

/** Names a file that lies in the folder itself, and nowhere else. */
const isFile = (x: unknown) => typeof x === 'string' && /^[\w-]+\.\w+$/.test(x)

const isLockedBackup = (data: LockedBackup) =>
  isText(data.lock?.id) &&
  isBox(data.lock.password) &&
  (!data.lock.code || isBox(data.lock.code)) &&
  isList(data.days) &&
  data.days.every((d) => isText(d.id) && isSealed(d.about) && isSealed(d.body)) &&
  isList(data.photos) &&
  data.photos.every((p) => isText(p.id) && isSealed(p.about) && isText(p.iv) && (isText(p.data) || isFile(p.file)))

const isBackup = (data: Backup) =>
  isList(data.photos) &&
  data.photos.every((p) => typeof p.id === 'string' && (p.blob ? /^(image|audio)\//.test(p.blob.type) : p.data === undefined ? isFile(p.file) : /^data:(image|audio)\//.test(p.data))) &&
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

const lockOf = ({ lock }: LockedBackup): Lock => ({ id: lock.id, password: unpackBox(lock.password), ...(lock.code ? { code: unpackBox(lock.code) } : {}) })
const dayOf = (d: LockedBackup['days'][number]) => ({ id: d.id, about: unpackSealed(d.about), body: unpackSealed(d.body) })
const photoOf = (p: LockedBackup['photos'][number], blob: Blob) => ({ id: p.id, ...(p.voice ? { voice: p.voice } : {}), about: unpackSealed(p.about), iv: unpack(p.iv), blob })

/** Brings a recording that is kept in a file of its own. Null when it is not there, or not needed. `id` is what the diary calls it. */
export type Bring = (file: string, id?: string) => Promise<Blob | null>
const nothing: Bring = async () => null
const bodyOf = async ({ data, file }: Body, bring: Bring, id?: string) => (data !== undefined ? new Blob([unpack(data)]) : bring(file!, id))

/** Puts a locked backup in as it is, lock and all. Only for a browser that has no diary yet. */
export async function adoptBackup(locked: LockedBackup, bring = nothing) {
  const photos = []
  for (const p of locked.photos) {
    const blob = await bodyOf(p, bring)
    if (blob) photos.push(photoOf(p, blob))
  }
  await adoptSealed(lockOf(locked), locked.days.map(dayOf), photos)
}

/** Opens a locked backup. Without `words` it tries the key of this diary. Throws WrongKey when it does not fit. */
export async function unlockBackup(locked: LockedBackup, words?: string, bring = nothing): Promise<Backup> {
  const lock = lockOf(locked)
  const held = heldKeys()
  let keys: Keys
  if (words === undefined) {
    if (held?.id !== lock.id) throw new WrongKey()
    keys = held
  } else keys = await openWith(lock, { password: words }).catch((e) => (e instanceof WrongKey ? openWith(lock, { code: words }) : Promise.reject(e)))
  const days = await Promise.all(locked.days.map((d) => unsealDay(keys, dayOf(d))))
  const photos = []
  for (const p of locked.photos) {
    const blob = await bodyOf(p, bring, (await aboutPhoto(keys, { id: p.id, about: unpackSealed(p.about) })).id)
    if (!blob) continue
    const photo = await unsealPhoto(keys, photoOf(p, blob))
    photos.push({ id: photo.id, blob: photo.blob })
  }
  const backup: Backup = { app: 'ink-leaf', version: 1, days, photos }
  if (!isBackup(backup)) throw new Error('Not an Ink-Leaf backup')
  return backup
}

/** A backup never overwrites a day that was edited more recently on this laptop. */
export const shouldRestore = (incoming: Day, existing?: Day) => !existing || incoming.updatedAt > existing.updatedAt

export async function restoreBackup({ days, photos }: Backup) {
  for (const p of photos) {
    // A recording that lies in a file of its own, which was not brought along.
    if (!p.blob && !p.data) continue
    await writePhoto({ id: p.id, blob: p.blob ?? (await (await fetch(p.data!)).blob()), addedAt: Date.now() })
  }
  let restored = 0
  for (const day of days) {
    if (!shouldRestore(day, await readDay(day.date))) continue
    await writeDay(day)
    restored++
  }
  return { restored, kept: days.length - restored }
}
