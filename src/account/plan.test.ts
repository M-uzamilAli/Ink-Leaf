import { expect, it } from 'vitest'
import { plan } from './plan'

type Side = string | null
/** One thing: what is here, what was agreed (here and there), and what the server has. */
const what = (here: Side, agreed: [string, string] | null, there: Side, kind: 'day' | 'photo' | 'mark' = 'day') =>
  plan(
    new Map(here ? [['a', { kind, stamp: here }]] : []),
    new Map(agreed ? [['a', { kind, stamp: agreed[0], etag: agreed[1] }]] : []),
    new Map(there ? [['a', { kind, etag: there }]] : []),
  ).map((s) => s.do)[0]

it('does nothing while both sides are as they were', () => expect(what('h1', ['h1', 't1'], 't1')).toBeUndefined())
it('sends what is new here and fetches what is new there', () => {
  expect(what('h1', null, null)).toBe('send')
  expect(what('h2', ['h1', 't1'], 't1')).toBe('send')
  expect(what(null, null, 't1')).toBe('fetch')
  expect(what('h1', ['h1', 't1'], 't2')).toBe('fetch')
})
it('removes only what nobody has written on since', () => {
  expect(what(null, ['h1', 't1'], 't1')).toBe('remove there')
  expect(what('h1', ['h1', 't1'], null)).toBe('remove here')
  expect(what('h2', ['h1', 't1'], null)).toBe('send')
  expect(what(null, ['h1', 't1'], 't2')).toBe('fetch')
  expect(what(null, ['h1', 't1'], null)).toBe('forget')
})
it('merges a day that both sides wrote on, and never a picture', () => {
  expect(what('h2', ['h1', 't1'], 't2')).toBe('merge')
  expect(what('h1', null, 't1')).toBe('merge')
  expect(what('h1', null, 't1', 'photo')).toBe('same')
  expect(what('h2', ['h1', 't1'], 't2', 'mark')).toBe('fetch')
})
it('brings pictures before the pages they lie on, and removes last', () => {
  const steps = plan(
    new Map([['day', { kind: 'day', stamp: '1' }], ['old', { kind: 'photo', stamp: '1' }], ['photo', { kind: 'photo', stamp: '1' }]]),
    new Map([['old', { kind: 'photo', stamp: '1', etag: '1' }]]),
    new Map(),
  )
  expect(steps.map((s) => s.id)).toEqual(['photo', 'day', 'old'])
})
