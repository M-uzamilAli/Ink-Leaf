import { describe, expect, it, vi } from 'vitest'
import { pack, parseBackup, unpack } from './backup'
import { boxAgain, hiddenName, loginHash, makeSecret, openBox, openWith, sealJson, tidyCode, unsealJson, WrongKey, type Lock } from './lock'

// Only the browser has a place to store things.
vi.mock('./store', () => ({}))

const FAST = 1000
const PASSWORD = { password: 'three green kites' }
/** A diary from before there were accounts, with a code on paper. */
async function made() {
  const { id, box, keys } = await makeSecret(PASSWORD, FAST)
  const lock: Lock = { id, password: box, code: await boxAgain(box, PASSWORD, { code: 'ABCD-EFGH-JKLM-NPQR-STUV-WXYZ' }, FAST) }
  return { lock, box, keys }
}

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
    const kept = new TextDecoder('latin1').decode(Uint8Array.from([lock.password!, lock.code!].flatMap((b) => [...b.salt, ...b.iv, ...b.data])))
    expect(kept).not.toContain('kites')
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
  it('takes a new password without touching the writing', async () => {
    const { lock, box, keys } = await made()
    const note = await sealJson(keys, 'day', 'x')
    const next = await boxAgain(box, PASSWORD, { password: 'seven old boats' }, FAST)
    await expect(openBox(lock.id, next, PASSWORD)).rejects.toBeInstanceOf(WrongKey)
    expect(await unsealJson(await openBox(lock.id, next, { password: 'seven old boats' }), 'day', note)).toBe('x')
    await expect(boxAgain(box, { password: 'wrong one' }, { password: 'mine now' }, FAST)).rejects.toBeInstanceOf(WrongKey)
  })
  it('opens with the server\'s key after a forgotten password', async () => {
    const begun = await makeSecret({ server: 'a key' }, FAST)
    const note = await sealJson(begun.keys, 'day', 'x')
    const locked = await boxAgain(begun.box, { server: 'a key' }, PASSWORD, FAST)
    for (const [box, by] of [[begun.box, { server: 'a key' }], [locked, PASSWORD]] as const) expect(await unsealJson(await openBox(begun.id, box, by), 'day', note)).toBe('x')
    // What the one opens, the other does not.
    await expect(openBox(begun.id, begun.box, { password: 'a key' })).rejects.toBeInstanceOf(WrongKey)
  })
  it('logs in with something that does not open the diary', async () => {
    const { lock, box } = await made()
    const hash = await loginHash(PASSWORD.password, crypto.getRandomValues(new Uint8Array(16)), FAST)
    expect(hash).toHaveLength(32)
    await expect(openBox(lock.id, box, { password: pack(hash) })).rejects.toBeInstanceOf(WrongKey)
  })
  it('never opens without a password where there is none', async () => {
    const { lock } = await made()
    await expect(openWith({ id: lock.id, password: null }, PASSWORD)).rejects.toBeInstanceOf(WrongKey)
  })
  it('takes the same password typed on another keyboard', async () => {
    const { id, box } = await makeSecret({ password: 'caf\u00e9 au lait' }, FAST)
    await expect(openBox(id, box, { password: 'cafe\u0301 au lait' })).resolves.toBeTruthy()
  })
  it('hides dates behind names that stay the same', async () => {
    const { keys } = await made()
    expect(await hiddenName(keys, 'day:2027-01-02')).toBe(await hiddenName(keys, 'day:2027-01-02'))
    expect(await hiddenName(keys, 'day:2027-01-02')).not.toBe(await hiddenName((await made()).keys, 'day:2027-01-02'))
  })
})

it('reads a code from paper, however it is typed', () => expect(tidyCode(' abcd-0o1i ')).toBe('ABCDQQLL'))

it('writes bytes as letters and back', () => {
  const bytes = crypto.getRandomValues(new Uint8Array(65_000))
  expect(unpack(pack(bytes))).toEqual(bytes)
})

it('turns away a locked backup that is damaged', () => {
  const sealed = { iv: '', data: '' }
  const box = { ...sealed, salt: '', rounds: 600_000 }
  const good = { app: 'ink-leaf', version: 2, lock: { id: 'a', password: box, code: box }, days: [{ id: 'd', about: sealed, body: sealed }], photos: [] }
  expect(parseBackup(JSON.stringify(good))).toEqual(good)
  const { code: _, ...withoutCode } = good.lock
  expect(parseBackup(JSON.stringify({ ...good, lock: withoutCode })).version).toBe(2)
  for (const bad of [{ ...good, lock: undefined }, { ...good, days: [{ id: 'd' }] }, { ...good, lock: { ...good.lock, code: { ...box, rounds: 1e12 } } }])
    expect(() => parseBackup(JSON.stringify(bad))).toThrow()
})
