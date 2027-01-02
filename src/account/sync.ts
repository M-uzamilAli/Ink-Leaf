import type { Keys } from '../diary/lock'
import { dropPart, forgetSent, heldKeys, mergePart, noteSent, onSaved, readPart, readStamps, takePart, usedPhotos, type Kind } from '../diary/store'
import { plan, type Step } from './plan'
import { call, NoServer, packSeal, Refused, splitBody, unpackSeal } from './server'
import { statusNow, tell } from './status'

/** Long enough to finish a few words. */
const WAIT_MS = 1500
const AGAIN_MS = 15_000
/** How often another device is looked for while the diary lies open. */
const LOOK_MS = 60_000
const LANES = 4
const MOST_ROUNDS = 5

const path = (id: string) => `/things/${id}`
interface Listed {
  id: string
  kind: Kind
  etag: string
}

type OnStep = (done: number, all: number) => void

/** One thing. False when it changed meanwhile and has to be looked at again. */
async function carryOut(mine: Keys, { id, kind, do: what, stamp, etag }: Step, used: () => Promise<Set<string>>): Promise<boolean> {
  if (what === 'forget') await forgetSent(id)
  else if (what === 'same') await noteSent(id, { kind, etag: etag!, stamp: stamp! })
  else if (what === 'send') {
    const part = await readPart(mine, id, kind)
    if (!part) return false
    const body = new Blob([part.iv, part.body])
    const res = await call('PUT', path(id), body, { 'X-Kind': kind, 'X-About': packSeal(part.about), ...(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }) })
    const sent = [...part.iv].map((n) => n.toString(16).padStart(2, '0')).join('')
    await noteSent(id, { kind, etag: ((await res.json()) as Listed).etag, stamp: sent })
    return sent === stamp
  } else if (what === 'remove there') {
    await call('DELETE', path(id), undefined, { 'If-Match': etag! })
    await forgetSent(id)
  } else if (what === 'remove here') {
    // Another device no longer uses this picture, but a page here still does. It is sent again.
    if ((kind === 'photo' || kind === 'voice') && (await used()).has(id)) return forgetSent(id), false
    return dropPart(mine, id, kind, stamp!)
  } else {
    const res = await call('GET', path(id))
    const part = { about: unpackSeal(res.headers.get('X-About')!), ...(await splitBody(await res.blob())) }
    const now = res.headers.get('ETag')!
    if (what === 'fetch') return takePart(mine, id, kind, part, now, stamp)
    await mergePart(mine, id, part, now, stamp!)
    return false
  }
  return true
}

/** Makes both sides the same. True once there is nothing left to do. */
async function everything(mine: Keys, onStep?: OnStep): Promise<boolean> {
  let full = false
  for (let round = 0; round < MOST_ROUNDS; round++) {
    const list = (await (await call('GET', '/things')).json()) as Listed[]
    const { here, sent } = await readStamps(mine)
    const steps = plan(here, sent, new Map(list.map((t) => [t.id, t])))
    let again = false
    let done = 0
    let pages: Promise<Set<string>> | undefined
    const used = () => (pages ??= usedPhotos(mine))
    const one = async (step: Step) => {
      try {
        if (!(await carryOut(mine, step, used))) again = true
      } catch (e) {
        if (!(e instanceof Refused)) throw e
        // Another device was quicker, or took it away just now.
        if (e.status === 412 || e.status === 404) again = true
        else if ([413, 422, 507].includes(e.status)) full = true
        else throw e
      }
      onStep?.(++done, steps.length)
    }
    const photos = steps.filter((s) => s.kind === 'photo' || s.kind === 'voice').filter((s) => !s.do.startsWith('remove'))
    const queue = [...photos]
    await Promise.all(
      Array.from({ length: LANES }, async () => {
        for (let step = queue.shift(); step; step = queue.shift()) await one(step)
      }),
    )
    for (const step of steps) if (!photos.includes(step)) await one(step)
    if (!again) {
      tell({ trouble: full ? 'full' : null, ...(full ? {} : { at: new Date() }) })
      return !full
    }
  }
  return false
}

let running: Promise<boolean> | null = null
let waiting = false
let timer = 0
const soon = (ms = WAIT_MS) => {
  if (!statusNow().email || statusNow().signedIn === false) return
  waiting = true
  clearTimeout(timer)
  timer = window.setTimeout(() => void syncNow(), ms)
}

async function run(mine: Keys, onStep?: OnStep): Promise<boolean> {
  clearTimeout(timer)
  waiting = false
  try {
    // One window at a time, or two would send the same things.
    const done = await navigator.locks.request('ink-leaf-sync', () => everything(mine, onStep))
    if (!done && !statusNow().trouble) soon(AGAIN_MS)
    return done
  } catch (e) {
    if (e instanceof Refused && e.status === 401) tell({ signedIn: false })
    else {
      // Everything is still safe in this browser.
      tell({ trouble: 'offline' })
      soon(e instanceof NoServer ? AGAIN_MS : LOOK_MS)
    }
    return false
  }
}

/** Sends what is new here and fetches what is new there. False if anything is still only on one side. */
export async function syncNow(onStep?: OnStep): Promise<boolean> {
  const mine = heldKeys()
  if (!mine || !statusNow().email || statusNow().signedIn === false) return false
  // What was written after the last look is not in it.
  while (running) await running
  running = run(mine, onStep).finally(() => (running = null))
  return running
}

export function keepInSync() {
  onSaved((arrived) => arrived || soon())
  addEventListener('online', () => soon(0))
  addEventListener('focus', () => soon(0))
  document.addEventListener('visibilitychange', () => (document.hidden ? waiting && void syncNow() : soon(0)))
  setInterval(() => document.hidden || !heldKeys() || waiting || soon(0), LOOK_MS)
}
