import { blankPage, isBlankPage, newId, trimDay } from './day'
import { styledOf } from './styled'
import type { Day, PageData } from './types'

/** Whether everything on `page` is on `other` as well. */
const covers = (other: PageData, page: PageData) =>
  other.text.includes(page.text.trim()) &&
  page.strokes.every((s) => other.strokes.some((o) => o.id === s.id)) &&
  page.photos.every((p) => other.photos.some((o) => o.id === p.id))

/**
 * One day, written on two devices that did not know of each other. The newest stays as it is. Pages of the other that
 * say something else are laid behind it, so nothing is lost and you can choose yourself what goes.
 */
export function mergeDays(a: Day, b: Day): Day {
  const [newest, other] = a.updatedAt >= b.updatedAt ? [a, b] : [b, a]
  const extra = other.pages
    .filter((page) => !isBlankPage(page) && !newest.pages.some((p) => covers(p, page)))
    .map((page) => ({ ...page, id: newId(), runs: styledOf(page, other).runs, runsOn: undefined }))
  if (!extra.length) return newest
  const pages = [...trimDay(newest).pages, ...extra]
  // Paper has two sides.
  if (pages.length % 2) pages.push(blankPage())
  return { ...newest, pages, updatedAt: Math.max(a.updatedAt, b.updatedAt) + 1 }
}
