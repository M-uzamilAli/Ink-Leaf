import { expect, it } from 'vitest'
import { replace, written } from '../diary/styled'
import { rhythm } from './pace'

const pen = { ink: 'ink', hand: 'neat' } as const

/** Types letter by letter, with this many milliseconds between letters of each word. */
function type(...words: [string, number][]) {
  const feel = rhythm()
  let now = 0
  let s = written('', pen)
  for (const [word, gap] of words)
    for (const letter of word) {
      now += gap
      const at = s.text.length
      s = feel(replace(s, at, at, letter, pen), at, 1, now)
    }
  return s
}

it('leaves calm writing as it is', () => expect(type(['a calm sentence', 260]).runs).toEqual([{ n: 15, ...pen }]))
it('marks rushed words, whole', () => {
  const { runs } = type(['slowly ', 300], ['hurrying ', 60], ['along', 60])
  expect(runs[0].pace).toBeUndefined()
  expect(runs.at(-1)).toMatchObject({ pace: 2 })
  // Every change of pace falls between words.
  let at = 0
  for (const r of runs.slice(0, -1)) expect('slowly hurrying along'.slice((at += r.n) - 1, at + 1)).toMatch(/\s/)
})
it('calms down after a pause', () => {
  const s = type(['quickly ', 60], ['x', 2000], ['yz', 250])
  expect(s.runs.at(-1)!.pace).toBeUndefined()
})
