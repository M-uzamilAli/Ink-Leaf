import { ChevronRight, Download, Lock, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { parseBackup, restoreBackup, saveBackup, unlockBackup, type LockedBackup } from '../diary/backup'
import { useFolder } from '../diary/folder'
import { canLock, WrongKey } from '../diary/lock'
import type { CoverKey, HandKey, Haste } from '../diary/types'
import type { LockTask } from './LockSheet'
import { Sheet } from './Sheet'

const COVERS: { key: CoverKey; name: string }[] = [
  { key: 'rose', name: 'Rose and olive' },
  { key: 'persimmon', name: 'Persimmon and teal' },
]
const HASTES: { key: Haste; name: string }[] = [
  { key: 'off', name: 'Off' },
  { key: 'light', name: 'Light' },
  { key: 'natural', name: 'Natural' },
  { key: 'strong', name: 'Strong' },
]

interface Props {
  cover: CoverKey
  onCover: (c: CoverKey) => void
  hand: HandKey
  haste: Haste
  onHaste: (h: Haste) => void
  sound: boolean
  onSound: (on: boolean) => void
  beforeBackup: () => Promise<boolean>
  onRestored: () => void
  locked: boolean
  onLock: (task: LockTask) => void
  name: string
  /** Goes to the page where it is changed. */
  onName: () => void
  onAbout: () => void
  onClose: () => void
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

export function Settings({ cover, onCover, hand, haste, onHaste, sound, onSound, beforeBackup, onRestored, locked, onLock, name, onName, onAbout, onClose }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  /** A backup that needs its own password before it can be restored. */
  const [asking, setAsking] = useState<LockedBackup | null>(null)
  const [words, setWords] = useState('')
  const folder = useFolder()

  const run = async (work: () => Promise<string>, failed: string) => {
    setBusy(true)
    try {
      setMessage(await work())
    } catch {
      setMessage(failed)
    }
    setBusy(false)
  }

  const putBack = async (backup: Parameters<typeof restoreBackup>[0]) => {
    await beforeBackup()
    const { restored, kept } = await restoreBackup(backup)
    onRestored()
    return `Restored ${days(restored)}.${kept ? ` Kept ${days(kept)} that were already up to date here.` : ''}`
  }

  return (
    <Sheet title="Settings" onClose={onClose}>
      <section aria-labelledby="name">
        <h3 id="name">Name on the cover</h3>
        <button className="name-row" onClick={onName}>
          {name ? (
            <span className={`hand-${hand}`} dir="auto">
              {name}
            </span>
          ) : null}
          <span>
            {name ? 'Change' : 'Write your name'} <ChevronRight aria-hidden="true" />
          </span>
        </button>
      </section>
      <fieldset>
        <legend>Cover</legend>
        <div className="choices two">
          {COVERS.map((c) => (
            <label key={c.key} className="choice">
              <input type="radio" name="cover" checked={cover === c.key} onChange={() => onCover(c.key)} />
              <span className="mini-book" data-cover={c.key} aria-hidden="true" />
              {c.name}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>When you type fast</legend>
        <div className="choices two">
          {HASTES.map((h) => (
            <label key={h.key} className="choice">
              <input type="radio" name="haste" checked={haste === h.key} onChange={() => onHaste(h.key)} />
              <span data-haste={h.key} aria-hidden="true">
                <span className={`haste-sample pace-2 hand-${hand}`}>in a rush</span>
              </span>
              {h.name}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Sound</legend>
        <label className="tick">
          <input type="checkbox" checked={sound} onChange={(e) => onSound(e.target.checked)} />
          Pages, photos, erasing and closing the diary
        </label>
      </fieldset>
      {canLock() ? (
        <section aria-labelledby="lock">
          <h3 id="lock">Lock</h3>
          <p className="note">
            {locked ? 'Your diary can only be read with your password.' : 'Anyone who uses this browser can read your diary. A password keeps it to yourself.'}
          </p>
          <div className="actions">
            {locked ? (
              <>
                <button className="plain" onClick={() => onLock('password')}>
                  Change the password
                </button>
                <button className="plain" onClick={() => onLock('code')}>
                  New recovery code
                </button>
                <button className="plain" onClick={() => onLock('off')}>
                  Turn off the lock
                </button>
              </>
            ) : (
              <button className="main" onClick={() => onLock('on')}>
                <Lock aria-hidden="true" /> Lock with a password
              </button>
            )}
          </div>
        </section>
      ) : null}
      <section aria-labelledby="backup">
        <h3 id="backup">Backup</h3>
        {folder ? (
          <p className="note" role="status">
            {folder.failed
              ? 'The file on this computer could not be written. Your writing is safe in this browser, and it tries again by itself.'
              : `Your diary is also kept in a file on this computer as you write${folder.at ? `, last at ${folder.at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}.`}
            {folder.file ? <code className="file">{folder.file}</code> : null}
          </p>
        ) : (
          <p className="note">Your diary is kept only in this browser. Clearing browser data erases it, so save a copy now and then.</p>
        )}
        <div className="actions">
          <button
            className="main"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await beforeBackup()
                return `Backup of ${days(await saveBackup())} sent to your downloads.`
              }, 'The backup could not be made. Please try again.')
            }
          >
            <Download aria-hidden="true" /> Save a backup
          </button>
          <button className="plain" disabled={busy} onClick={() => file.current?.click()}>
            <Upload aria-hidden="true" /> Restore a backup
          </button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            aria-label="Choose a backup file"
            onChange={(e) => {
              const chosen = e.target.files?.[0]
              e.target.value = ''
              if (!chosen) return
              void run(async () => {
                setAsking(null)
                const found = parseBackup(await chosen.text())
                if (found.version === 1) return putBack(found)
                try {
                  return await putBack(await unlockBackup(found))
                } catch (e) {
                  if (!(e instanceof WrongKey)) throw e
                  setAsking(found)
                  return 'This backup is locked.'
                }
              }, 'That file is not an Ink-Leaf backup, or it is damaged. Nothing you had written was removed.')
            }}
          />
        </div>
        <p className="result" role="status">
          {message}
        </p>
        {asking ? (
          <form
            className="slip"
            onSubmit={(e) => {
              e.preventDefault()
              if (busy || !words) return
              void run(async () => {
                try {
                  const done = await putBack(await unlockBackup(asking, words))
                  setAsking(null)
                  setWords('')
                  return done
                } catch (e) {
                  if (e instanceof WrongKey) return 'That does not open this backup.'
                  throw e
                }
              }, 'The backup could not be restored. Nothing you had written was removed.')
            }}
          >
            <label>
              The password or code it was locked with
              <input type="password" value={words} onChange={(e) => setWords(e.target.value)} autoComplete="off" autoFocus />
            </label>
            <div className="actions">
              <button className="main" disabled={busy}>
                Restore it
              </button>
            </div>
          </form>
        ) : null}
      </section>
      <button className="plain about" onClick={onAbout}>
        About and credits
      </button>
    </Sheet>
  )
}
