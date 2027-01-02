import { LINE_X, PAGE_W } from '../diary/types'

/** How far from the spine the paper starts to bend, and how deep it lies at the spine itself. */
const BEND = 110
const DEEP = 11

/** How much lower a spot on the page looks because the paper curves down into the spine there. `x` is in page units. */
export function dip(page: number, x: number) {
  const near = 1 - (page % 2 ? x : PAGE_W - x) / BEND
  return near > 0 ? DEEP * Math.min(1, near) ** 2 : 0
}

/** Ruled lines for a left and a right page, bending the same way. */
const ROWS = Array.from({ length: 16 }, (_, i) => 98.2 + 33 * i)
const flat = PAGE_W - BEND
export const RULES = {
  left: ROWS.map((y) => `M0 ${y}H${flat}Q${flat + BEND / 2} ${y} ${PAGE_W} ${y + DEEP}`).join(''),
  right: ROWS.map((y) => `M0 ${y + DEEP}Q${BEND / 2} ${y} ${BEND} ${y}H${PAGE_W}`).join(''),
}

/** How far the map below can move anything, in page units. */
export const REACH = 24
/** Covers the whole page, measured from the corner of the writing on it. */
export const MAP = { x: -LINE_X, y: -20, width: PAGE_W, height: 600 }
/** A picture for the browser's bending filter: the darker green a spot is, the further down it goes. Middle grey stays put. */
function mapOf(page: number) {
  const stops = Array.from({ length: 23 }, (_, i) => {
    const x = page ? (i * BEND) / 22 : flat + (i * BEND) / 22
    const green = Math.round((128 / 255 - dip(page, x) / REACH) * 2550) / 10
    return `<stop offset='${x / PAGE_W}' stop-color='rgb(128,${green},128)'/>`
  }).join('')
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${PAGE_W}' height='600'><linearGradient id='g'>${stops}</linearGradient><rect width='100%' height='100%' fill='url(#g)'/></svg>`)}`
}
export const MAPS = { left: mapOf(0), right: mapOf(1) }
