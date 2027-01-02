import { boxAgain, loginHash, makeSecret, newLogin, openBox, openWith, WrongKey, type Keys, type Lock, type Opener } from '../diary/lock'
import { changeLock, eraseDiary, heldKeys, holdKeys, lockDiary, readKeys, readLock, unlockDiary } from '../diary/store'
import { pack, unpack } from '../diary/backup'
import { setAside } from '../diary/folder'
import { ask, call, NoServer, packBox, Refused, unpackBox, type Account } from './server'
import { statusNow, tell } from './status'
import { syncNow } from './sync'

type OnStep = (done: number, all: number) => void
interface Salted {
  salt: string
  rounds: number
}

/** Came in with a code by email. For an hour the password can be changed without the old one. */
let came: Account | null = null
export const cameByCode = () => !!came?.password

const here = (got: Account) => tell({ server: true, email: got.email, signedIn: true })

/** Asks how things stand. A password changed on another device is taken over, since the diary behind it is the same. */
export async function look(): Promise<Account | null> {
  const lock = await readLock()
  tell({ email: lock?.email ?? null })
  try {
    const got = await ask<Account>('GET', '/me')
    if (!lock?.email || got.lock_id !== lock.id) {
      tell({ server: true, signedIn: !lock?.email && null })
      return null
    }
    const password = got.password && unpackBox(got.password)
    if (got.email !== lock.email || (password && pack(password.data)) !== (lock.password && pack(lock.password.data))) await changeLock(lock, { ...lock, email: got.email, password })
    here(got)
    return got
  } catch (e) {
    if (e instanceof Refused && e.status === 401) tell({ server: true, signedIn: lock?.email ? false : null })
    else if (e instanceof NoServer) tell({ server: !!lock?.email })
    return null
  }
}

export const sendCode = (email: string) => call('POST', '/email', { email: email.trim() })

export async function useCode(email: string, code: string): Promise<Account> {
  came = await ask<Account>('POST', '/email/open', { email: email.trim(), code })
  return came
}

async function proofFor(email: string, password: string) {
  const { salt, rounds } = await ask<Salted>('POST', '/login/salt', { email })
  return pack(await loginHash(password, unpack(salt), rounds))
}
export async function logIn(email: string, password: string): Promise<Account> {
  const name = email.trim()
  const got = await ask<Account>('POST', '/login', { email: name, proof: await proofFor(name, password) })
  came = null
  return got
}

const way = async (password: string, box: Parameters<typeof packBox>[0]) => {
  const { salt, rounds, proof } = await newLogin(password)
  return { login: { salt: pack(salt), rounds, proof: pack(proof) }, box: packBox(box) }
}

/**
 * Makes the diary in this browser and the one in the account the same. `own` is the password of a diary here that was
 * locked before it had an account.
 */
export async function join(got: Account, by: Opener, own?: string, onStep: OnStep = () => undefined): Promise<Lock> {
  const mine = await readLock()
  let keys: Keys
  let account = got
  if (!got.lock_id) {
    // The first browser of this account. Its secret is put away with the server's key.
    const first =
      mine?.password && own !== undefined
        ? { id: mine.id, box: await boxAgain(mine.password, { password: own }, by), keys: await openWith(mine, { password: own }) }
        : await makeSecret(by)
    try {
      account = { ...(await ask<Account>('PUT', '/me/box', { lock_id: first.id, box: packBox(first.box) })), server: { key: got.server!.key, box: packBox(first.box) } }
    } catch (e) {
      if (!(e instanceof Refused && e.status === 409)) throw e
      // Another browser was first.
      return join(await ask<Account>('GET', '/me'), by, own, onStep)
    }
    if (came) came = account
    keys = first.keys
  } else {
    const box = 'password' in by ? got.password : got.server?.box
    if (!box) throw new WrongKey()
    keys = await openBox(got.lock_id, unpackBox(box), by)
  }

  const lock: Lock = { id: account.lock_id!, password: account.password && unpackBox(account.password), email: account.email }
  if (mine?.id === lock.id) {
    // The password this diary already had becomes the one of the account.
    if (!lock.password && mine.password && own !== undefined) {
      await ask('PUT', '/me/password', { password: await way(own, mine.password) })
      lock.password = mine.password
      came = null
    }
    await changeLock(mine, lock, keys)
    holdKeys(keys)
    here(account)
    void syncNow()
  } else {
    if (mine) {
      // Another secret. What is here is sealed once more, with the one of the account.
      holdKeys(await openWith(mine, { password: own ?? '' }))
      await unlockDiary(onStep)
    }
    await lockDiary(lock, keys, onStep)
    here(account)
    await syncNow(onStep)
  }
  return lock
}

/** Chooses a password, or another one. The writing stays as it is: only the box around its secret is new. */
export async function setPassword(next: string, old?: string): Promise<Lock> {
  const lock = (await readLock())!
  const got = came ?? (await ask<Account>('GET', '/me'))
  let proof: string | undefined
  let box
  if (got.server?.box) box = await boxAgain(unpackBox(got.server.box), { server: got.server.key }, { password: next })
  else {
    box = await boxAgain(unpackBox(got.password!), { password: old ?? '' }, { password: next })
    proof = await proofFor(got.email, old ?? '')
  }
  try {
    await ask('PUT', '/me/password', { ...(proof ? { proof } : {}), password: await way(next, box) })
  } catch (e) {
    // The hour is over.
    if (e instanceof Refused && e.status === 401) came = null
    throw e
  }
  came = null
  const changed = { ...lock, password: box }
  await changeLock(lock, changed)
  return changed
}

/** Opens the diary with its password. It may have been changed on another device. Null when it does not fit. */
export async function tryPassword(lock: Lock, password: string): Promise<Lock | null> {
  try {
    holdKeys(await openWith(lock, { password }))
  } catch (e) {
    if (!(e instanceof WrongKey)) throw e
    if (!lock.email) return null
    try {
      return await join(await logIn(lock.email, password), { password })
    } catch (e) {
      if (e instanceof WrongKey || e instanceof NoServer || (e instanceof Refused && e.status === 401)) return null
      throw e
    }
  }
  if (lock.email && statusNow().signedIn === false) {
    // The login ran out, and here is the password.
    const { email } = lock
    void logIn(email, password).then(here, () => undefined).then(() => syncNow())
  }
  return lock
}

/** For a diary without a password: this browser kept the keys. */
export async function ownKeys(lock: Lock): Promise<Keys | null> {
  const kept = await readKeys()
  if (kept?.id === lock.id) return kept
  const got = await look()
  return got?.server?.box ? openBox(lock.id, unpackBox(got.server.box), { server: got.server.key }) : null
}

/** This browser forgets the diary. Only once all of it is in the account. */
export async function logOut(): Promise<boolean> {
  if (!heldKeys() || !(await syncNow())) return false
  await call('POST', '/logout')
  came = null
  // The file next to the project, if there is one, is kept under another name.
  setAside()
  await eraseDiary()
  tell({ email: null, signedIn: null, at: null, trouble: null })
  return true
}
