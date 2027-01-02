import { expect, it } from 'vitest'
import { partsOf, type Sound } from './sound'

const RATE = 44100
const loudness = (s: Float32Array) => Math.sqrt(s.reduce((n, x) => n + x * x, 0) / s.length)

it.each<Sound>(['lift', 'turn', 'drop', 'close', 'photo', 'rub', 'whisk', 'key', 'unlock', 'stuck', 'snap'])('%s is quiet, and starts and ends without a click', (sound) => {
  for (const { samples, volume } of partsOf(sound, RATE, 0.6)) {
    expect(samples.every(Number.isFinite)).toBe(true)
    expect(samples.reduce((m, x) => Math.max(m, Math.abs(x)), 0)).toBeCloseTo(1)
    expect(volume).toBeLessThanOrEqual(0.15)
    expect(Math.abs(samples[0])).toBeLessThan(0.05)
    expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.05)
  }
})
it('lasts as long as the page takes to turn', () => {
  const [{ samples }] = partsOf('turn', RATE, 0.7)
  expect(samples.length / RATE).toBeCloseTo(0.82, 1)
})
it('is loudest in the middle of a turn', () => {
  const [{ samples }] = partsOf('turn', RATE, 0.7)
  const third = Math.floor(samples.length / 3)
  expect(loudness(samples.slice(third, 2 * third))).toBeGreaterThan(2 * loudness(samples.slice(0, third / 2)))
})
it('sets the cover down just before it stops, or at once when nothing moves', () => {
  expect(partsOf('close', RATE, 1.2).at(-1)!.after).toBeCloseTo(1, 1)
  expect(partsOf('close', RATE, 0).map((p) => p.after)).toEqual([0])
})
