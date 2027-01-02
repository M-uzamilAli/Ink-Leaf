import { expect, it } from 'vitest'
import { clothAt, LASTS } from './sway'

const spots = (outline: string) => outline.slice(1, -1).split('L').map((p) => p.split(' ').map(Number))

it('drops faster and faster, then lies still along the margin', () => {
  const tip = (t: number) => Math.max(...spots(clothAt(t, 'lay')!.outline).map(([, y]) => y))
  expect(tip(0.3) - tip(0.2)).toBeGreaterThan(tip(0.2) - tip(0.1))
  const rest = clothAt(LASTS.lay, 'lay')!
  expect(rest.lifted).toBe(0)
  const xs = spots(rest.outline).map(([x]) => x)
  // Clear of the spine, and of the words that start at 44.
  expect([Math.min(...xs), Math.max(...xs)]).toEqual([8, 26])
})
it('starts being drawn out from where it lay, and ends up gone', () => {
  expect(clothAt(0, 'pull')!.outline).toBe(clothAt(LASTS.lay, 'lay')!.outline)
  expect(clothAt(LASTS.pull, 'pull')).toBeNull()
})
