import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { basename, dirname, resolve } from 'node:path'
import type { Plugin } from 'vite'

// Beside the code and never inside it, so a diary can't end up on GitHub.
const FILE = resolve(import.meta.dirname, '../Ink-Leaf-diary/ink-leaf.json')

/** Each recording has a file of its own in here, which the diary's file names. */
const VOICES = resolve(FILE, '../voice')
const VOICE = /^[\w-]{1,120}\.(webm|m4a|sealed)$/

/** Changes whenever the file does. Empty when there is none. */
const stampOf = () => stat(FILE).then((s) => `${s.mtimeMs}-${s.size}`, () => '')

async function bodyOf(req: IncomingMessage) {
  const parts: Buffer[] = []
  for await (const part of req) parts.push(part as Buffer)
  return Buffer.concat(parts)
}

/** Written beside it first, so a power cut never leaves half a file. */
async function put(file: string, data: Buffer) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(`${file}.part`, data)
  await rename(`${file}.part`, file)
}

const voices = () => readdir(VOICES).catch(() => [] as string[])
const voicesIn = (diary: string) => [...diary.matchAll(/"file":"([\w-]+\.\w+)"/g)].map((m) => m[1])
/** The recordings of a diary that was set aside. Such a file never changes. */
const asides = new Map<string, string[]>()

/** Removes recordings that no diary in the folder has any more, such as the open ones once a lock is on. */
async function clearVoices(diary: string) {
  const there = await voices()
  if (!there.length) return
  const used = new Set(voicesIn(diary))
  for (const name of await readdir(dirname(FILE))) {
    if (!/^ink-leaf-.*\.json$/.test(name) || name === basename(FILE)) continue
    if (!asides.has(name)) asides.set(name, voicesIn(await readFile(resolve(FILE, '..', name), 'utf8')))
    for (const v of asides.get(name)!) used.add(v)
  }
  for (const v of there) if (VOICE.test(v) && !used.has(v)) await rm(resolve(VOICES, v))
}

/** While the app runs on this computer (`npm run dev`), lets the diary keep a copy of itself in a file. */
export const diaryFolder = (): Plugin => ({
  name: 'diary-folder',
  apply: 'serve',
  configureServer(server) {
    // One at a time, so two windows cannot write over each other.
    let line: Promise<unknown> = Promise.resolve()
    server.middlewares.use('/__diary', (req, res) => {
      const answer = (status: number, body: string | Buffer = '') => {
        res.statusCode = status
        res.end(body)
      }
      // Only the diary itself may read or write here, not another website that is open in the browser.
      if (req.headers['x-ink-leaf'] !== '1' || (req.headers['sec-fetch-site'] ?? 'same-origin') !== 'same-origin') return answer(403)
      const work = async () => {
        const stamp = await stampOf()
        const seen = req.headers['x-seen'] ?? ''
        res.setHeader('cache-control', 'no-store')
        res.setHeader('x-file', encodeURIComponent(FILE))
        res.setHeader('x-stamp', stamp)
        const asked = new URL(req.url ?? '', 'http://diary').searchParams
        if (asked.has('voices')) return answer(200, JSON.stringify(await voices()))
        const voice = asked.get('voice')
        if (voice !== null) {
          if (!VOICE.test(voice)) return answer(400)
          const file = resolve(VOICES, voice)
          if (req.method === 'PUT') {
            await put(file, await bodyOf(req))
            return answer(200)
          }
          const found = await readFile(file).catch(() => null)
          return found ? answer(200, found) : answer(404)
        }
        if (req.method === 'GET') {
          if (!stamp || stamp === seen) return answer(204)
          return answer(200, await readFile(FILE, 'utf8'))
        }
        if (req.method !== 'PUT') return answer(405)
        const diary = await bodyOf(req)
        // Changed by another browser since this one last looked. It has to take that in first.
        if (stamp && stamp !== seen) return answer(409)
        // Another diary, which this one cannot open. It is kept under another name.
        if (stamp && req.headers['x-aside'] === '1') await rename(FILE, FILE.replace(/\.json$/, `-${Date.now()}.json`))
        await put(FILE, diary)
        await clearVoices(diary.toString('utf8'))
        res.setHeader('x-stamp', await stampOf())
        answer(200)
      }
      line = line.then(work).catch((e) => {
        server.config.logger.error(`The diary could not be kept in its file: ${e}`)
        if (!res.writableEnded) answer(500)
      })
    })
  },
})
