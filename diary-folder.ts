import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type { Plugin } from 'vite'

// Beside the code and never inside it, so a diary can't end up on GitHub.
const FILE = resolve(import.meta.dirname, '../Ink-Leaf-diary/ink-leaf.json')

/** Changes whenever the file does. Empty when there is none. */
const stampOf = () => stat(FILE).then((s) => `${s.mtimeMs}-${s.size}`, () => '')

/** While the app runs on this computer (`npm run dev`), lets the diary keep a copy of itself in a file. */
export const diaryFolder = (): Plugin => ({
  name: 'diary-folder',
  apply: 'serve',
  configureServer(server) {
    // One at a time, so two windows cannot write over each other.
    let line: Promise<unknown> = Promise.resolve()
    server.middlewares.use('/__diary', (req, res) => {
      const answer = (status: number, body = '') => {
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
        if (req.method === 'GET') {
          if (!stamp || stamp === seen) return answer(204)
          return answer(200, await readFile(FILE, 'utf8'))
        }
        if (req.method !== 'PUT') return answer(405)
        const parts: Buffer[] = []
        for await (const part of req) parts.push(part as Buffer)
        // Changed by another browser since this one last looked. It has to take that in first.
        if (stamp && stamp !== seen) return answer(409)
        await mkdir(dirname(FILE), { recursive: true })
        // Another diary, which this one cannot open. It is kept under another name.
        if (stamp && req.headers['x-aside'] === '1') await rename(FILE, FILE.replace(/\.json$/, `-${Date.now()}.json`))
        // Written beside it first, so a power cut never leaves half a diary.
        await writeFile(`${FILE}.part`, Buffer.concat(parts))
        await rename(`${FILE}.part`, FILE)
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
