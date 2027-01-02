import { pack, unpack } from '../diary/backup'
import type { Box, Sealed } from '../diary/lock'

type Bytes = Uint8Array<ArrayBuffer>
/** Bytes travel as letters. */
export interface PackedBox {
  salt: string
  rounds: number
  iv: string
  data: string
}

/** What the server knows about you. */
export interface Account {
  email: string
  /** Null until the first browser has put its secret away. */
  lock_id: string | null
  password: PackedBox | null
  /** The server's own way in. Only without a password, or just after a code by email. */
  server: { key: string; box: PackedBox | null } | null
}

/** The server understood, and said no. */
export class Refused extends Error {
  readonly status: number
  constructor(status: number, words: string) {
    super(words)
    this.status = status
  }
}
/** Nobody answered, or something that is not an Ink-Leaf server. */
export class NoServer extends Error {}

export async function call(method: string, path: string, body?: object | Blob, headers: Record<string, string> = {}): Promise<Response> {
  const raw = body instanceof Blob
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      body: raw ? body : body && JSON.stringify(body),
      headers: { ...(body ? { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' } : {}), ...headers },
    })
  } catch {
    throw new NoServer()
  }
  if (res.ok) return res
  const said = await res.json().then((x: { detail?: unknown }) => x.detail, () => undefined)
  // Everything this server turns down comes with a reason. Without one, something else is in the way.
  if (said === undefined) throw new NoServer()
  throw new Refused(res.status, typeof said === 'string' ? said : 'Check what you typed.')
}

export async function ask<T>(method: string, path: string, body?: object): Promise<T> {
  const res = await call(method, path, body)
  return (await res.json().catch(() => Promise.reject(new NoServer()))) as T
}

export const packBox = ({ salt, rounds, iv, data }: Box): PackedBox => ({ salt: pack(salt), rounds, iv: pack(iv), data: pack(data) })
export const unpackBox = ({ salt, rounds, iv, data }: PackedBox): Box => ({ salt: unpack(salt), rounds, iv: unpack(iv), data: unpack(data) })

const IV = 12
export const packSeal = ({ iv, data }: Sealed) => {
  const all = new Uint8Array(iv.length + data.length)
  all.set(iv)
  all.set(data, iv.length)
  return pack(all)
}
export const unpackSeal = (text: string): Sealed => {
  const all: Bytes = unpack(text)
  return { iv: all.slice(0, IV), data: all.slice(IV) }
}
export const splitBody = async (body: Blob) => ({ iv: new Uint8Array(await body.slice(0, IV).arrayBuffer()), body: body.slice(IV) })
