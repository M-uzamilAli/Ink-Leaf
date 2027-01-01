import { readAllDays, readAllPhotos, readDay, writeDay, writePhoto } from './store'
import { todayKey } from './day'
import type { Day } from './types'

interface Backup {
  app: 'ink-leaf'
  version: 1
  days: Day[]
  photos: { id: string; data: string }[]
}

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

export async function saveBackup() {
  const [days, stored] = await Promise.all([readAllDays(), readAllPhotos()])
  const photos = await Promise.all(stored.map(async (p) => ({ id: p.id, data: await toDataUrl(p.blob) })))
  const backup: Backup = { app: 'ink-leaf', version: 1, days, photos }
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `ink-leaf-backup-${todayKey()}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return days.length
}

const isList = Array.isArray

export function parseBackup(text: string): Backup {
  const data = JSON.parse(text) as Backup
  const ok =
    data?.app === 'ink-leaf' &&
    data.version === 1 &&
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
  if (!ok) throw new Error('Not an Ink-Leaf backup')
  return data
}

/** A backup never overwrites a day that was edited more recently on this laptop. */
export const shouldRestore = (incoming: Day, existing?: Day) => !existing || incoming.updatedAt > existing.updatedAt

export async function restoreBackup(file: File) {
  const { days, photos } = parseBackup(await file.text())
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
