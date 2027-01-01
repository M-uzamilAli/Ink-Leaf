import { useEffect, useState } from 'react'
import { newId } from '../diary/day'
import { readPhoto, writePhoto } from '../diary/store'
import { PAGE_H, PAGE_W, type Photo } from '../diary/types'

const MAX_SIDE = 1600
const urls = new Map<string, string>()

/** Lets go of every picture that was shown. */
export function forgetPhotos() {
  for (const url of urls.values()) URL.revokeObjectURL(url)
  urls.clear()
}

/**
 * Shrinks a picture so the diary stays fast, stores it, and returns it ready to tape on a page.
 * With no place given it goes by the right margin, where words can run beside it. `shift` fans out several.
 */
export async function importPhoto(file: Blob, shift = 0, x?: number, y = PAGE_H / 2 - 30): Promise<Photo> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not store picture'))), 'image/webp', 0.86),
  )
  const blobId = newId()
  await writePhoto({ id: blobId, blob, addedAt: Date.now() })
  const ratio = canvas.height / canvas.width
  const width = ratio > 1.2 ? 190 : 250
  const place = x === undefined ? { x: PAGE_W - 40 - width / 2 - shift, y: y + shift } : { x: x + shift, y: y + shift }
  return { id: newId(), blobId, ...place, width, ratio, tilt: Math.round(Math.random() * 8 - 4) || 2, caption: '' }
}

/** undefined while loading, null when the picture is missing. */
export function usePhotoUrl(blobId: string) {
  const [url, setUrl] = useState<string | null | undefined>(urls.get(blobId))
  useEffect(() => {
    const known = urls.get(blobId)
    if (known) return setUrl(known)
    let live = true
    readPhoto(blobId)
      .then((p) => {
        if (p && !urls.has(blobId)) urls.set(blobId, URL.createObjectURL(p.blob))
        if (live) setUrl(urls.get(blobId) ?? null)
      })
      .catch(() => live && setUrl(null))
    return () => {
      live = false
    }
  }, [blobId])
  return url
}
