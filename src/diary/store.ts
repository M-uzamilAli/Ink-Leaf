import { openDB, type DBSchema } from 'idb'
import { isBlankDay, trimDay } from './day'
import type { Day } from './types'

export interface StoredPhoto {
  id: string
  blob: Blob
  addedAt: number
}

interface DiaryDB extends DBSchema {
  days: { key: string; value: Day }
  photos: { key: string; value: StoredPhoto }
}

const db = openDB<DiaryDB>('ink-leaf', 1, {
  upgrade(d) {
    d.createObjectStore('days', { keyPath: 'date' })
    d.createObjectStore('photos', { keyPath: 'id' })
  },
})

// Tells other open windows that a day changed, so an old window can't overwrite newer writing.
const channel = new BroadcastChannel('ink-leaf')
export function onDayChangedElsewhere(fn: (date: string) => void) {
  const listen = (e: MessageEvent<string>) => fn(e.data)
  channel.addEventListener('message', listen)
  return () => channel.removeEventListener('message', listen)
}

export const readDay = async (date: string) => (await db).get('days', date)
export const readDates = async () => (await db).getAllKeys('days')
export const readAllDays = async () => (await db).getAll('days')

export async function writeDay(day: Day) {
  if (isBlankDay(day)) await (await db).delete('days', day.date)
  else await (await db).put('days', trimDay(day))
  channel.postMessage(day.date)
}

export const readPhoto = async (id: string) => (await db).get('photos', id)
export const readAllPhotos = async () => (await db).getAll('photos')
export const writePhoto = async (photo: StoredPhoto) => void (await (await db).put('photos', photo))

const A_DAY = 24 * 60 * 60 * 1000

/** Removes pictures no page uses. Recent ones stay, because undo or another window may still need them. */
export async function clearUnusedPhotos() {
  const d = await db
  const used = new Set((await d.getAll('days')).flatMap((day) => day.pages.flatMap((p) => p.photos.map((ph) => ph.blobId))))
  for (const photo of await d.getAll('photos')) {
    if (!used.has(photo.id) && Date.now() - photo.addedAt > A_DAY) await d.delete('photos', photo.id)
  }
}
