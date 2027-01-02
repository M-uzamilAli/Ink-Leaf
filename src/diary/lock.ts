/**
 * The lock on the diary.
 *
 * Everything written is sealed with one secret, made at random. The secret itself is kept only in small boxes: one
 * opens with the password, another with a key the server lends to whoever has the code it sent by email. The password
 * is never stored or sent, and nor is the secret.
 */

type Bytes = Uint8Array<ArrayBuffer>

/** Something only the right key can read. The browser checks it has not been changed. */
export interface Sealed {
  iv: Bytes
  data: Bytes
}

/** The diary's secret, shut away behind a password, a code or the server's key. */
export interface Box extends Sealed {
  salt: Bytes
  /** How many times the password is worked over. Makes guessing slow. */
  rounds: number
}

export interface Lock {
  id: string
  /** Null while the account has no password. This browser then keeps the keys, and the diary opens by itself. */
  password: Box | null
  /** From before there were accounts: opens with a code that was written on paper. */
  code?: Box
  /** The account this diary is kept in. */
  email?: string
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

export type Opener = { password: string } | { code: string } | { server: string }
const wordsOf = (by: Opener) => ('password' in by ? fromPassword(by.password) : 'code' in by ? fromCode(by.code) : `server:${by.server}`)

/** The start of a sealed diary: a new secret, and a first box around it. */
export async function makeSecret(by: Opener, rounds = ROUNDS): Promise<{ id: string; box: Box; keys: Keys }> {
  const id = crypto.randomUUID()
  const box = await shut(random(32), wordsOf(by), rounds)
  // Nothing is sealed until the way back in is known to work.
  return { id, box, keys: await openBox(id, box, by) }
}

/** Throws WrongKey when it does not fit. */
export const openBox = async (id: string, box: Box, by: Opener) => keysFrom(id, await unshut(box, wordsOf(by)))

/** Another box around the same secret. What is written stays sealed as it is. */
export async function boxAgain(box: Box, by: Opener, next: Opener, rounds = ROUNDS): Promise<Box> {
  const made = await shut(await unshut(box, wordsOf(by)), wordsOf(next), rounds)
  await unshut(made, wordsOf(next))
  return made
}

/** The box in this browser that these words should open. */
export function boxFor(lock: Lock, by: Opener): Box {
  const box = 'password' in by ? lock.password : 'code' in by ? lock.code : null
  if (!box) throw new WrongKey()
  return box
}
export const openWith = async (lock: Lock, by: Opener) => openBox(lock.id, boxFor(lock, by), by)

/** What the server gets to see instead of the password. With a salt of its own, it says nothing about what opens the box. */
export async function loginHash(password: string, salt: Bytes, rounds: number): Promise<Bytes> {
  const base = await crypto.subtle.importKey('raw', utf8(fromPassword(password)), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, 256))
}
export async function newLogin(password: string, rounds = ROUNDS) {
  const salt = random(16)
  return { salt, rounds, proof: await loginHash(password, salt, rounds) }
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
