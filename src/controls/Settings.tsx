import { ChevronRight, Download, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { parseBackup, restoreBackup, saveBackup, unlockBackup, type LockedBackup } from '../diary/backup'
import { useFolder } from '../diary/folder'
import { WrongKey, type Lock as DiaryLock } from '../diary/lock'
import { useStatus } from '../account/status'
import type { CoverKey, HandKey, Haste } from '../diary/types'
import type { AccountTask } from './AccountSheet'
import type { LockTask } from './LockSheet'
import { Sheet } from './Sheet'

const COVERS: { key: CoverKey; name: string }[] = [
  { key: 'persimmon', name: 'Persimmon and teal' },
  { key: 'rose', name: 'Rose and olive' },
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
  lock: DiaryLock | null
  /** There is a server, and this diary is not on it yet. */
  mayAdd: boolean
  onLock: (task: LockTask) => void
  onAccount: (task: AccountTask) => void
  name: string
  /** Goes to the page where it is changed. */
  onName: () => void
  onAbout: () => void
  onClose: () => void
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

export function Settings({ cover, onCover, hand, haste, onHaste, sound, onSound, beforeBackup, onRestored, lock, mayAdd, onLock, onAccount, name, onName, onAbout, onClose }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  /** A backup that needs its own password before it can be restored. */
  const [asking, setAsking] = useState<LockedBackup | null>(null)
  const [words, setWords] = useState('')
  const folder = useFolder()
  const status = useStatus()
  const out = status.signedIn === false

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
      {lock || mayAdd ? (
        <section aria-labelledby="account">
          <h3 id="account">{lock?.email || mayAdd ? 'Your account' : 'Lock'}</h3>
          {lock?.email ? <p className="address">{lock.email}</p> : null}
          <p className="note" role="status">
            {!lock?.email
              ? mayAdd
                ? 'Add your email to keep your diary safe and open it on any device. After that you can lock it with a password.'
                : 'Your diary can only be read with your password.'
              : out
                ? 'You are logged out. New writing stays in this browser until you log in.'
                : status.trouble === 'full'
                  ? 'Some of it does not fit in your account any more. It is still in this browser.'
                  : status.trouble === 'offline' || !status.at
                    ? 'The account cannot be reached right now. Your writing is safe in this browser, and it tries again by itself.'
                    : `Everything is in your account, last at ${status.at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`}
          </p>
          <div className="actions">
            {lock?.email ? (
              <>
                {out ? (
                  <button className="main" onClick={() => onAccount('login')}>
                    Log in
                  </button>
                ) : (
                  <button className={lock.password ? 'plain' : 'main'} onClick={() => onAccount('password')}>
                    {lock.password ? 'Change the password' : 'Lock with a password'}
                  </button>
                )}
                {out ? null : (
                  <button className="plain" onClick={() => onAccount('logout')}>
                    Log out
                  </button>
                )}
              </>
            ) : (
              <>
                {mayAdd ? (
                  <button className="main" onClick={() => onAccount('email')}>
                    Add my email
                  </button>
                ) : null}
                {lock ? (
                  <>
                    <button className="plain" onClick={() => onLock('password')}>
                      Change the password
                    </button>
                    <button className="plain" onClick={() => onLock('off')}>
                      Turn off the lock
                    </button>
                  </>
                ) : (
                  <button className="plain" onClick={() => onAccount('login')}>
                    I already have a diary
                  </button>
                )}
              </>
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
          <p className="note">
            {lock?.email ? 'A copy of your own, in one file.' : 'Your diary is kept only in this browser. Clearing browser data erases it, so save a copy now and then.'}
          </p>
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
