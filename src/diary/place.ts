import { PAGE_W, type PageData, type Photo } from './types'

/** Two facing pages share one surface. `x` runs across both, so a photo can lie over the spine. */
export const acrossX = (page: number, x: number) => x + (page % 2) * PAGE_W

/**
 * Changes a photo whose `x` is given across both pages, and files it under the page its centre lies on.
 */
export function placePhoto(pages: PageData[], id: string, patch: Partial<Photo>): PageData[] {
  const from = pages.findIndex((p) => p.photos.some((f) => f.id === id))
  if (from < 0) return pages
  const old = pages[from].photos.find((f) => f.id === id)!
  const x = patch.x ?? acrossX(from, old.x)
  const to = (from & ~1) + (x >= PAGE_W ? 1 : 0)
  const photo = { ...old, ...patch, x: x - (to % 2) * PAGE_W }
  return pages.map((p, i) => {
    if (i === from && i === to) return { ...p, photos: p.photos.map((f) => (f.id === id ? photo : f)) }
    if (i === from) return { ...p, photos: p.photos.filter((f) => f.id !== id) }
    if (i === to) return { ...p, photos: [...p.photos, photo] }
    return p
  })
}
