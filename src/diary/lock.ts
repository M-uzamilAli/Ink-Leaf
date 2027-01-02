/**
 * The lock on the diary.
 *
 * Everything written is sealed with one secret, made at random. The secret itself is kept only in two small boxes:
 * one opens with the password, the other with the recovery code. Neither of those is ever stored, and nor is the secret.
 */

type Bytes = Uint8Array<ArrayBuffer>

/** Something only the right key can read. The browser checks it has not been changed. */
export interface Sealed {
  iv: Bytes
  data: Bytes
}

/** The diary's secret, shut away behind a password or a code. */
export interface Box extends Sealed {
  salt: Bytes
  /** How many times the password is worked over. Makes guessing slow. */
  rounds: number
}

export interface Lock {
  id: string
  password: Box
  code: Box
}

/** What an open diary holds in memory. The browser will use these keys, but never show them. */
export interface Keys {
  id: string
  seal: CryptoKey
  name: CryptoKey
}

/** The password or the code is not the right one. */
export class WrongKey extends Error {}

export const MIN_PASSWORD = 8
const ROUNDS = 600_000

/** Browsers only offer this on pages they trust to be untouched on the way. */
export const canLock = () => !!globalThis.crypto?.subtle

const utf8 = (text: string): Bytes => new TextEncoder().encode(text)
const random = (size: number): Bytes => crypto.getRandomValues(new Uint8Array(size))

/** The same letters can be typed in more than one way, depending on the keyboard. */
const fromPassword = (password: string) => password.normalize('NFKC')

// No letters that are easily mistaken for each other on paper.
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
/** Six groups of four letters, far too many to guess. */
export const newCode = () => [...random(24)].map((n) => LETTERS[n % 32]).join('').replace(/.{4}(?=.)/g, '$&-')
/** A code read from paper: spaces, dashes and small letters make no difference. */
export const tidyCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/[O0]/g, 'Q').replace(/[I1]/g, 'L')
const fromCode = (code: string) => `code:${tidyCode(code)}`

async function slowKey(words: string, salt: Bytes, rounds: number) {
  const base = await crypto.subtle.importKey('raw', utf8(words), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

async function shut(secret: Bytes, words: string, rounds: number): Promise<Box> {
  const [salt, iv] = [random(16), random(12)]
  const key = await slowKey(words, salt, rounds)
  return { salt, rounds, iv, data: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, secret)) }
}

async function unshut({ salt, rounds, iv, data }: Box, words: string): Promise<Bytes> {
  const key = await slowKey(words, salt, rounds)
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data))
  } catch {
    throw new WrongKey()
  }
}

async function keysFrom(id: string, secret: Bytes): Promise<Keys> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey'])
  const how = (use: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: utf8(use) })
  const [seal, name] = await Promise.all([
    crypto.subtle.deriveKey(how('seal'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
    crypto.subtle.deriveKey(how('name'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']),
  ])
  return { id, seal, name }
}

export async function makeLock(password: string, code: string, rounds = ROUNDS): Promise<{ lock: Lock; keys: Keys }> {
  const secret = random(32)
  const id = crypto.randomUUID()
  const [byPassword, byCode] = await Promise.all([shut(secret, fromPassword(password), rounds), shut(secret, fromCode(code), rounds)])
  const lock = { id, password: byPassword, code: byCode }
  // Nothing is locked until both ways back in are known to work.
  const [keys] = await Promise.all([openWith(lock, { password }), openWith(lock, { code })])
  return { lock, keys }
}

export type Opener = { password: string } | { code: string }

const secretOf = (lock: Lock, by: Opener) =>
  'password' in by ? unshut(lock.password, fromPassword(by.password)) : unshut(lock.code, fromCode(by.code))

/** Throws WrongKey when it does not fit. */
export const openWith = async (lock: Lock, by: Opener) => keysFrom(lock.id, await secretOf(lock, by))

/** A new password or a new code for the same diary. What is written stays sealed as it is. */
export async function withNew(lock: Lock, by: Opener, next: Opener, rounds = ROUNDS): Promise<Lock> {
  const secret = await secretOf(lock, by)
  const changed: Lock =
    'password' in next
      ? { ...lock, password: await shut(secret, fromPassword(next.password), rounds) }
      : { ...lock, code: await shut(secret, fromCode(next.code), rounds) }
  await openWith(changed, next)
  return changed
}

/** `place` ties it to where it belongs, so it cannot be passed off as something else. */
export async function seal({ seal }: Keys, place: string, data: Bytes): Promise<Sealed> {
  const iv = random(12)
  return { iv, data: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(place) }, seal, data)) }
}

export const unseal = async ({ seal }: Keys, place: string, { iv, data }: Sealed): Promise<Bytes> =>
  new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: utf8(place) }, seal, data))

export const sealJson = (keys: Keys, place: string, value: unknown) => seal(keys, place, utf8(JSON.stringify(value)))
export const unsealJson = async <T>(keys: Keys, place: string, sealed: Sealed) =>
  JSON.parse(new TextDecoder().decode(await unseal(keys, place, sealed))) as T

/** A name that says nothing, always the same for the same thing. */
export async function hiddenName({ name }: Keys, of: string) {
  const mark = new Uint8Array(await crypto.subtle.sign('HMAC', name, utf8(of)))
  return [...mark.slice(0, 16)].map((n) => n.toString(16).padStart(2, '0')).join('')
}
