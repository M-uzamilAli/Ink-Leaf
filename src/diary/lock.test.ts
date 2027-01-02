import { describe, expect, it, vi } from 'vitest'
import { pack, parseBackup, unpack } from './backup'
import { hiddenName, makeLock, newCode, openWith, sealJson, tidyCode, unsealJson, withNew, WrongKey } from './lock'

// Only the browser has a place to store things.
vi.mock('./store', () => ({}))

const FAST = 1000
const made = () => makeLock('three green kites', 'ABCD-EFGH-JKLM-NPQR-STUV-WXYZ', FAST)

describe('the lock', () => {
  it('opens with the password or the code, to the same writing', async () => {
    const { lock, keys } = await made()
    const note = await sealJson(keys, 'day', { text: 'Rain all morning' })
    for (const by of [{ password: 'three green kites' }, { code: 'abcd efgh jklm npqr stuv wxyz' }])
      expect(await unsealJson(await openWith(lock, by), 'day', note)).toEqual({ text: 'Rain all morning' })
  })
  it('stays shut for anything else', async () => {
    const { lock } = await made()
    await expect(openWith(lock, { password: 'three green kite' })).rejects.toBeInstanceOf(WrongKey)
    await expect(openWith(lock, { code: 'three green kites' })).rejects.toBeInstanceOf(WrongKey)
    await expect(openWith(lock, { password: 'ABCD-EFGH-JKLM-NPQR-STUV-WXYZ' })).rejects.toBeInstanceOf(WrongKey)
  })
  it('keeps nothing that gives it away', async () => {
    const { lock, keys } = await made()
    const kept = new TextDecoder('latin1').decode(Uint8Array.from([lock.password, lock.code].flatMap((b) => [...b.salt, ...b.iv, ...b.data])))
    expect(kept).not.toContain('kites')
    expect(JSON.stringify(Object.keys(lock).sort())).toBe('["code","id","password"]')
    await expect(crypto.subtle.exportKey('raw', keys.seal)).rejects.toThrow()
  })
  it('seals the same words differently each time', async () => {
    const { keys } = await made()
    const [a, b] = [await sealJson(keys, 'day', 'x'), await sealJson(keys, 'day', 'x')]
    expect(a.data).not.toEqual(b.data)
  })
  it('notices writing that was changed or put in another place', async () => {
    const { keys } = await made()
    const note = await sealJson(keys, 'day 1', 'x')
    await expect(unsealJson(keys, 'day 2', note)).rejects.toThrow()
    note.data[0] ^= 1
    await expect(unsealJson(keys, 'day 1', note)).rejects.toThrow()
  })
  it('takes a new password without touching the writing or the code', async () => {
    const { lock, keys } = await made()
    const note = await sealJson(keys, 'day', 'x')
    const next = await withNew(lock, { code: 'ABCDEFGHJKLMNPQRSTUVWXYZ' }, { password: 'seven old boats' }, FAST)
    await expect(openWith(next, { password: 'three green kites' })).rejects.toBeInstanceOf(WrongKey)
    expect(await unsealJson(await openWith(next, { password: 'seven old boats' }), 'day', note)).toBe('x')
    expect(next.code).toEqual(lock.code)
    await expect(withNew(lock, { password: 'wrong one' }, { password: 'mine now' }, FAST)).rejects.toBeInstanceOf(WrongKey)
  })
  it('takes the same password typed on another keyboard', async () => {
    const { lock } = await makeLock('caf\u00e9 au lait', newCode(), FAST)
    await expect(openWith(lock, { password: 'cafe\u0301 au lait' })).resolves.toBeTruthy()
  })
  it('hides dates behind names that stay the same', async () => {
    const { keys } = await made()
    expect(await hiddenName(keys, 'day:2027-01-02')).toBe(await hiddenName(keys, 'day:2027-01-02'))
    expect(await hiddenName(keys, 'day:2027-01-02')).not.toBe(await hiddenName((await made()).keys, 'day:2027-01-02'))
  })
})

it('makes codes that are easy to copy by hand', () => {
  const codes = Array.from({ length: 200 }, newCode)
  for (const c of codes) expect(c).toMatch(/^([2-9A-HJ-NP-Z]{4}-){5}[2-9A-HJ-NP-Z]{4}$/)
  expect(new Set(codes).size).toBe(200)
  expect(tidyCode(' abcd-0o1i ')).toBe('ABCDQQLL')
})

it('writes bytes as letters and back', () => {
  const bytes = crypto.getRandomValues(new Uint8Array(65_000))
  expect(unpack(pack(bytes))).toEqual(bytes)
})

it('turns away a locked backup that is damaged', () => {
  const sealed = { iv: '', data: '' }
  const box = { ...sealed, salt: '', rounds: 600_000 }
  const good = { app: 'ink-leaf', version: 2, lock: { id: 'a', password: box, code: box }, days: [{ id: 'd', about: sealed, body: sealed }], photos: [] }
  expect(parseBackup(JSON.stringify(good))).toEqual(good)
  for (const bad of [{ ...good, lock: undefined }, { ...good, days: [{ id: 'd' }] }, { ...good, lock: { ...good.lock, code: { ...box, rounds: 1e12 } } }])
    expect(() => parseBackup(JSON.stringify(bad))).toThrow()
})
